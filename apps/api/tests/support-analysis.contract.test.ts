import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { workspaceServiceDefaults } from "./workspace-service.stub.js";
import type { WorkspaceMemberRole } from "@flowpilot/shared";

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

function createTestApp(role: WorkspaceMemberRole = "admin") {
  const analysis = {
    id: analysisId,
    workspaceId,
    goal: "Resolve the billing complaint using the FAQ.",
    complaintDocumentIds: [complaintId],
    faqDocumentId: faqId,
    status: "queued" as const,
    errorCode: null,
    aiCallCount: 0,
    complaintItemCount: null,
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
    retry: vi.fn(async () => analysis),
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
  const aiUsage = {
    getToday: vi.fn(async () => ({
      callsUsed: 7,
      callsRemaining: 43,
      dailyLimit: 50,
      resetsAt: "2026-01-02T00:00:00.000Z",
    })),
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
        return userId === user.id && requestedWorkspaceId === workspaceId;
      },
      async roleFor(userId: string, requestedWorkspaceId: string) {
        return userId === user.id && requestedWorkspaceId === workspaceId ? role : null;
      },
    },
    supportAnalyses: {
      ...analyses,
      updateReply: replies.update,
      decideReply: replies.decide,
    },
    aiUsage,
  });
  const auth = {
    Cookie: "__Host-flowpilot_access=owner-session",
    Origin: config.APP_ORIGIN,
  };
  return { app, analysis, analyses, auth, replies, aiUsage };
}

describe("support analysis API contracts", () => {
  it("returns daily AI usage to workspace admins and members only", async () => {
    for (const role of ["admin", "member"] as const) {
      const { app, auth, aiUsage } = createTestApp(role);
      const response = await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/usage/ai`)
        .set(auth);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        callsUsed: 7,
        callsRemaining: 43,
        dailyLimit: 50,
        resetsAt: "2026-01-02T00:00:00.000Z",
      });
      expect(JSON.stringify(response.body)).not.toMatch(/api.?key|providerKeyId/i);
      expect(aiUsage.getToday).toHaveBeenCalledOnce();
    }
  });

  it("denies reviewers and non-members from reading AI usage", async () => {
    const reviewer = createTestApp("reviewer");
    const reviewerResponse = await request(reviewer.app)
      .get(`/api/v1/workspaces/${workspaceId}/usage/ai`)
      .set(reviewer.auth);
    expect(reviewerResponse.status).toBe(403);
    expect(reviewer.aiUsage.getToday).not.toHaveBeenCalled();

    const nonMember = createTestApp("admin");
    const nonMemberResponse = await request(nonMember.app)
      .get("/api/v1/workspaces/00000000-0000-4000-8000-000000000099/usage/ai")
      .set(nonMember.auth);
    expect(nonMemberResponse.status).toBe(404);
    expect(nonMember.aiUsage.getToday).not.toHaveBeenCalled();
  });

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

  it("rejects using the FAQ as a complaint before reaching the service", async () => {
    const { app, analyses, auth } = createTestApp();
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth)
      .send({
        goal: "Resolve the billing complaint using the FAQ.",
        complaintDocumentIds: [faqId],
        faqDocumentId: faqId,
      });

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

  it("allows Members to run analyses but prevents them from deciding drafts", async () => {
    const { app, auth, analyses, replies } = createTestApp("member");
    const created = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth)
      .send({
        goal: "Resolve the billing complaint using the FAQ.",
        complaintDocumentIds: [complaintId],
        faqDocumentId: faqId,
      });
    expect(created.status).toBe(202);
    expect(analyses.create).toHaveBeenCalledOnce();

    const edited = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/replies/${replyId}`)
      .set(auth)
      .send({ content: "Member-edited draft", expectedRevision: 1 });
    expect(edited.status).toBe(200);
    expect(replies.update).toHaveBeenCalledOnce();

    const decision = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/replies/${replyId}/decisions`)
      .set(auth)
      .send({ decision: "approved", expectedRevision: 1 });
    expect(decision.status).toBe(403);
    expect(replies.decide).not.toHaveBeenCalled();
  });

  it("allows Reviewers to decide drafts but not edit them", async () => {
    const { app, auth, replies } = createTestApp("reviewer");
    const edited = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/replies/${replyId}`)
      .set(auth)
      .send({ content: "Updated draft", expectedRevision: 1 });
    expect(edited.status).toBe(403);
    expect(replies.update).not.toHaveBeenCalled();

    const approval = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/replies/${replyId}/decisions`)
      .set(auth)
      .send({ decision: "approved", expectedRevision: 1 });
    const rejection = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/replies/${replyId}/decisions`)
      .set(auth)
      .send({ decision: "rejected", expectedRevision: 1 });
    expect(approval.status).toBe(200);
    expect(rejection.status).toBe(200);
    expect(replies.decide).toHaveBeenCalledTimes(2);
  });

  it("allows Reviewers to read analyses but not create them", async () => {
    const { app, auth, analyses } = createTestApp("reviewer");
    const listed = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth);
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);

    const created = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses`)
      .set(auth)
      .send({
        goal: "Resolve the billing complaint using the FAQ.",
        complaintDocumentIds: [complaintId],
        faqDocumentId: faqId,
      });
    expect(created.status).toBe(403);
    expect(analyses.create).not.toHaveBeenCalled();
  });

  it("allows admins and members to retry failed steps but denies reviewers", async () => {
    const admin = createTestApp("admin");
    const adminRetry = await request(admin.app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses/${analysisId}/retry`)
      .set(admin.auth);
    expect(adminRetry.status).toBe(202);
    expect(admin.analyses.retry).toHaveBeenCalledWith(user.id, workspaceId, analysisId);

    const member = createTestApp("member");
    const memberRetry = await request(member.app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses/${analysisId}/retry`)
      .set(member.auth);
    expect(memberRetry.status).toBe(202);

    const reviewer = createTestApp("reviewer");
    const reviewerRetry = await request(reviewer.app)
      .post(`/api/v1/workspaces/${workspaceId}/analyses/${analysisId}/retry`)
      .set(reviewer.auth);
    expect(reviewerRetry.status).toBe(403);
    expect(reviewer.analyses.retry).not.toHaveBeenCalled();
  });
});
