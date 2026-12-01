import { Router, type RequestHandler } from "express";
import type { Router as ExpressRouter } from "express";
import {
  RestaurantReviewBatchRequestSchema,
  RestaurantReviewBatchResponseSchema,
} from "@flowpilot/shared";
import {
  createWorkspaceAuthorization,
  requireWorkspaceRole,
} from "../../middleware/workspace.js";
import type { WorkspaceService } from "../../services/contracts.js";
import type { RestaurantReviewService } from "./service.js";
import { parseInput } from "../../validation.js";
import { HttpError } from "../../errors/api-error.js";

export function createRestaurantReviewRouter(
  service: RestaurantReviewService,
  workspaces: WorkspaceService,
  authenticate: RequestHandler,
): ExpressRouter {
  const router = Router();
  router.use(authenticate);
  router.post(
    "/:workspaceId/reviews/analyze",
    createWorkspaceAuthorization(({ userId, workspaceId }) =>
      workspaces.roleFor(userId, workspaceId),
    ),
    requireWorkspaceRole("admin", "member"),
    async (request, response) => {
      if (!request.authUser) {
        throw new HttpError(401, "UNAUTHENTICATED", "Sign-in is required.");
      }
      const input = parseInput(RestaurantReviewBatchRequestSchema, request.body);
      response
        .status(200)
        .json(RestaurantReviewBatchResponseSchema.parse(await service.analyze(input)));
    },
  );
  return router;
}
