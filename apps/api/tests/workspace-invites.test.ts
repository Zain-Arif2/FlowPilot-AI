import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceRepository } from "@flowpilot/db/repositories";
import { createWorkspaceService } from "../src/modules/workspaces/service.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const inviteId = "00000000-0000-4000-8000-000000000021";

describe("workspace invite service", () => {
  it("persists only a SHA-256 token hash and returns the raw token once", async () => {
    const createInvite = vi.fn(
      async (
        _context: { userId: string; workspaceId: string },
        input: {
          readonly email: string;
          readonly role: "admin" | "member" | "reviewer";
          readonly tokenHash: string;
          readonly expiresAt: Date;
        },
      ) => ({
        id: inviteId,
        workspaceId,
        email: input.email,
        role: input.role,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        usedAt: null,
        createdById: userId,
        createdAt: new Date(),
      }),
    );
    const repository = {
      createInvite,
      acceptInvite: vi.fn(),
    } as unknown as WorkspaceRepository;
    const service = createWorkspaceService(repository);

    const created = await service.createInvite(userId, workspaceId, {
      email: "  SUPPORT@Example.COM ",
      role: "reviewer",
    });

    const persisted = createInvite.mock.calls[0]?.[1];
    expect(persisted?.email).toBe("support@example.com");
    expect(persisted?.role).toBe("reviewer");
    expect(persisted?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(persisted?.tokenHash).toBe(
      createHash("sha256").update(created.token).digest("hex"),
    );
    expect(persisted?.tokenHash).not.toBe(created.token);
    expect(Date.parse(created.expiresAt) - Date.now()).toBeGreaterThan(
      6 * 24 * 60 * 60 * 1000,
    );
    expect(Date.parse(created.expiresAt) - Date.now()).toBeLessThan(
      8 * 24 * 60 * 60 * 1000,
    );
  });

  it("hashes the presented token before repository lookup and returns only membership details", async () => {
    const token = "T".repeat(43);
    const acceptInvite = vi.fn(async () => ({
      workspaceId,
      workspaceName: "Support team",
      role: "member" as const,
    }));
    const repository = {
      createInvite: vi.fn(),
      acceptInvite,
    } as unknown as WorkspaceRepository;
    const service = createWorkspaceService(repository);

    const accepted = await service.acceptInvite(userId, token);

    expect(acceptInvite).toHaveBeenCalledWith(
      userId,
      createHash("sha256").update(token).digest("hex"),
    );
    expect(accepted).toEqual({
      workspaceId,
      workspaceName: "Support team",
      role: "member",
    });
  });
});
