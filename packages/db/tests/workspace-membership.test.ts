import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { withVerifiedWorkspaceMember } from "../src/tenant-transaction.js";
import { createWorkspaceRepository } from "../src/repositories/workspace.repository.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const otherWorkspaceId = "00000000-0000-4000-8000-000000000012";
const memberId = "00000000-0000-4000-8000-000000000021";
const inviteId = "00000000-0000-4000-8000-000000000031";

function createInviteRepository(
  overrides: {
    readonly invite?: Record<string, unknown> | null;
    readonly email?: string;
    readonly consumedCount?: number;
    readonly existingMembership?: { readonly id: string } | null;
  } = {},
) {
  const inviteData = {
    id: inviteId,
    workspaceId,
    email: "member@example.com",
    role: "reviewer",
    tokenHash: "a".repeat(64),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    usedAt: null,
    createdById: userId,
    createdAt: new Date(),
  };
  const invite =
    overrides.invite === null ? null : { ...inviteData, ...overrides.invite };
  const workspaceInvite = {
    findUnique: vi.fn(async () => invite),
    updateMany: vi.fn(async () => ({ count: overrides.consumedCount ?? 1 })),
  };
  const workspaceMember = {
    findUnique: vi.fn(async () => overrides.existingMembership ?? null),
    create: vi.fn(async () => ({ id: memberId })),
  };
  const transaction = {
    $executeRaw: vi.fn(async () => 1),
    workspaceInvite,
    user: {
      findUnique: vi.fn(async () => ({
        email: overrides.email ?? "member@example.com",
      })),
    },
    workspaceMember,
    workspace: {
      findUnique: vi.fn(async () => ({ id: workspaceId, name: "Support team" })),
    },
  };
  const client = {
    $transaction: vi.fn(
      async <T>(operation: (value: typeof transaction) => Promise<T>) =>
        operation(transaction),
    ),
  };
  return {
    repository: createWorkspaceRepository(client as unknown as PrismaClient),
    transaction,
  };
}

describe("workspace invite acceptance", () => {
  it("creates the invited role only after atomically consuming the matching invite", async () => {
    const { repository, transaction } = createInviteRepository();

    const accepted = await repository.acceptInvite(userId, "a".repeat(64));

    expect(accepted).toEqual({
      workspaceId,
      workspaceName: "Support team",
      role: "reviewer",
    });
    expect(transaction.workspaceInvite.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId,
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        }),
        data: { usedAt: expect.any(Date) },
      }),
    );
    expect(
      transaction.workspaceInvite.updateMany.mock.invocationCallOrder[0],
    ).toBeLessThan(transaction.workspaceMember.create.mock.invocationCallOrder[0] ?? 0);
    expect(transaction.workspaceMember.create).toHaveBeenCalledWith({
      data: { workspaceId, userId, role: "reviewer" },
    });
  });

  const invalidInviteCases: readonly {
    readonly label: string;
    readonly invite: Record<string, unknown>;
    readonly code: string;
  }[] = [
    {
      label: "expired",
      invite: { expiresAt: new Date(Date.now() - 60_000) },
      code: "INVITE_EXPIRED",
    },
    { label: "revoked", invite: { revokedAt: new Date() }, code: "INVITE_REVOKED" },
    { label: "already used", invite: { usedAt: new Date() }, code: "INVITE_USED" },
  ];

  it.each(invalidInviteCases)(
    "rejects an $label invite without creating membership",
    async ({ invite, code }) => {
      const { repository, transaction } = createInviteRepository({ invite });

      await expect(
        repository.acceptInvite(userId, "a".repeat(64)),
      ).rejects.toMatchObject({
        code,
      });
      expect(transaction.workspaceMember.create).not.toHaveBeenCalled();
    },
  );

  it("rejects a bound-email mismatch before consuming the invite", async () => {
    const { repository, transaction } = createInviteRepository({
      email: "different@example.com",
    });

    await expect(repository.acceptInvite(userId, "a".repeat(64))).rejects.toMatchObject(
      {
        code: "INVITE_EMAIL_MISMATCH",
      },
    );
    expect(transaction.workspaceInvite.updateMany).not.toHaveBeenCalled();
    expect(transaction.workspaceMember.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown token without creating membership", async () => {
    const { repository, transaction } = createInviteRepository({ invite: null });

    await expect(repository.acceptInvite(userId, "a".repeat(64))).rejects.toMatchObject(
      {
        code: "INVITE_INVALID",
      },
    );
    expect(transaction.workspaceMember.create).not.toHaveBeenCalled();
  });

  it("does not create a second membership when the single-use claim loses a race", async () => {
    const { repository, transaction } = createInviteRepository({ consumedCount: 0 });

    await expect(repository.acceptInvite(userId, "a".repeat(64))).rejects.toMatchObject(
      {
        code: "INVITE_USED",
      },
    );
    expect(transaction.workspaceMember.create).not.toHaveBeenCalled();
  });
});

