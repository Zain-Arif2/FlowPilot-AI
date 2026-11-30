import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";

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

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "owner@example.com",
  firstName: "Jamie",
  lastName: "Example",
};
const workspaceId = "00000000-0000-4000-8000-000000000011";
const analysisId = "00000000-0000-4000-8000-000000000021";
const complaintId = "00000000-0000-4000-8000-000000000031";
const faqId = "00000000-0000-4000-8000-000000000032";
const replyId = "00000000-0000-4000-8000-000000000041";

function createTestApp() {
  const analysis = {
    id: analysisId,
    workspaceId,
    goal: "Resolve the billing complaint using the FAQ.",
    complaintDocumentIds: [complaintId],
    faqDocumentId: faqId,
    status: "queued" as const,
    errorCode: null,
    plan: null,
    tasks: [],
    report: null,
    drafts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const analyses = {
    create: vi.fn(async () => analysis),
    list: vi.fn(async () => [analysis]),
    get: vi.fn(async () => analysis),
  };
  const replies = {
    update: vi.fn(async () => ({
      id: replyId,
      complaintDocumentId: complaintId,
      content: "Thank you for letting us know.",
      evidence: [],
      unsupportedClaims: [],
      revision: 2,
      status: "draft" as const,
      decisions: [],
    })),
    decide: vi.fn(
      async (
        _userId: string,
        _workspace: string,
        _reply: string,
        input: {
          readonly decision: "approved" | "rejected";
          readonly expectedRevision: number;
        },
      ) => ({
        id: replyId,
        complaintDocumentId: complaintId,
        content: "Thank you for letting us know.",
        evidence: [],
        unsupportedClaims: [],
        revision: input.expectedRevision,
        status: input.decision,
        decisions: [
          {
            revision: input.expectedRevision,
            decision: input.decision,
            decidedById: user.id,
            decidedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    ),
  };
  const app = createApp(config, {
    auth: {
      async register() {
        throw new Error("Not used by this test.");
      },
      async login() {
        throw new Error("Not used by this test.");
      },
      async refresh() {
        return null;
      },
      verifyAccessToken(token: string) {
        return token === "owner-session" ? user : null;
      },
      async logout() {},
    },
    workspaces: {
      async list() {
        return [];
      },
      async create() {
        throw new Error("Not used by this test.");
      },
      async rename() {
        return null;
      },
      async verifyOwner(userId: string, requestedWorkspaceId: string) {
        return userId === user.id && requestedWorkspaceId === workspaceId;
      },
    },
    supportAnalyses: {
      ...analyses,
      updateReply: replies.update,
      decideReply: replies.decide,
    },
  });
  const auth = {
    Cookie: "__Host-flowpilot_access=owner-session",
    Origin: config.APP_ORIGIN,
  };
  return { app, analysis, analyses, auth, replies };
}

describe("support analysis API contracts", () => {
  it("creates and reads a workspace analysis with a validated report/draft shape", async () => {
    const { app, analyses, auth } = createTestApp();
    const created = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth)
      .send({
        goal: "Resolve the billing complaint using the FAQ.",
        complaintDocumentIds: [complaintId],
        faqDocumentId: faqId,
      });

    expect(created.status).toBe(202);
    expect(created.body).toMatchObject({
      id: analysisId,
      workspaceId,
      status: "queued",
      complaintDocumentIds: [complaintId],
      faqDocumentId: faqId,
    });
    expect(analyses.create).toHaveBeenCalledWith(
      user.id,
      workspaceId,
      expect.objectContaining({ complaintDocumentIds: [complaintId] }),
    );

    const status = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/analyses/${analysisId}`)
      .set(auth);
    expect(status.status).toBe(200);
    expect(status.body.id).toBe(analysisId);
  });

  it("rejects malformed analysis requests before reaching the service", async () => {
    const { app, analyses, auth } = createTestApp();
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth)
      .send({ goal: " ", complaintDocumentIds: [], faqDocumentId: "nope" });

    expect(response.status).toBe(422);
    expect(analyses.create).not.toHaveBeenCalled();
  });

  it("denies analysis access outside the authenticated user's workspace", async () => {
    const { app, analyses } = createTestApp();
    const response = await request(app)
      .post("/api/v1/workspaces/00000000-0000-4000-8000-000000000099/analyses")
      .set({
        Cookie: "__Host-flowpilot_access=owner-session",
        Origin: config.APP_ORIGIN,
      })
      .send({
        goal: "Resolve the billing complaint using the FAQ.",
        complaintDocumentIds: [complaintId],
        faqDocumentId: faqId,
      });

    expect(response.status).toBe(404);
    expect(analyses.create).not.toHaveBeenCalled();
  });

  it("edits and records an approval decision against the expected revision", async () => {
    const { app, auth, replies } = createTestApp();
    const edited = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/replies/${replyId}`)
      .set(auth)
      .send({ content: "Thank you for letting us know.", expectedRevision: 1 });
    expect(edited.status).toBe(200);
    expect(edited.body.revision).toBe(2);
    expect(replies.update).toHaveBeenCalledWith(
      user.id,
      workspaceId,
      replyId,
      expect.objectContaining({ expectedRevision: 1 }),
    );

    const decision = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/replies/${replyId}/decisions`)
      .set(auth)
      .send({ decision: "approved", expectedRevision: 2 });
    expect(decision.status).toBe(200);
    expect(decision.body.decisions[0]).toMatchObject({
      revision: 2,
      decision: "approved",
      decidedById: user.id,
    });
  });
});
