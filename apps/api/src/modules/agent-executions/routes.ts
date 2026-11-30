import { Router, type RequestHandler } from "express";
import type { Router as ExpressRouter } from "express";
import {
  AgentExecutionCreateRequestSchema,
  AgentExecutionStatusResponseSchema,
  UuidSchema,
} from "@flowpilot/shared";
import { HttpError } from "../../errors/api-error.js";
import {
  createWorkspaceAuthorization,
  requireWorkspaceRole,
} from "../../middleware/workspace.js";
import type {
  AgentExecutionService,
  WorkspaceService,
} from "../../services/contracts.js";
import { parseInput } from "../../validation.js";

export function createAgentExecutionRouter(
  service: AgentExecutionService,
  workspaces: WorkspaceService,
  authenticate: RequestHandler,
): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  const authorizeWorkspace = createWorkspaceAuthorization(({ userId, workspaceId }) =>
    workspaces.roleFor(userId, workspaceId),
  );

  router.post(
    "/:workspaceId/agent-executions",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const input = parseInput(AgentExecutionCreateRequestSchema, request.body);
      const execution = await service.create(user.id, workspaceId, input.goal);
      response.status(202).json(AgentExecutionStatusResponseSchema.parse(execution));
    },
  );

  router.get(
    "/:workspaceId/agent-executions/:executionId",
    authorizeWorkspace,
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, executionId } = request.params;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      if (
        typeof executionId !== "string" ||
        !UuidSchema.safeParse(executionId).success
      ) {
        throw new HttpError(404, "NOT_FOUND", "Agent execution was not found.");
      }
      const execution = await service.get(user.id, workspaceId, executionId);
      if (!execution) {
        throw new HttpError(404, "NOT_FOUND", "Agent execution was not found.");
      }
      response.status(200).json(AgentExecutionStatusResponseSchema.parse(execution));
    },
  );

  return router;
}