describe("workspace membership boundaries", () => {
  it("establishes owner setup RLS context around workspace and Admin creation", async () => {
    const workspace = {
      id: workspaceId,
      ownerId: userId,
      name: "Support team",
      createdAt: new Date(),
    };
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      workspace: {
        create: vi.fn(async () => workspace),
      },
      workspaceMember: {
        create: vi.fn(async () => ({ id: memberId })),
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createWorkspaceRepository(client as unknown as PrismaClient);

    await repository.createOwned(userId, workspace.name);

    expect(transaction.$executeRaw).toHaveBeenCalledTimes(3);
    expect(transaction.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.$executeRaw.mock.invocationCallOrder[1] ?? 0,
    );
    expect(transaction.$executeRaw.mock.invocationCallOrder[1]).toBeLessThan(
      transaction.workspace.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(transaction.workspace.create.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.$executeRaw.mock.invocationCallOrder[2] ?? 0,
    );
    expect(transaction.$executeRaw.mock.invocationCallOrder[2]).toBeLessThan(
      transaction.workspaceMember.create.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("queries a role using both the authenticated user and requested workspace", async () => {
    const memberLookup = vi.fn(async () => ({ id: memberId, role: "member" as const }));
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      workspaceMember: {
        findUnique: memberLookup,
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createWorkspaceRepository(client as unknown as PrismaClient);

    const role = await withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
      repository.roleFor(userId, workspaceId),
    );

    expect(role).toBe("member");
    expect(memberLookup).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true },
    });
  });

  it("denies role lookup when the user has no membership in the requested workspace", async () => {
    const membershipCheck = vi.fn(async () => null);
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      workspaceMember: {
        findUnique: membershipCheck,
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createWorkspaceRepository(client as unknown as PrismaClient);

    const role = await repository.roleFor(userId, otherWorkspaceId);

    expect(role).toBeNull();
    expect(membershipCheck).toHaveBeenCalledWith({
      where: {
        workspaceId_userId: {
          workspaceId: otherWorkspaceId,
          userId,
        },
      },
      select: { role: true },
    });
  });

  it("prevents demoting the last Admin", async () => {
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => []),
      workspaceMember: {
        findUnique: vi.fn(async () => ({ role: "admin" as const })),
        findFirst: vi.fn(async () => ({
          id: memberId,
          userId,
          role: "admin" as const,
        })),
        count: vi.fn(async () => 1),
        update: vi.fn(),
      },
      workspace: {
        findUnique: vi.fn(async () => ({ ownerId: userId })),
        update: vi.fn(),
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createWorkspaceRepository(client as unknown as PrismaClient);

    const update = repository.updateMemberRole(
      { userId, workspaceId },
      memberId,
      "member",
    );
    await expect(update).rejects.toMatchObject({ code: "LAST_ADMIN" });
    expect(transaction.workspaceMember.update).not.toHaveBeenCalled();
    expect(transaction.workspace.update).not.toHaveBeenCalled();
  });

  it("prevents removing the last Admin", async () => {
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => []),
      workspaceMember: {
        findUnique: vi.fn(async () => ({ role: "admin" as const })),
        findFirst: vi.fn(async () => ({
          id: memberId,
          userId,
          role: "admin" as const,
        })),
        count: vi.fn(async () => 1),
        deleteMany: vi.fn(),
      },
      workspace: {
        findUnique: vi.fn(async () => ({ ownerId: userId })),
        update: vi.fn(),
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createWorkspaceRepository(client as unknown as PrismaClient);

    await expect(
      repository.removeMember({ userId, workspaceId }, memberId),
    ).rejects.toMatchObject({ code: "LAST_ADMIN" });
    expect(transaction.workspaceMember.deleteMany).not.toHaveBeenCalled();
    expect(transaction.workspace.update).not.toHaveBeenCalled();
  });
});
