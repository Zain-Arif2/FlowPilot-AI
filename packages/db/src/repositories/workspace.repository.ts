import type { Prisma, PrismaClient, WorkspaceMemberRole } from "@prisma/client";
import {
  TenantAccessError,
  withTenantTransaction,
  withUserTransaction,
  type TenantContext,
} from "../tenant-transaction.js";
import { measureDatabaseQuery } from "../query-metrics.js";

export class WorkspaceMembershipError extends Error {
  constructor(
    readonly code:
      | "ADMIN_REQUIRED"
      | "LAST_ADMIN"
      | "MEMBER_NOT_FOUND",
  ) {
    super(code);
    this.name = "WorkspaceMembershipError";
  }
}

export class WorkspaceInviteError extends Error {
  constructor(
    readonly code:
      | "INVITE_INVALID"
      | "INVITE_EXPIRED"
      | "INVITE_REVOKED"
      | "INVITE_USED"
      | "INVITE_EMAIL_MISMATCH"
      | "ALREADY_MEMBER",
  ) {
    super(code);
    this.name = "WorkspaceInviteError";
  }
}

async function assertAdmin(
  transaction: Prisma.TransactionClient,
  context: TenantContext,
): Promise<void> {
  const member = await transaction.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: context.workspaceId,
        userId: context.userId,
      },
    },
    select: { role: true },
  });
  if (member?.role !== "admin") {
    throw new WorkspaceMembershipError("ADMIN_REQUIRED");
  }
}

async function lockWorkspace(
  transaction: Prisma.TransactionClient,
  workspaceId: string,
): Promise<void> {
  await transaction.$queryRaw`
    SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE
  `;
}

