import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { SupportAnalysisCreateRequest, SupportReport } from "@flowpilot/shared";
import type { TenantContext } from "../tenant-transaction.js";
import { withTenantTransaction } from "../tenant-transaction.js";
import { measureDatabaseQuery, recordRequestTiming } from "../query-metrics.js";

const SUPPORT_ANALYSIS_INCLUDE = {
  sources: {
    include: { document: { select: { originalName: true } } },
    orderBy: { createdAt: "asc" as const },
  },
  agentExecution: {
    include: {
      tasks: {
        include: {
          dependencies: { select: { dependsOnTaskId: true } },
        },
        orderBy: { createdAt: "asc" as const },
      },
    },
  },
  report: true,
  drafts: {
    include: { decisions: { orderBy: { decidedAt: "asc" as const } } },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

export class SupportAnalysisSourceError extends Error {
  constructor() {
    super("One or more selected documents are not ready in this workspace.");
    this.name = "SupportAnalysisSourceError";
  }
}

export function createSupportAnalysisRepository(client: PrismaClient) {
  return {
    createQueued(context: TenantContext, input: SupportAnalysisCreateRequest) {
      return withTenantTransaction(client, context, async (transaction) => {
        const documentIds = [...input.complaintDocumentIds, input.faqDocumentId];
        const readyDocuments = await transaction.document.findMany({
          where: {
            workspaceId: context.workspaceId,
            id: { in: documentIds },
            status: "ready",
            textPublicId: { not: null },
          },
          select: { id: true },
        });
        if (readyDocuments.length !== documentIds.length) {
          throw new SupportAnalysisSourceError();
        }

        const executionId = randomUUID();
        const analysisId = randomUUID();
        const sources = [
          ...input.complaintDocumentIds.map((documentId) => ({
            id: randomUUID(),
            documentId,
            role: "complaint" as const,
          })),
          {
            id: randomUUID(),
            documentId: input.faqDocumentId,
            role: "faq" as const,
          },
        ];
        await transaction.agentExecution.create({
          data: {
            id: executionId,
            workspaceId: context.workspaceId,
            createdById: context.userId,
            goal: input.goal,
            plan: { tasks: [] },
          },
        });
        await transaction.supportAnalysis.create({
          data: {
            id: analysisId,
            workspaceId: context.workspaceId,
            createdById: context.userId,
            agentExecutionId: executionId,
            goal: input.goal,
            sources: {
              create: sources.map((source) => ({
                id: source.id,
                role: source.role,
                workspace: { connect: { id: context.workspaceId } },
                document: {
                  connect: {
                    workspaceId_id: {
                      workspaceId: context.workspaceId,
                      id: source.documentId,
                    },
                  },
                },
              })),
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            eventKey: `support-analysis.start:${executionId}`,
            eventType: "agent.start",
            aggregateId: executionId,
            payload: {
              workspaceId: context.workspaceId,
              userId: context.userId,
              aggregateId: executionId,
            },
          },
        });
        const created = await transaction.supportAnalysis.findFirst({
          where: { id: analysisId, workspaceId: context.workspaceId },
          include: SUPPORT_ANALYSIS_INCLUDE,
        });
        if (!created)
          throw new Error("Created support analysis could not be reloaded.");
        return created;
      });
    },

    list(context: TenantContext) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.supportAnalysis.findMany({
          where: { workspaceId: context.workspaceId },
          include: SUPPORT_ANALYSIS_INCLUDE,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
      );
    },

    findById(context: TenantContext, analysisId: string) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.supportAnalysis.findFirst({
          where: { id: analysisId, workspaceId: context.workspaceId },
          include: SUPPORT_ANALYSIS_INCLUDE,
        }),
      );
    },

    markRunning(context: TenantContext, executionId: string) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.supportAnalysis.updateMany({
          where: {
            workspaceId: context.workspaceId,
            agentExecutionId: executionId,
            status: "queued",
          },
          data: { status: "running" },
        }),
      );
    },

    findComplaintTextReferences(context: TenantContext, executionId: string) {
      return findSourceTextReferences(client, context, executionId, "complaint");
    },

    findFaqTextReferences(context: TenantContext, executionId: string) {
      return findSourceTextReferences(client, context, executionId, "faq");
    },

    findAnalysisTextReferences(context: TenantContext, executionId: string) {
      return findSourceTextReferences(client, context, executionId);
    },

    retryFailed(context: TenantContext, analysisId: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        const analysis = await transaction.supportAnalysis.findFirst({
          where: { id: analysisId, workspaceId: context.workspaceId },
          include: SUPPORT_ANALYSIS_INCLUDE,
        });
        const planningFailedWithoutTasks =
          analysis?.status === "failed" &&
          analysis.agentExecution.status === "failed" &&
          analysis.agentExecution.tasks.length === 0;
        if (
          !analysis ||
          !["partial", "failed"].includes(analysis.status) ||
          (!planningFailedWithoutTasks &&
            !analysis.agentExecution.tasks.some((task) => task.status === "failed"))
        ) {
          return null;
        }

        const rerunTaskIds = new Set(
          analysis.agentExecution.tasks
            .filter((task) => task.status === "failed")
            .map((task) => task.id),
        );
        let changed = true;
        while (changed) {
          changed = false;
          for (const task of analysis.agentExecution.tasks) {
            if (
              !rerunTaskIds.has(task.id) &&
              task.dependencies.some((dependency) =>
                rerunTaskIds.has(dependency.dependsOnTaskId),
              )
            ) {
              rerunTaskIds.add(task.id);
              changed = true;
            }
          }
        }

        const resetIds = [...rerunTaskIds];
        const analysisUpdated = await transaction.supportAnalysis.updateMany({
          where: {
            id: analysisId,
            workspaceId: context.workspaceId,
            status: { in: ["partial", "failed"] },
          },
          data: { status: "queued", errorCode: null },
        });
        if (analysisUpdated.count !== 1) return null;

        const executionUpdated = await transaction.agentExecution.updateMany({
          where: {
            id: analysis.agentExecutionId,
            workspaceId: context.workspaceId,
            status: { in: ["partial", "failed"] },
          },
          data: { status: "queued", errorCode: null },
        });
        if (executionUpdated.count !== 1) {
          throw new Error("The failed analysis execution could not be queued.");
        }

        if (resetIds.length > 0) {
          await transaction.agentTask.updateMany({
            where: {
              id: { in: resetIds },
              executionId: analysis.agentExecutionId,
              workspaceId: context.workspaceId,
              status: { in: ["failed", "blocked", "skipped", "succeeded"] },
            },
            data: {
              status: "pending",
              errorCode: null,
              output: Prisma.DbNull,
              retryCount: 0,
            },
          });
        }
        await transaction.supportReport.deleteMany({
          where: { analysisId, workspaceId: context.workspaceId },
        });
        await transaction.outboxEvent.create({
          data: {
            eventKey: `support-analysis.retry:${analysis.agentExecutionId}:${randomUUID()}`,
            eventType: "agent.start",
            aggregateId: analysis.agentExecutionId,
            payload: {
              workspaceId: context.workspaceId,
              userId: context.userId,
              aggregateId: analysis.agentExecutionId,
            },
          },
        });

        return transaction.supportAnalysis.findFirst({
          where: { id: analysisId, workspaceId: context.workspaceId },
          include: SUPPORT_ANALYSIS_INCLUDE,
        });
      });
    },

    finalize(
      context: TenantContext,
      executionId: string,
      input: {
        readonly status: "succeeded" | "partial" | "failed";
        readonly errorCode: string | null;
        readonly report: SupportReport;
        readonly drafts: readonly {
          readonly complaintSourceId: string;
          readonly complaintItemId: string;
          readonly content: string;
          readonly evidenceSourceIds: readonly string[];
          readonly unsupportedClaims: readonly string[];
        }[];
      },
    ) {
      return withTenantTransaction(client, context, async (transaction) => {
        const analysis = await measureDatabaseQuery(() =>
          transaction.supportAnalysis.findFirst({
            where: {
              workspaceId: context.workspaceId,
              agentExecutionId: executionId,
            },
            select: { id: true, status: true },
          }),
        );
        if (!analysis || ["succeeded", "partial", "failed"].includes(analysis.status)) {
          return;
        }
        const evidenceByDraft = input.drafts.map((draft) => ({
          ...draft,
          evidence: draft.evidenceSourceIds.flatMap((sourceId) => {
            const evidence = input.report.findings.filter(
              (item) =>
                item.sourceRole === "faq" &&
                item.complaintItemId === draft.complaintItemId &&
                item.sourceId === sourceId,
            );
            if (evidence.length === 0) {
              throw new Error(
                "Complaint-matched reply evidence was not found in the report.",
              );
            }
            return evidence.map((item) => ({ sourceId, excerpt: item.excerpt }));
          }),
        }));
        const reportData = {
          summary: input.report.summary,
          findings: input.report.findings as Prisma.InputJsonValue,
          incompleteTasks: input.report.incompleteTasks as Prisma.InputJsonValue,
          failedTasks: input.report.failedTasks as Prisma.InputJsonValue,
          missingKnowledge: input.report.missingKnowledge,
          warnings: input.report.warnings as Prisma.InputJsonValue,
        };
        await measureDatabaseQuery(() =>
          transaction.supportReport.upsert({
            where: {
              workspaceId_analysisId: {
                workspaceId: context.workspaceId,
                analysisId: analysis.id,
              },
            },
            create: {
              workspaceId: context.workspaceId,
              analysisId: analysis.id,
              ...reportData,
            },
            update: reportData,
          }),
        );
        if (evidenceByDraft.length > 0) {
          await measureDatabaseQuery(() =>
            transaction.replyDraft.createMany({
              data: evidenceByDraft.map((draft) => ({
                workspaceId: context.workspaceId,
                analysisId: analysis.id,
                complaintSourceId: draft.complaintSourceId,
                complaintItemId: draft.complaintItemId,
                content: draft.content,
                evidence: draft.evidence as Prisma.InputJsonValue,
                unsupportedClaims: draft.unsupportedClaims as Prisma.InputJsonValue,
              })),
              skipDuplicates: true,
            }),
          );
        }
        for (const draft of evidenceByDraft) {
          await measureDatabaseQuery(() =>
            transaction.replyDraft.updateMany({
              where: {
                workspaceId: context.workspaceId,
                analysisId: analysis.id,
                complaintSourceId: draft.complaintSourceId,
                complaintItemId: draft.complaintItemId,
                status: "draft",
                revision: 1,
                decisions: { none: {} },
              },
              data: {
                content: draft.content,
                evidence: draft.evidence as Prisma.InputJsonValue,
                unsupportedClaims: draft.unsupportedClaims as Prisma.InputJsonValue,
              },
            }),
          );
        }
        await measureDatabaseQuery(() =>
          transaction.supportAnalysis.update({
            where: {
              workspaceId_id: {
                workspaceId: context.workspaceId,
                id: analysis.id,
              },
            },
            data: { status: input.status, errorCode: input.errorCode },
          }),
        );
      });
    },

    updateDraft(
      context: TenantContext,
      draftId: string,
      input: { readonly content: string; readonly expectedRevision: number },
    ) {
      return withTenantTransaction(client, context, async (transaction) => {
        const changed = await transaction.replyDraft.updateMany({
          where: {
            id: draftId,
            workspaceId: context.workspaceId,
            revision: input.expectedRevision,
          },
          data: {
            content: input.content,
            revision: { increment: 1 },
            status: "draft",
          },
        });
        if (changed.count !== 1) return null;
        return transaction.replyDraft.findFirst({
          where: { id: draftId, workspaceId: context.workspaceId },
          include: {
            decisions: { orderBy: { decidedAt: "asc" } },
            complaintSource: { select: { documentId: true } },
          },
        });
      });
    },

    decideDraft(
      context: TenantContext,
      draftId: string,
      input: {
        readonly decision: "approved" | "rejected";
        readonly expectedRevision: number;
      },
    ) {
      return withTenantTransaction(client, context, async (transaction) => {
        const changed = await transaction.replyDraft.updateMany({
          where: {
            id: draftId,
            workspaceId: context.workspaceId,
            revision: input.expectedRevision,
            status: "draft",
          },
          data: { status: input.decision },
        });
        if (changed.count !== 1) return null;
        await transaction.replyDecision.create({
          data: {
            workspaceId: context.workspaceId,
            replyDraftId: draftId,
            revision: input.expectedRevision,
            decision: input.decision,
            decidedById: context.userId,
          },
        });
        return transaction.replyDraft.findFirst({
          where: { id: draftId, workspaceId: context.workspaceId },
          include: {
            decisions: { orderBy: { decidedAt: "asc" } },
            complaintSource: { select: { documentId: true } },
          },
        });
      });
    },
  };
}

