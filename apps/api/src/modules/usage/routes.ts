import { Router, type RequestHandler } from "express";
import type { Router as ExpressRouter } from "express";
import { AiUsageTodaySchema } from "@flowpilot/shared";
import { HttpError } from "../../errors/api-error.js";
import {
  createWorkspaceAuthorization,
  requireWorkspaceRole,
} from "../../middleware/workspace.js";
import type {
  WorkspaceAiUsageService,
  WorkspaceService,
} from "../../services/contracts.js";

export function createWorkspaceUsageRouter(
  service: WorkspaceAiUsageService,
  workspaces: WorkspaceService,
  authenticate: RequestHandler,
): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  const authorizeWorkspace = createWorkspaceAuthorization(({ userId, workspaceId }) =>
    workspaces.roleFor(userId, workspaceId),
  );

  router.get(
    "/:workspaceId/usage/ai",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      if (!request.authUser || typeof request.params.workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      response.status(200).json(AiUsageTodaySchema.parse(await service.getToday()));
    },
  );

  return router;
}
