import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import type {
  ApprovalDetailDto,
  WorkspaceMember,
  WorkspaceMemberRole,
} from "@flowpilot/shared";
import type { WorkspaceService } from "../src/services/contracts.js";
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
const memberId = "00000000-0000-4000-8000-000000000021";
const inviteId = "00000000-0000-4000-8000-000000000031";
const member: WorkspaceMember = {
  id: memberId,
  userId: "00000000-0000-4000-8000-000000000002",
  email: "member@example.com",
  firstName: "Morgan",
  lastName: "Member",
  role: "member",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const approvalId = "00000000-0000-4000-8000-000000000041";
const approval: ApprovalDetailDto = {
  id: approvalId,
  workspaceId,
  executionId: "00000000-0000-4000-8000-000000000042",
  actionType: "replace_report",
  targetReportId: "00000000-0000-4000-8000-000000000043",
  expectedReportRevision: 1,
  status: "pending",
  requestedAt: "2026-01-01T00:00:00.000Z",
  proposedContent: { summary: "Proposed content" },
};

function createTestApp(
  role: WorkspaceMemberRole,
  roleLookup?: WorkspaceService["roleFor"],
) {
  const workspaces = {
    ...workspaceServiceDefaults,
    roleFor: roleLookup ?? vi.fn(async () => role),
    createInvite: vi.fn(async () => ({
      id: inviteId,
      token: "A".repeat(43),
      expiresAt: "2030-01-08T00:00:00.000Z",
    })),
    revokeInvite: vi.fn(async () => true),
    updateMemberRole: vi.fn(async () => ({ ...member, role: "reviewer" as const })),
    removeMember: vi.fn(async () => true),
  };
  const approvals = {
    list: vi.fn(async () => []),
    get: vi.fn(async () => approval),
    decide: vi.fn(async () => approval),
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
        return token === "workspace-role-session"
          ? {
              id: userId,
              email: "admin@example.com",
              firstName: "Admin",
              lastName: "Tester",
            }
          : null;
      },
      async logout() {},
    },
    workspaces,
    approvals,
  });
  const auth = {
    Cookie: "__Host-flowpilot_access=workspace-role-session",
    Origin: config.APP_ORIGIN,
  };
  return { app, auth, workspaces, approvals };
}

describe("workspace role authorization", () => {
  it.each(["member", "reviewer"] as const)(
    "denies %s from managing invitations and members",
    async (role) => {
      const { app, auth, workspaces } = createTestApp(role);
      const invite = await request(app)
        .post(`/api/v1/workspaces/${workspaceId}/invites`)
        .set(auth)
        .send({ email: "new@example.com", role: "member" });
      const roleChange = await request(app)
        .patch(`/api/v1/workspaces/${workspaceId}/members/${memberId}`)
        .set(auth)
        .send({ role: "reviewer" });
      const removal = await request(app)
        .delete(`/api/v1/workspaces/${workspaceId}/members/${memberId}`)
        .set(auth);
      const revoke = await request(app)
        .delete(`/api/v1/workspaces/${workspaceId}/invites/${inviteId}`)
        .set(auth);

      expect(invite.status).toBe(403);
      expect(roleChange.status).toBe(403);
      expect(removal.status).toBe(403);
      expect(revoke.status).toBe(403);
      expect(workspaces.createInvite).not.toHaveBeenCalled();
      expect(workspaces.updateMemberRole).not.toHaveBeenCalled();
      expect(workspaces.removeMember).not.toHaveBeenCalled();
      expect(workspaces.revokeInvite).not.toHaveBeenCalled();
    },
  );

  it("allows Admins to create invitations, change roles, and remove members", async () => {
    const { app, auth, workspaces } = createTestApp("admin");
    const invite = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invites`)
      .set(auth)
      .send({ email: "new@example.com", role: "member" });
    const roleChange = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${memberId}`)
      .set(auth)
      .send({ role: "reviewer" });
    const removal = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${memberId}`)
      .set(auth);
    const revoke = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/invites/${inviteId}`)
      .set(auth);

    expect(invite.status).toBe(201);
    expect(invite.body.token).toBe("A".repeat(43));
    expect(roleChange.status).toBe(200);
    expect(roleChange.body.role).toBe("reviewer");
    expect(removal.status).toBe(204);
    expect(revoke.status).toBe(204);
    expect(workspaces.createInvite).toHaveBeenCalledOnce();
    expect(workspaces.updateMemberRole).toHaveBeenCalledOnce();
    expect(workspaces.removeMember).toHaveBeenCalledOnce();
    expect(workspaces.revokeInvite).toHaveBeenCalledOnce();
  });

  it("denies the removed member on their next workspace request", async () => {
    const roleLookup = vi
      .fn<WorkspaceService["roleFor"]>()
      .mockResolvedValueOnce("admin")
      .mockResolvedValueOnce(null);
    const { app, auth } = createTestApp("admin", roleLookup);

    const removed = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${memberId}`)
      .set(auth);
    const nextRequest = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth);

    expect(removed.status).toBe(204);
    expect(nextRequest.status).toBe(404);
    expect(roleLookup).toHaveBeenCalledTimes(2);
  });

  it("allows Reviewers to read sensitive approval details but denies Members", async () => {
    const memberApp = createTestApp("member");
    const memberResponse = await request(memberApp.app)
      .get(`/api/v1/workspaces/${workspaceId}/approvals/${approvalId}`)
      .set(memberApp.auth);
    expect(memberResponse.status).toBe(403);
    expect(memberApp.approvals.get).not.toHaveBeenCalled();

    const reviewerApp = createTestApp("reviewer");
    const reviewerResponse = await request(reviewerApp.app)
      .get(`/api/v1/workspaces/${workspaceId}/approvals/${approvalId}`)
      .set(reviewerApp.auth);
    expect(reviewerResponse.status).toBe(200);
    expect(reviewerResponse.body.proposedContent).toEqual({
      summary: "Proposed content",
    });
    expect(reviewerApp.approvals.get).toHaveBeenCalledOnce();
  });
});
