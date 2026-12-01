import {
  ReportingOutputSchema,
  ResearchOutputSchema,
  ResponseOutputSchema,
  SupportReportSchema,
} from "@flowpilot/shared";
import { withRequestQueryMetrics, type RequestQueryMetrics } from "@flowpilot/db";
import { workerLogger } from "../logger.js";
import { AnalysisSourcesOutputSchema } from "../agents/tools/registry.js";
import type {
  AgentRepository,
  SupportAnalysisRepository,
} from "@flowpilot/db/repositories";
import { z } from "zod";
import type { TenantContext } from "@flowpilot/db/tenant-transaction";
import type { ReturnTypeOfWorkerStorage } from "../adapters/object-storage.js";
import type { AgentExecutionJob } from "../queue/contracts.js";

const MAX_COMPLAINT_EXCERPT_CHARACTERS = 4_000;
const MAX_FAQ_EXCERPT_CHARACTERS = 1_000;

function limitedExcerpt(
  text: string,
  limit: number,
): {
  readonly excerpt: string;
  readonly truncated: boolean;
} {
  const characters = Array.from(text.trim());
  if (characters.length === 0) {
    throw new Error("A validated source document contains no text.");
  }
  return {
    excerpt: characters.slice(0, limit).join(""),
    truncated: characters.length > limit,
  };
}

function taskOutput<T>(
  execution: NonNullable<Awaited<ReturnType<AgentRepository["findById"]>>>,
  agentId: string,
  schema: z.ZodType<T>,
): T | null {
  for (const task of execution.tasks) {
    if (task.agentId !== agentId || task.status !== "succeeded") continue;
    const parsed = schema.safeParse(task.output);
    if (parsed.success) return parsed.data;
  }
  return null;
}

export function createSupportAgentTools(
  analyses: Pick<SupportAnalysisRepository, "findAnalysisTextReferences">,
  storage: Pick<ReturnTypeOfWorkerStorage, "readObject">,
) {
  return {
    async readAnalysisSources(
      context: TenantContext & { readonly executionId: string },
      signal: AbortSignal,
    ) {
      const metrics: RequestQueryMetrics = {
        dbQueryCount: 0,
        dbQueryDurationMs: 0,
        dbQueryMaxMs: 0,
        authDurationMs: 0,
        tenantAuthDurationMs: 0,
      };
      return withRequestQueryMetrics(metrics, async () => {
        const totalStartedAt = performance.now();
        let storageDownloadWallMs = 0;
        let storageDownloadTotalMs = 0;
        let parsingMs = 0;
        try {
          const sources = await analyses.findAnalysisTextReferences(
            context,
            context.executionId,
          );
          const storageStartedAt = performance.now();
          const downloaded = await Promise.all(
            sources.map(async (source) => {
              const startedAt = performance.now();
              try {
                return {
                  source,
                  bytes: await storage.readObject(source.publicId, signal),
                };
              } finally {
                storageDownloadTotalMs += performance.now() - startedAt;
              }
            }),
          );
          storageDownloadWallMs = performance.now() - storageStartedAt;

          const parseStartedAt = performance.now();
          const knowledgeResults = downloaded
            .filter(({ source }) => source.role === "faq")
            .slice(0, 1)
            .map(({ source, bytes }) => ({
              sourceId: source.sourceId,
              ...limitedExcerpt(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
                MAX_FAQ_EXCERPT_CHARACTERS,
              ),
            }));
          const complaintResults = downloaded
            .filter(({ source }) => source.role === "complaint")
            .map(({ source, bytes }) => ({
              sourceId: source.sourceId,
              ...limitedExcerpt(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
                MAX_COMPLAINT_EXCERPT_CHARACTERS,
              ),
            }));
          const result = AnalysisSourcesOutputSchema.parse({
            knowledge: {
              available: knowledgeResults.length > 0,
              reason:
                knowledgeResults.length > 0
                  ? null
                  : "The analysis has no ready FAQ source.",
              results: knowledgeResults,
            },
            complaints: {
              available: complaintResults.length > 0,
              reason:
                complaintResults.length > 0
                  ? null
                  : "The analysis has no ready complaint source.",
              results: complaintResults,
            },
          });
          parsingMs = performance.now() - parseStartedAt;
          return result;
        } finally {
          workerLogger.info(
            {
              dbQueryCount: metrics.dbQueryCount,
              dbQueryDurationMs: Math.round(metrics.dbQueryDurationMs),
              connectionAcquireAndBeginMs: Math.round(
                metrics.connectionAcquireAndBeginMs ?? 0,
              ),
              tenantContextQueryMs: Math.round(metrics.tenantContextQueryMs ?? 0),
              workspaceMembershipQueryMs: Math.round(
                metrics.workspaceMembershipQueryMs ?? 0,
              ),
              sourceLookupQueryMs: Math.round(metrics.sourceLookupQueryMs ?? 0),
              tenantTransactionMs: Math.round(metrics.tenantTransactionMs ?? 0),
              transactionOverheadEstimateMs: Math.round(
                Math.max(
                  0,
                  (metrics.tenantTransactionMs ?? 0) - metrics.dbQueryDurationMs,
                ),
              ),
              storageDownloadWallMs: Math.round(storageDownloadWallMs),
              storageDownloadTotalMs: Math.round(storageDownloadTotalMs),
              parsingMs: Math.round(parsingMs),
              totalMs: Math.round(performance.now() - totalStartedAt),
            },
            "Support analysis source-read timings",
          );
        }
      });
    },
  };
}