export type SupportAnalysisRepository = ReturnType<
  typeof createSupportAnalysisRepository
>;

function findSourceTextReferences(
  client: PrismaClient,
  context: TenantContext,
  executionId: string,
  role?: "complaint" | "faq",
) {
  const transactionStartedAt = performance.now();
  const operation = withTenantTransaction(client, context, async (transaction) => {
    const analysis = await measureDatabaseQuery(
      () =>
        transaction.supportAnalysis.findFirst({
          where: {
            workspaceId: context.workspaceId,
            agentExecutionId: executionId,
          },
          select: {
            sources: {
              where: {
                ...(role ? { role } : { role: { in: ["complaint", "faq"] } }),
                document: {
                  status: "ready",
                  textPublicId: { not: null },
                },
              },
              select: {
                id: true,
                role: true,
                document: {
                  select: {
                    originalName: true,
                    textPublicId: true,
                    textCharacterCount: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
          },
        }),
      "sourceLookupQueryMs",
    );
    return (
      analysis?.sources.flatMap((source) =>
        source.document.textPublicId
          ? [
              {
                sourceId: source.id,
                publicId: source.document.textPublicId,
                originalName: source.document.originalName,
                textCharacterCount: source.document.textCharacterCount ?? 0,
                role: source.role,
              },
            ]
          : [],
      ) ?? []
    );
  });
  return operation.finally(() => {
    recordRequestTiming(
      "tenantTransactionMs",
      performance.now() - transactionStartedAt,
    );
  });
}
