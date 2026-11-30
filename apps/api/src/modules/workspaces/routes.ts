import { Router, type RequestHandler } from "express";
import type { Router as ExpressRouter } from "express";
import {
  AcceptWorkspaceInviteRequestSchema,
  CreateWorkspaceRequestSchema,
  CreateWorkspaceInviteRequestSchema,
  CreateWorkspaceInviteResponseSchema,
  WorkspaceInviteAcceptanceSchema,
  WorkspaceInviteListSchema,
  WorkspaceMemberListSchema,
  UpdateWorkspaceMemberRoleRequestSchema,
  UuidSchema,
  WorkspaceSchema,
} from "@flowpilot/shared";
import { HttpError } from "../../errors/api-error.js";
import type { WorkspaceService } from "../../services/contracts.js";
import { parseInput } from "../../validation.js";
import {
  createWorkspaceAuthorization,
  requireWorkspaceRole,
} from "../../middleware/workspace.js";

export function createWorkspaceRouter(
  service: WorkspaceService,
  authenticate: RequestHandler,
): ExpressRouter {
  const router = Router();
  router.use(authenticate);

  router.get("/", async (request, response) => {
    const user = request.authUser;
    if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sign-in is required.");
    const workspaces = await service.list(user.id);
    response.status(200).json(workspaces.map((workspace) => WorkspaceSchema.parse(workspace)));
  });

  router.post("/", async (request, response) => {
    const user = request.authUser;
    if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sign-in is required.");
    const input = parseInput(CreateWorkspaceRequestSchema, request.body);
    const workspace = await service.create(user.id, input.name);
    response.status(201).json(WorkspaceSchema.parse(workspace));
  });

  router.post("/invites/accept", async (request, response) => {
    const user = request.authUser;
    if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sign-in is required.");
    const input = parseInput(AcceptWorkspaceInviteRequestSchema, request.body);
    const accepted = await service.acceptInvite(user.id, input.token);
    response.status(200).json(WorkspaceInviteAcceptanceSchema.parse(accepted));
  });

  const authorizeWorkspace = createWorkspaceAuthorization(({ userId, workspaceId }) =>
    service.roleFor(userId, workspaceId),
  );

  router.patch(
    "/:workspaceId",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sign-in is required.");
      if (typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const input = parseInput(CreateWorkspaceRequestSchema, request.body);
      const workspace = await service.rename(user.id, workspaceId, input.name);
      if (!workspace) throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      response.status(200).json(WorkspaceSchema.parse(workspace));
    },
  );

  router.get(
    "/:workspaceId/members",
    authorizeWorkspace,
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const members = await service.listMembers(user.id, workspaceId);
      response.status(200).json(WorkspaceMemberListSchema.parse(members));
    },
  );

  router.patch(
    "/:workspaceId/members/:memberId",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, memberId } = request.params;
      if (
        !user ||
        typeof workspaceId !== "string" ||
        typeof memberId !== "string" ||
        !UuidSchema.safeParse(memberId).success
      ) {
        throw new HttpError(404, "NOT_FOUND", "Workspace member was not found.");
      }
      const input = parseInput(UpdateWorkspaceMemberRoleRequestSchema, request.body);
      const member = await service.updateMemberRole(
        user.id,
        workspaceId,
        memberId,
        input.role,
      );
      if (!member) throw new HttpError(404, "NOT_FOUND", "Workspace member was not found.");
      response.status(200).json(member);
    },
  );

  router.delete(
    "/:workspaceId/members/:memberId",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, memberId } = request.params;
      if (
        !user ||
        typeof workspaceId !== "string" ||
        typeof memberId !== "string" ||
        !UuidSchema.safeParse(memberId).success
      ) {
        throw new HttpError(404, "NOT_FOUND", "Workspace member was not found.");
      }
      await service.removeMember(user.id, workspaceId, memberId);
      response.status(204).end();
    },
  );

  router.get(
    "/:workspaceId/invites",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const invites = await service.listInvites(user.id, workspaceId);
      response.status(200).json(WorkspaceInviteListSchema.parse(invites));
    },
  );

  router.post(
    "/:workspaceId/invites",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const input = parseInput(CreateWorkspaceInviteRequestSchema, request.body);
      const invite = await service.createInvite(user.id, workspaceId, input);
      response.status(201).json(CreateWorkspaceInviteResponseSchema.parse(invite));
    },
  );

  router.delete(
    "/:workspaceId/invites/:inviteId",
    authorizeWorkspace,
    requireWorkspaceRole("admin"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, inviteId } = request.params;
      if (
        !user ||
        typeof workspaceId !== "string" ||
        typeof inviteId !== "string" ||
        !UuidSchema.safeParse(inviteId).success
      ) {
        throw new HttpError(404, "NOT_FOUND", "Invitation was not found.");
      }
      await service.revokeInvite(user.id, workspaceId, inviteId);
      response.status(204).end();
    },
  );

  return router;
}
