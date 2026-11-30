import type { RequestHandler } from "express";
import {
  TenantAccessError,
  withVerifiedWorkspaceMember,
  withTenantTransaction,
} from "@flowpilot/db/tenant-transaction";
import type { PrismaClient } from "@flowpilot/db";
import { recordRequestTiming } from "@flowpilot/db";
import { HttpError } from "../errors/api-error.js";
import { UuidSchema, type WorkspaceMemberRole } from "@flowpilot/shared";

export interface WorkspaceAccess {
  readonly userId: string;
  readonly workspaceId: string;
}

export type WorkspaceVerifier = (
  context: WorkspaceAccess,
) => Promise<WorkspaceMemberRole | null>;

export function createWorkspaceAuthorization(
  verifyWorkspace: WorkspaceVerifier,
): RequestHandler {
  return async (request, _response, next) => {
    const user = request.authUser;
    const workspaceId = request.params.workspaceId;
    if (!user) {
      next(new HttpError(401, "UNAUTHENTICATED", "Sign-in is required."));
      return;
    }
    if (typeof workspaceId !== "string") {
      next(new HttpError(404, "NOT_FOUND", "Workspace was not found."));
      return;
    }
    if (!UuidSchema.safeParse(workspaceId).success) {
      next(new HttpError(404, "NOT_FOUND", "Workspace was not found."));
      return;
    }

    const context = { userId: user.id, workspaceId };
    const startedAt = performance.now();
    let role: WorkspaceMemberRole | null;
    try {
      role = await verifyWorkspace(context);
    } finally {
      recordRequestTiming(
        "tenantAuthDurationMs",
        performance.now() - startedAt,
      );
    }
    if (!role) {
      next(new HttpError(404, "NOT_FOUND", "Workspace was not found."));
      return;
    }
    request.workspaceContext = context;
    request.workspaceRole = role;
    withVerifiedWorkspaceMember(context, next);
  };
}

export function requireWorkspaceRole(
  ...allowedRoles: readonly WorkspaceMemberRole[]
): RequestHandler {
  return (request, _response, next) => {
    if (!request.workspaceRole || !allowedRoles.includes(request.workspaceRole)) {
      next(
        new HttpError(
          403,
          "FORBIDDEN",
          "Your workspace role does not allow this action.",
        ),
      );
      return;
    }
    next();
  };
}

export function createPrismaWorkspaceVerifier(client: PrismaClient): WorkspaceVerifier {
  return async (context) => {
    try {
      const workspace = await withTenantTransaction(client, context, (transaction) =>
        transaction.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: context.workspaceId,
              userId: context.userId,
            },
          },
          select: { role: true },
        }),
      );
      return workspace?.role ?? null;
    } catch (error) {
      if (error instanceof TenantAccessError) return null;
      throw error;
    }
  };
}