export function createSupportAnalysisProcessor(dependencies: {
  readonly processAgentExecution: (job: AgentExecutionJob) => Promise<void>;
  readonly agents: Pick<AgentRepository, "findById">;
  readonly analyses: Pick<SupportAnalysisRepository, "finalize" | "markRunning">;
}) {
  return async (job: AgentExecutionJob): Promise<void> => {
    const context: TenantContext = {
      userId: job.userId,
      workspaceId: job.workspaceId,
    };
    await dependencies.analyses.markRunning(context, job.executionId);
    await dependencies.processAgentExecution(job);
    const execution = await dependencies.agents.findById(context, job.executionId);
    if (!execution || !["succeeded", "partial", "failed"].includes(execution.status)) {
      return;
    }

    const research = taskOutput(execution, "research", ResearchOutputSchema);
    const response = taskOutput(execution, "response", ResponseOutputSchema);
    const reporting = taskOutput(execution, "reporting", ReportingOutputSchema);
    const responseNeedsHumanIds = new Set(response?.needsHumanItemIds ?? []);
    const warnings = research
      ? [...research.warnings]
      : ["Research results are unavailable."];
    const findings = [
      ...(research?.findings.flatMap((finding) =>
        finding.sourceId && finding.excerpt
          ? [
              {
                claim: finding.claim,
                sourceId: finding.sourceId,
                excerpt: finding.excerpt,
                sourceRole: "faq" as const,
                ...(finding.complaintItemId
                  ? { complaintItemId: finding.complaintItemId }
                  : {}),
              },
            ]
          : [],
      ) ?? []),
      ...(research?.complaintFindings.map((finding) => ({
        claim: finding.claim,
        sourceId: finding.sourceId,
        excerpt: finding.excerpt,
        sourceRole: "complaint" as const,
        ...(finding.complaintItemId
          ? { complaintItemId: finding.complaintItemId }
          : {}),
        ...(finding.needsHuman ||
        (finding.complaintItemId && responseNeedsHumanIds.has(finding.complaintItemId))
          ? { needsHuman: true }
          : {}),
      })) ?? []),
    ];
    const needsHumanCount =
      research?.complaintFindings.filter((finding) => finding.needsHuman).length ?? 0;
    if (needsHumanCount > 0) {
      warnings.push(
        `${needsHumanCount} complaint item${needsHumanCount === 1 ? "" : "s"} need human review because the FAQ does not answer them.`,
      );
    }
    if (responseNeedsHumanIds.size > 0) {
      warnings.push(
        `${responseNeedsHumanIds.size} complaint item${responseNeedsHumanIds.size === 1 ? "" : "s"} need human review because a safe reply draft could not be produced.`,
      );
    }
    if (
      research?.findings.some(
        (finding) => finding.sourceId === null || finding.excerpt === null,
      )
    ) {
      warnings.push(
        "A research claim without FAQ evidence was excluded from the report.",
      );
    }
    const incompleteTasks = execution.tasks
      .filter(
        (task) =>
          task.status === "failed" ||
          task.status === "blocked" ||
          task.status === "skipped",
      )
      .map((task) => ({
        id: task.id,
        agentId: task.agentId,
        status: task.status,
        errorCode: task.errorCode,
      }));
    const failedTasks = incompleteTasks.filter((task) => task.status === "failed");
    const report = SupportReportSchema.parse({
      summary:
        reporting?.summary ??
        "The analysis did not complete all agent tasks. Review the task statuses before using its results.",
      findings,
      incompleteTasks,
      failedTasks,
      missingKnowledge: research?.missingKnowledge ?? false,
      warnings: warnings.slice(0, 20),
    });
    await dependencies.analyses.finalize(context, job.executionId, {
      status:
        execution.status === "succeeded"
          ? "succeeded"
          : execution.status === "partial"
            ? "partial"
            : "failed",
      errorCode: execution.errorCode,
      report,
      drafts: response?.drafts ?? [],
    });
  };
}
