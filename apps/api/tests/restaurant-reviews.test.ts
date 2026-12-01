import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { OpenRouterError } from "../src/adapters/openrouter.js";
import type { StructuredRequest } from "../src/adapters/openrouter.js";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { createRestaurantReviewService } from "../src/modules/restaurant-reviews/service.js";
import { workspaceServiceDefaults } from "./workspace-service.stub.js";

const config = {
  DATABASE_URL: "postgresql://app:pass@localhost:5432/flowpilot",
  MIGRATION_URL: "postgresql://migration:pass@localhost:5432/flowpilot",
  REDIS_URL: "redis://localhost:6379",
  CLOUDINARY_CLOUD_NAME: "test-cloud",
  CLOUDINARY_API_KEY: "test-key",
  CLOUDINARY_API_SECRET: "test-secret",
  CLOUDINARY_SIGNED_URL_TTL_SECONDS: 300,
  DOCUMENT_MAX_BYTES: 4_000_000,
  OPENROUTER_API_KEY: "local-key",
  OPENROUTER_MODEL: "approved/model",
  OPENROUTER_TIMEOUT_MS: 30_000,
  JWT_ACCESS_SECRET: "test-access-secret-at-least-32-chars-long",
  JWT_REFRESH_SECRET: "test-refresh-secret-at-least-32-chars-long",
  JWT_ISSUER: "flowpilot-api",
  JWT_AUDIENCE: "flowpilot-web",
  JWT_ACCESS_TTL_SECONDS: 900,
  JWT_REFRESH_TTL_SECONDS: 604_800,
  COOKIE_SECURE: true,
  APP_ORIGIN: "https://flowpilot.example",
  API_PORT: 3001,
  API_BODY_LIMIT: "1mb",
  API_INTERNAL_URL: "http://localhost:3001",
} satisfies AppConfig;

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const token = "restaurant-review-session";
const reviews = [
  { id: "review-a", lineNumber: 1, text: "The soup was cold and bland.", rating: 1 },
  { id: "review-b", lineNumber: 2, text: "Service was quick." },
  { id: "review-c", lineNumber: 3, text: "The table was clean." },
];

describe("restaurant review analysis service", () => {
  it("marks missing and duplicate model IDs as needs review without losing inputs", async () => {
    const ai = {
      async requestStructuredOutput<T>(request: StructuredRequest<T>) {
        return request.validator.parse({
          reviews: [
            {
              id: "review-a",
              sentiment: "bad",
              category: "food",
              severity: 4,
              reason: "cold and bland",
            },
            {
              id: "review-c",
              sentiment: "good",
              category: "cleanliness",
              severity: 1,
              reason: "table was clean",
            },
            {
              id: "review-c",
              sentiment: "good",
              category: "cleanliness",
              severity: 1,
              reason: "table was clean",
            },
          ],
        });
      },
    };
    const service = createRestaurantReviewService(
      ai,
      vi.fn(async () => {}),
    );
    const response = await service.analyze({ reviews });

    expect(response.results.map((item) => item.status)).toEqual([
      "complete",
      "needs_review",
      "needs_review",
    ]);
    expect(response.results.map((item) => item.id)).toEqual(
      reviews.map((item) => item.id),
    );
    expect(response.results[0]?.ratingConflict).toBe(false);
  });

  it("returns needs-review rows for invalid structured AI output", async () => {
    const ai = {
      async requestStructuredOutput<T>(_request: StructuredRequest<T>): Promise<T> {
        throw new OpenRouterError("INVALID_STRUCTURED_OUTPUT");
      },
    };
    const service = createRestaurantReviewService(
      ai,
      vi.fn(async () => {}),
    );
    const response = await service.analyze({ reviews });
    expect(response.results).toHaveLength(reviews.length);
    expect(response.results.every((item) => item.status === "needs_review")).toBe(true);
  });
});

describe("restaurant review API access", () => {
  function appWithRole(role: "admin" | "member" | "reviewer" | null) {
    const analyze = vi.fn(async () => ({
      results: reviews.slice(0, 1).map((review) => ({
        ...review,
        status: "needs_review" as const,
        sentiment: null,
        category: null,
        severity: null,
        reason: null,
        ratingConflict: false,
      })),
    }));
    const app = createApp(config, {
      auth: {
        async register() {
          throw new Error("Not used.");
        },
        async login() {
          throw new Error("Not used.");
        },
        async refresh() {
          return null;
        },
        verifyAccessToken(rawToken) {
          return rawToken === token
            ? {
                id: userId,
                email: "member@example.com",
                firstName: null,
                lastName: null,
              }
            : null;
        },
        async logout() {},
      },
      workspaces: {
        ...workspaceServiceDefaults,
        async roleFor(_userId, requestedWorkspaceId) {
          return requestedWorkspaceId === workspaceId ? role : null;
        },
      },
      restaurantReviews: { analyze },
    });
    const auth = {
      Cookie: `__Host-flowpilot_access=${token}`,
      Origin: config.APP_ORIGIN,
    };
    return { app, auth, analyze };
  }

  it("requires authentication and denies Reviewer role", async () => {
    const reviewer = appWithRole("reviewer");
    const path = `/api/v1/workspaces/${workspaceId}/reviews/analyze`;
    await request(reviewer.app)
      .post(path)
      .set(reviewer.auth)
      .send({ reviews })
      .expect(403);
    await request(reviewer.app)
      .post(path)
      .set("Origin", config.APP_ORIGIN)
      .send({ reviews })
      .expect(401);
    expect(reviewer.analyze).not.toHaveBeenCalled();
  });

  it("allows Admin and Member roles", async () => {
    for (const role of ["admin", "member"] as const) {
      const fixture = appWithRole(role);
      await request(fixture.app)
        .post(`/api/v1/workspaces/${workspaceId}/reviews/analyze`)
        .set(fixture.auth)
        .send({ reviews: reviews.slice(0, 1) })
        .expect(200);
      expect(fixture.analyze).toHaveBeenCalledOnce();
    }
  });
});