export function createWorkspaceRepository(client: PrismaClient) {
  return {
    listAccessible(userId: string) {
      return withUserTransaction(client, userId, (transaction) =>
        measureDatabaseQuery(() =>
          transaction.workspace.findMany({
            where: { members: { some: { userId } } },
            include: {
              members: { where: { userId }, select: { role: true } },
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          }),
        ),
      );
    },

    createOwned(userId: string, name: string) {
      return withUserTransaction(client, userId, async (transaction) => {
        await transaction.$executeRaw`
          SELECT set_config('app.workspace_owner_setup', 'true', true)
        `;
        const workspace = await transaction.workspace.create({
          data: { ownerId: userId, name },
        });
        await transaction.$executeRaw`
          SELECT set_config('app.workspace_id', ${workspace.id}, true)
        `;
        await transaction.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId,
            role: "admin",
          },
        });
        return { ...workspace, members: [{ role: "admin" as const }] };
      });
    },

    renameAdmin(context: TenantContext, name: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        await assertAdmin(transaction, context);
        const changed = await transaction.workspace.updateMany({
          where: { id: context.workspaceId },
          data: { name },
        });
        if (changed.count !== 1) return null;
        return transaction.workspace.findUnique({
          where: { id: context.workspaceId },
          include: {
            members: {
              where: { userId: context.userId },
              select: { role: true },
            },
          },
        });
      });
    },

    async roleFor(userId: string, workspaceId: string): Promise<WorkspaceMemberRole | null> {
      try {
        return await withTenantTransaction(
          client,
          { userId, workspaceId },
          async (transaction) => {
            const member = await transaction.workspaceMember.findUnique({
              where: { workspaceId_userId: { workspaceId, userId } },
              select: { role: true },
            });
            return member?.role ?? null;
          },
        );
      } catch (error) {
        if (error instanceof TenantAccessError) return null;
        throw error;
      }
    },

    async isOwner(userId: string, workspaceId: string): Promise<boolean> {
      try {
        return await withTenantTransaction(
          client,
          { userId, workspaceId },
          async (transaction) =>
            (await transaction.workspace.findFirst({
              where: { id: workspaceId, ownerId: userId },
              select: { id: true },
            })) !== null,
        );
      } catch (error) {
        if (error instanceof TenantAccessError) return false;
        throw error;
      }
    },

    listMembers(context: TenantContext) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.workspaceMember.findMany({
          where: { workspaceId: context.workspaceId },
          include: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
      );
    },

    listInvites(context: TenantContext) {
      return withTenantTransaction(client, context, async (transaction) => {
        await assertAdmin(transaction, context);
        return transaction.workspaceInvite.findMany({
          where: { workspaceId: context.workspaceId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
      });
    },

    createInvite(
      context: TenantContext,
      input: {
        readonly email: string;
        readonly role: WorkspaceMemberRole;
        readonly tokenHash: string;
        readonly expiresAt: Date;
      },
    ) {
      return withTenantTransaction(client, context, async (transaction) => {
        await assertAdmin(transaction, context);
        return transaction.workspaceInvite.create({
          data: {
            workspaceId: context.workspaceId,
            email: input.email,
            role: input.role,
            tokenHash: input.tokenHash,
            expiresAt: input.expiresAt,
            createdById: context.userId,
          },
        });
      });
    },

    revokeInvite(context: TenantContext, inviteId: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        await assertAdmin(transaction, context);
        const updated = await transaction.workspaceInvite.updateMany({
          where: {
            id: inviteId,
            workspaceId: context.workspaceId,
            revokedAt: null,
            usedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        return updated.count === 1;
      });
    },

    updateMemberRole(
      context: TenantContext,
      memberId: string,
      role: WorkspaceMemberRole,
    ) {
      return withTenantTransaction(client, context, async (transaction) => {
        await lockWorkspace(transaction, context.workspaceId);
        await assertAdmin(transaction, context);
        const target = await transaction.workspaceMember.findFirst({
          where: { id: memberId, workspaceId: context.workspaceId },
          select: { id: true, userId: true, role: true },
        });
        if (!target) throw new WorkspaceMembershipError("MEMBER_NOT_FOUND");
        const workspace = await transaction.workspace.findUnique({
          where: { id: context.workspaceId },
          select: { ownerId: true },
        });
        if (target.role === "admin" && role !== "admin") {
          const adminCount = await transaction.workspaceMember.count({
            where: { workspaceId: context.workspaceId, role: "admin" },
          });
          if (adminCount <= 1) throw new WorkspaceMembershipError("LAST_ADMIN");
        }
        if (target.userId === workspace?.ownerId && role !== "admin") {
          const replacementAdmin = await transaction.workspaceMember.findFirst({
            where: {
              workspaceId: context.workspaceId,
              role: "admin",
              userId: { not: target.userId },
            },
            select: { userId: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          if (!replacementAdmin) throw new WorkspaceMembershipError("LAST_ADMIN");
          await transaction.workspace.update({
            where: { id: context.workspaceId },
            data: { ownerId: replacementAdmin.userId },
          });
        }
        await transaction.workspaceMember.update({
          where: { id: target.id },
          data: { role },
        });
        return transaction.workspaceMember.findUnique({
          where: { id: target.id },
          include: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
          },
        });
      });
    },

    removeMember(context: TenantContext, memberId: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        await lockWorkspace(transaction, context.workspaceId);
        await assertAdmin(transaction, context);
        const target = await transaction.workspaceMember.findFirst({
          where: { id: memberId, workspaceId: context.workspaceId },
          select: { id: true, userId: true, role: true },
        });
        if (!target) throw new WorkspaceMembershipError("MEMBER_NOT_FOUND");
        const workspace = await transaction.workspace.findUnique({
          where: { id: context.workspaceId },
          select: { ownerId: true },
        });
        if (target.role === "admin") {
          const adminCount = await transaction.workspaceMember.count({
            where: { workspaceId: context.workspaceId, role: "admin" },
          });
          if (adminCount <= 1) throw new WorkspaceMembershipError("LAST_ADMIN");
        }
        if (target.userId === workspace?.ownerId) {
          const replacementAdmin = await transaction.workspaceMember.findFirst({
            where: {
              workspaceId: context.workspaceId,
              role: "admin",
              userId: { not: target.userId },
            },
            select: { userId: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          if (!replacementAdmin) throw new WorkspaceMembershipError("LAST_ADMIN");
          await transaction.workspace.update({
            where: { id: context.workspaceId },
            data: { ownerId: replacementAdmin.userId },
          });
        }
        const removed = await transaction.workspaceMember.deleteMany({
          where: { id: target.id, workspaceId: context.workspaceId },
        });
        return removed.count === 1;
      });
    },

    acceptInvite(userId: string, tokenHash: string) {
      return withUserTransaction(client, userId, async (transaction) => {
        const invite = await transaction.workspaceInvite.findUnique({
          where: { tokenHash },
        });
        if (!invite) throw new WorkspaceInviteError("INVITE_INVALID");
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: { email: true },
        });
        if (!user || user.email.toLowerCase() !== invite.email.toLowerCase()) {
          throw new WorkspaceInviteError("INVITE_EMAIL_MISMATCH");
        }
        const now = new Date();
        if (invite.revokedAt) throw new WorkspaceInviteError("INVITE_REVOKED");
        if (invite.usedAt) throw new WorkspaceInviteError("INVITE_USED");
        if (invite.expiresAt <= now) throw new WorkspaceInviteError("INVITE_EXPIRED");

        await transaction.$executeRaw`
          SELECT set_config('app.workspace_id', ${invite.workspaceId}, true)
        `;
        const existingMembership = await transaction.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: invite.workspaceId,
              userId,
            },
          },
          select: { id: true },
        });
        if (existingMembership) throw new WorkspaceInviteError("ALREADY_MEMBER");

        const consumed = await transaction.workspaceInvite.updateMany({
          where: {
            id: invite.id,
            workspaceId: invite.workspaceId,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (consumed.count !== 1) throw new WorkspaceInviteError("INVITE_USED");
        await transaction.workspaceMember.create({
          data: {
            workspaceId: invite.workspaceId,
            userId,
            role: invite.role,
          },
        });
        const workspace = await transaction.workspace.findUnique({
          where: { id: invite.workspaceId },
          select: { id: true, name: true },
        });
        if (!workspace) throw new WorkspaceInviteError("INVITE_INVALID");
        return { workspaceId: workspace.id, workspaceName: workspace.name, role: invite.role };
      });
    },
  };
}

export type WorkspaceRepository = ReturnType<typeof createWorkspaceRepository>;
