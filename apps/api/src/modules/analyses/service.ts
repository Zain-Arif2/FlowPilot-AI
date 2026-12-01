import {
  AgentPlanSchema,
  ReplyDecisionSchema,
  ReplyDraftSchema,
  ReplyEvidenceSchema,
  SupportAnalysisSchema,
  SupportReportSchema,
  SupportAnalysisCreateRequestSchema,
  type SupportAnalysisDto,
  type ReplyDraftDto,
} from "@flowpilot/shared";
import {
  SupportAnalysisSourceError,
  type SupportAnalysisRepository,
} from "@flowpilot/db/repositories";
import type { TenantContext } from "@flowpilot/db/tenant-transaction";
import { HttpError } from "../../errors/api-error.js";
import type { SupportAnalysisService } from "../../services/contracts.js";

type AnalysisRecord = NonNullable<
  Awaited<ReturnType<SupportAnalysisRepository["findById"]>>
>;
type DraftRecord = NonNullable<
  Awaited<ReturnType<SupportAnalysisRepository["updateDraft"]>>
>;

function toReplyDraft(draft: DraftRecord): ReplyDraftDto {
  return ReplyDraftSchema.parse({
    id: draft.id,
    complaintDocumentId: draft.complaintSource.documentId,
    complaintItemId: draft.complaintItemId,
    content: draft.content,
    evidence: ReplyEvidenceSchema.array().parse(draft.evidence),
    unsupportedClaims: draft.unsupportedClaims,
    revision: draft.revision,
    status: draft.status,
    decisions: draft.decisions.map((decision) =>
      ReplyDecisionSchema.parse({
        revision: decision.revision,
        decision: decision.decision,
        decidedById: decision.decidedById,
        decidedAt: decision.decidedAt.toISOString(),
      }),
    ),
  });
}

function toSupportAnalysis(analysis: AnalysisRecord): SupportAnalysisDto {
  const faqSource = analysis.sources.find((source) => source.role === "faq");
  if (!faqSource) {
    throw new Error("Support analysis is missing its required FAQ source.");
  }
  const report = analysis.report
    ? SupportReportSchema.parse({
        summary: analysis.report.summary,
        findings: analysis.report.findings,
        incompleteTasks: analysis.report.incompleteTasks,
        failedTasks: analysis.report.failedTasks,
        missingKnowledge: analysis.report.missingKnowledge,
        warnings: analysis.report.warnings,
      })
    : null;
  const complaintDocumentId = (sourceId: string): string => {
    const source = analysis.sources.find(
      (candidate) => candidate.id === sourceId && candidate.role === "complaint",
    );
    if (!source) {
      throw new Error("Reply draft is missing its complaint source.");
    }
    return source.documentId;
  };
  return SupportAnalysisSchema.parse({
    id: analysis.id,
    workspaceId: analysis.workspaceId,
    goal: analysis.goal,
    complaintDocumentIds: analysis.sources
      .filter((source) => source.role === "complaint")
      .map((source) => source.documentId),
    faqDocumentId: faqSource.documentId,
    plan:
      analysis.agentExecution.tasks.length === 0
        ? null
        : AgentPlanSchema.parse(analysis.agentExecution.plan),
    status: analysis.status,
    errorCode: analysis.errorCode,
    aiCallCount: analysis.agentExecution.aiCallCount,
    tasks: analysis.agentExecution.tasks.map((task) => ({
      id: task.id,
      agentId: task.agentId,
      status: task.status,
      errorCode: task.errorCode,
      failureReason: task.failureReason,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    })),
    report,
    drafts: analysis.drafts.map((draft) =>
      ReplyDraftSchema.parse({
        id: draft.id,
        complaintDocumentId: complaintDocumentId(draft.complaintSourceId),
        complaintItemId: draft.complaintItemId,
        content: draft.content,
        evidence: ReplyEvidenceSchema.array().parse(draft.evidence),
        unsupportedClaims: draft.unsupportedClaims,
        revision: draft.revision,
        status: draft.status,
        decisions: draft.decisions.map((decision) => ({
          revision: decision.revision,
          decision: decision.decision,
          decidedById: decision.decidedById,
          decidedAt: decision.decidedAt.toISOString(),
        })),
      }),
    ),
    createdAt: analysis.createdAt.toISOString(),
    updatedAt: analysis.updatedAt.toISOString(),
  });
}

export function createSupportAnalysisService(
  repository: SupportAnalysisRepository,
): SupportAnalysisService {
  function context(userId: string, workspaceId: string): TenantContext {
    return { userId, workspaceId };
  }

  return {
    async create(userId, workspaceId, input) {
      const request = SupportAnalysisCreateRequestSchema.parse(input);
      try {
        return toSupportAnalysis(
          await repository.createQueued(context(userId, workspaceId), request),
        );
      } catch (error) {
        if (error instanceof SupportAnalysisSourceError) {
          throw new HttpError(
            422,
            "INVALID_INPUT",
            "Choose ready complaint and FAQ documents from this workspace.",
          );
        }
        throw error;
      }
    },

    async list(userId, workspaceId) {
      const analyses = await repository.list(context(userId, workspaceId));
      return analyses.map((analysis) => toSupportAnalysis(analysis));
    },

    async get(userId, workspaceId, analysisId) {
      const analysis = await repository.findById(
        context(userId, workspaceId),
        analysisId,
      );
      return analysis ? toSupportAnalysis(analysis) : null;
    },

    async retry(userId, workspaceId, analysisId) {
      const analysis = await repository.retryFailed(
        context(userId, workspaceId),
        analysisId,
      );
      if (!analysis) {
        throw new HttpError(
          409,
          "CONFLICT",
          "This analysis has no retryable failed task or is already being retried.",
        );
      }
      return toSupportAnalysis(analysis);
    },

    async updateReply(userId, workspaceId, replyId, input) {
      const draft = await repository.updateDraft(
        context(userId, workspaceId),
        replyId,
        input,
      );
      if (!draft) {
        throw new HttpError(
          409,
          "CONFLICT",
          "The reply changed or is no longer available. Reload and try again.",
        );
      }
      return toReplyDraft(draft);
    },

    async decideReply(userId, workspaceId, replyId, input) {
      const draft = await repository.decideDraft(
        context(userId, workspaceId),
        replyId,
        input,
      );
      if (!draft) {
        throw new HttpError(
          409,
          "CONFLICT",
          "The reply changed or is no longer awaiting review.",
        );
      }
      return toReplyDraft(draft);
    },
  };
}
