import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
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

const owner = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "owner@example.com",
  firstName: null,
  lastName: null,
};
const attacker = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "attacker@example.com",
  firstName: null,
  lastName: null,
};
const workspaceId = "00000000-0000-4000-8000-000000000011";
const otherWorkspaceId = "00000000-0000-4000-8000-000000000012";
const executionId = "00000000-0000-4000-8000-000000000021";

function createTestApp() {
  const tokens = new Map([
    ["owner-session", owner],
    ["attacker-session", attacker],
  ]);
  const service = {
    create: vi.fn(async () => ({
      id: executionId,
      workspaceId,
      goal: "Review these complaints.",
      plan: null,
      status: "queued" as const,
      errorCode: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      tasks: [],
    })),
    get: vi.fn(async (userId: string, requestedWorkspaceId: string) =>
      userId === owner.id && requestedWorkspaceId === workspaceId
        ? {
            id: executionId,
            workspaceId,
            goal: "Review these complaints.",
            plan: null,
            status: "queued" as const,
            errorCode: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            tasks: [],
          }
        : null,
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
        return tokens.get(token) ?? null;
      },
      async logout() {},
    },
    workspaces: {
      ...workspaceServiceDefaults,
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
        return (
          userId === owner.id &&
          [workspaceId, otherWorkspaceId].includes(requestedWorkspaceId)
        );
      },
      async roleFor(userId: string, requestedWorkspaceId: string) {
        return userId === owner.id &&
          [workspaceId, otherWorkspaceId].includes(requestedWorkspaceId)
          ? "admin"
          : null;
      },
    },
    agentExecutions: service,
  });
  return { app, service };
}

describe("agent execution workspace authorization", () => {
  it("allows an owner to create and read a queued agent execution", async () => {
    const { app, service } = createTestApp();

    const created = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/agent-executions`)
      .set("Cookie", "__Host-flowpilot_access=owner-session")
      .set("Origin", config.APP_ORIGIN)
      .send({ goal: "Review these complaints." });
    expect(created.status).toBe(202);
    expect(created.body).toMatchObject({
      id: executionId,
      workspaceId,
      status: "queued",
    });
    expect(service.create).toHaveBeenCalledWith(
      owner.id,
      workspaceId,
      "Review these complaints.",
    );

    const status = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/agent-executions/${executionId}`)
      .set("Cookie", "__Host-flowpilot_access=owner-session")
      .set("Origin", config.APP_ORIGIN);
    expect(status.status).toBe(200);
    expect(status.body.id).toBe(executionId);
  });

  it("denies another owner before calling services and hides foreign execution IDs", async () => {
    const { app, service } = createTestApp();

    const deniedWorkspace = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/agent-executions`)
      .set("Cookie", "__Host-flowpilot_access=attacker-session")
      .set("Origin", config.APP_ORIGIN)
      .send({ goal: "Review these complaints." });
    expect(deniedWorkspace.status).toBe(404);
    expect(service.create).not.toHaveBeenCalled();

    const hiddenExecution = await request(app)
      .get(`/api/v1/workspaces/${otherWorkspaceId}/agent-executions/${executionId}`)
      .set("Cookie", "__Host-flowpilot_access=owner-session")
      .set("Origin", config.APP_ORIGIN);
    expect(hiddenExecution.status).toBe(404);
    expect(service.get).toHaveBeenCalledWith(owner.id, otherWorkspaceId, executionId);
  });

  it("rejects malformed goals and execution identifiers", async () => {
    const { app, service } = createTestApp();
    const invalidGoal = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/agent-executions`)
      .set("Cookie", "__Host-flowpilot_access=owner-session")
      .set("Origin", config.APP_ORIGIN)
      .send({ goal: " ".repeat(1) });
    expect(invalidGoal.status).toBe(422);
    expect(service.create).not.toHaveBeenCalled();

    const invalidId = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/agent-executions/not-a-uuid`)
      .set("Cookie", "__Host-flowpilot_access=owner-session")
      .set("Origin", config.APP_ORIGIN);
    expect(invalidId.status).toBe(404);
    expect(service.get).not.toHaveBeenCalled();
  });
});
