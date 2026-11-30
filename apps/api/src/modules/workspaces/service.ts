import { createHash, randomBytes } from "node:crypto";
import {
  AcceptWorkspaceInviteRequestSchema,
  CreateWorkspaceRequestSchema,
  CreateWorkspaceInviteRequestSchema,
  CreateWorkspaceInviteResponseSchema,
  WorkspaceInviteAcceptanceSchema,
  WorkspaceInviteSchema,
  WorkspaceMemberSchema,
  WorkspaceMemberRoleSchema,
  WorkspaceSchema,
  type Workspace,
  type WorkspaceMemberRole,
} from "@flowpilot/shared";
import {
  WorkspaceInviteError,
  WorkspaceMembershipError,
  type WorkspaceRepository,
} from "@flowpilot/db/repositories";
import { TenantAccessError } from "@flowpilot/db/tenant-transaction";
import type { WorkspaceService } from "../../services/contracts.js";
import { HttpError } from "../../errors/api-error.js";

function toWorkspace(value: {
  id: string;
  ownerId: string;
  name: string;
  createdAt: Date;
  members?: readonly { role: WorkspaceMemberRole }[];
}): Workspace {
  const role = value.members?.[0]?.role;
  if (!role) throw new Error("Workspace access role is missing.");
  return WorkspaceSchema.parse({
    id: value.id,
    ownerId: value.ownerId,
    name: value.name,
    createdAt: value.createdAt.toISOString(),
    role,
  });
}

function mapMembershipError(error: unknown): never {
  if (error instanceof TenantAccessError) {
    throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
  }
  if (!(error instanceof WorkspaceMembershipError)) throw error;
  if (error.code === "ADMIN_REQUIRED") {
    throw new HttpError(403, "FORBIDDEN", "Workspace administrator permission is required.");
  }
  if (error.code === "MEMBER_NOT_FOUND") {
    throw new HttpError(404, "NOT_FOUND", "Workspace member was not found.");
  }
  throw new HttpError(409, "CONFLICT", "The last workspace administrator cannot be removed or demoted.");
}

function mapInviteError(error: unknown): never {
  if (!(error instanceof WorkspaceInviteError)) throw error;
  if (error.code === "INVITE_EMAIL_MISMATCH") {
    throw new HttpError(403, "FORBIDDEN", "This invitation is bound to a different email address.");
  }
  if (error.code === "ALREADY_MEMBER") {
    throw new HttpError(409, "CONFLICT", "You already belong to this workspace.");
  }
  throw new HttpError(404, "NOT_FOUND", "This invitation is invalid, expired, revoked, or already used.");
}

export function createWorkspaceService(
  repository: WorkspaceRepository,
): WorkspaceService {
  return {
    async list(userId) {
      const workspaces = await repository.listAccessible(userId);
      return workspaces.map(toWorkspace);
    },

    async create(userId, name) {
      const input = CreateWorkspaceRequestSchema.parse({ name });
      return toWorkspace(await repository.createOwned(userId, input.name));
    },

    async rename(userId, workspaceId, name) {
      const input = CreateWorkspaceRequestSchema.parse({ name });
      try {
        const workspace = await repository.renameAdmin(
          { userId, workspaceId },
          input.name,
        );
        return workspace ? toWorkspace(workspace) : null;
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async roleFor(userId, workspaceId) {
      return repository.roleFor(userId, workspaceId);
    },

    async verifyOwner(userId, workspaceId) {
      return repository.isOwner(userId, workspaceId);
    },

    async listMembers(userId, workspaceId) {
      try {
        return (await repository.listMembers({ userId, workspaceId })).map((member) =>
          WorkspaceMemberSchema.parse({
            id: member.id,
            userId: member.userId,
            email: member.user.email,
            firstName: member.user.firstName,
            lastName: member.user.lastName,
            role: member.role,
            createdAt: member.createdAt.toISOString(),
          }),
        );
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async listInvites(userId, workspaceId) {
      try {
        return (await repository.listInvites({ userId, workspaceId })).map((invite) =>
          WorkspaceInviteSchema.parse({
            id: invite.id,
            email: invite.email,
            role: invite.role,
            expiresAt: invite.expiresAt.toISOString(),
            revokedAt: invite.revokedAt?.toISOString() ?? null,
            usedAt: invite.usedAt?.toISOString() ?? null,
            createdAt: invite.createdAt.toISOString(),
          }),
        );
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async createInvite(userId, workspaceId, rawInput) {
      const input = CreateWorkspaceInviteRequestSchema.parse(rawInput);
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      try {
        const invite = await repository.createInvite(
          { userId, workspaceId },
          {
            ...input,
            tokenHash,
            expiresAt,
          },
        );
        return CreateWorkspaceInviteResponseSchema.parse({
          id: invite.id,
          token,
          expiresAt: invite.expiresAt.toISOString(),
        });
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async revokeInvite(userId, workspaceId, inviteId) {
      try {
        const revoked = await repository.revokeInvite(
          { userId, workspaceId },
          inviteId,
        );
        if (!revoked) {
          throw new HttpError(404, "NOT_FOUND", "Pending invitation was not found.");
        }
        return true;
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async updateMemberRole(userId, workspaceId, memberId, rawRole) {
      const role = WorkspaceMemberRoleSchema.parse(rawRole);
      try {
        const member = await repository.updateMemberRole(
          { userId, workspaceId },
          memberId,
          role,
        );
        if (!member) return null;
        return WorkspaceMemberSchema.parse({
          id: member.id,
          userId: member.userId,
          email: member.user.email,
          firstName: member.user.firstName,
          lastName: member.user.lastName,
          role: member.role,
          createdAt: member.createdAt.toISOString(),
        });
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async removeMember(userId, workspaceId, memberId) {
      try {
        const removed = await repository.removeMember(
          { userId, workspaceId },
          memberId,
        );
        if (!removed) {
          throw new HttpError(404, "NOT_FOUND", "Workspace member was not found.");
        }
        return true;
      } catch (error) {
        mapMembershipError(error);
      }
    },

    async acceptInvite(userId, rawToken) {
      const { token } = AcceptWorkspaceInviteRequestSchema.parse({ token: rawToken });
      const tokenHash = createHash("sha256").update(token).digest("hex");
      try {
        return WorkspaceInviteAcceptanceSchema.parse(
          await repository.acceptInvite(userId, tokenHash),
        );
      } catch (error) {
        mapInviteError(error);
      }
    },
  };
}
