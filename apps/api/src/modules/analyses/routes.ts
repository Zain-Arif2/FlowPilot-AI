import { Router, type RequestHandler } from "express";
import type { Router as ExpressRouter } from "express";
import {
  ReplyDecisionRequestSchema,
  ReplyDraftEditRequestSchema,
  ReplyDraftSchema,
  SupportAnalysisCreateRequestSchema,
  SupportAnalysisListSchema,
  SupportAnalysisSchema,
  UuidSchema,
} from "@flowpilot/shared";
import { HttpError } from "../../errors/api-error.js";
import {
  createWorkspaceAuthorization,
  requireWorkspaceRole,
} from "../../middleware/workspace.js";
import type {
  SupportAnalysisService,
  WorkspaceService,
} from "../../services/contracts.js";
import { parseInput } from "../../validation.js";

export function createSupportAnalysisRouter(
  service: SupportAnalysisService,
  workspaces: WorkspaceService,
  authenticate: RequestHandler,
): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  const authorizeWorkspace = createWorkspaceAuthorization(({ userId, workspaceId }) =>
    workspaces.roleFor(userId, workspaceId),
  );

  router.get(
    "/:workspaceId/analyses",
    authorizeWorkspace,
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      response
        .status(200)
        .json(
          SupportAnalysisListSchema.parse(await service.list(user.id, workspaceId)),
        );
    },
  );

  router.post(
    "/:workspaceId/analyses",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      const user = request.authUser;
      const workspaceId = request.params.workspaceId;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      const input = parseInput(SupportAnalysisCreateRequestSchema, request.body);
      const analysis = await service.create(user.id, workspaceId, input);
      response.status(202).json(SupportAnalysisSchema.parse(analysis));
    },
  );

  router.get(
    "/:workspaceId/analyses/:analysisId",
    authorizeWorkspace,
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, analysisId } = request.params;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      if (typeof analysisId !== "string" || !UuidSchema.safeParse(analysisId).success) {
        throw new HttpError(404, "NOT_FOUND", "Analysis was not found.");
      }
      const analysis = await service.get(user.id, workspaceId, analysisId);
      if (!analysis) throw new HttpError(404, "NOT_FOUND", "Analysis was not found.");
      response.status(200).json(SupportAnalysisSchema.parse(analysis));
    },
  );

  router.post(
    "/:workspaceId/analyses/:analysisId/retry",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, analysisId } = request.params;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      if (typeof analysisId !== "string" || !UuidSchema.safeParse(analysisId).success) {
        throw new HttpError(404, "NOT_FOUND", "Analysis was not found.");
      }
      const analysis = await service.retry(user.id, workspaceId, analysisId);
      response.status(202).json(SupportAnalysisSchema.parse(analysis));
    },
  );

  router.patch(
    "/:workspaceId/replies/:replyId",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, replyId } = request.params;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      if (typeof replyId !== "string" || !UuidSchema.safeParse(replyId).success) {
        throw new HttpError(404, "NOT_FOUND", "Reply was not found.");
      }
      const input = parseInput(ReplyDraftEditRequestSchema, request.body);
      response
        .status(200)
        .json(
          ReplyDraftSchema.parse(
            await service.updateReply(user.id, workspaceId, replyId, input),
          ),
        );
    },
  );

  router.post(
    "/:workspaceId/replies/:replyId/decisions",
    authorizeWorkspace,
    requireWorkspaceRole("admin", "reviewer"),
    async (request, response) => {
      const user = request.authUser;
      const { workspaceId, replyId } = request.params;
      if (!user || typeof workspaceId !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Workspace was not found.");
      }
      if (typeof replyId !== "string" || !UuidSchema.safeParse(replyId).success) {
        throw new HttpError(404, "NOT_FOUND", "Reply was not found.");
      }
      const input = parseInput(ReplyDecisionRequestSchema, request.body);
      response
        .status(200)
        .json(
          ReplyDraftSchema.parse(
            await service.decideReply(user.id, workspaceId, replyId, input),
          ),
        );
    },
  );

  return router;
}
