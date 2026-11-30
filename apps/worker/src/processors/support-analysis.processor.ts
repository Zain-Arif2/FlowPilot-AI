import {
  ReportingOutputSchema,
  ResearchOutputSchema,
  ResponseOutputSchema,
  SupportReportSchema,
} from "@flowpilot/shared";
import {
  ComplaintReadOutputSchema,
  KnowledgeSearchOutputSchema,
} from "../agents/tools/registry.js";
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
  analyses: Pick<
    SupportAnalysisRepository,
    "findFaqTextReferences" | "findComplaintTextReferences"
  >,
  storage: Pick<ReturnTypeOfWorkerStorage, "readObject">,
) {
  return {
    async searchApprovedKnowledge(
      context: TenantContext & { readonly executionId: string },
    ) {
      const sources = await analyses.findFaqTextReferences(
        context,
        context.executionId,
      );
      if (sources.length === 0) {
        return KnowledgeSearchOutputSchema.parse({
          available: false,
          reason: "The analysis has no ready FAQ source.",
          results: [],
        });
      }
      const source = sources[0];
      if (!source) {
        throw new Error("The FAQ source could not be loaded.");
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await storage.readObject(source.publicId),
      );
      const excerpt = limitedExcerpt(text, MAX_FAQ_EXCERPT_CHARACTERS);
      return KnowledgeSearchOutputSchema.parse({
        available: true,
        reason: null,
        results: [
          {
            sourceId: source.sourceId,
            excerpt: excerpt.excerpt,
            truncated: excerpt.truncated,
          },
        ],
      });
    },

    async readComplaintSources(
      context: TenantContext & { readonly executionId: string },
    ) {
      const sources = await analyses.findComplaintTextReferences(
        context,
        context.executionId,
      );
      if (sources.length === 0) {
        return ComplaintReadOutputSchema.parse({
          available: false,
          reason: "The analysis has no ready complaint source.",
          results: [],
        });
      }
      const results = await Promise.all(
        sources.map(async (source) => {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(
            await storage.readObject(source.publicId),
          );
          return {
            sourceId: source.sourceId,
            ...limitedExcerpt(text, MAX_COMPLAINT_EXCERPT_CHARACTERS),
          };
        }),
      );
      return ComplaintReadOutputSchema.parse({
        available: true,
        reason: null,
        results,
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
    const warnings = research?.warnings ?? ["Research results are unavailable."];
    const findings = [
      ...(research?.findings.flatMap((finding) =>
        finding.sourceId && finding.excerpt
          ? [
              {
                claim: finding.claim,
                sourceId: finding.sourceId,
                excerpt: finding.excerpt,
                sourceRole: "faq" as const,
              },
            ]
          : [],
      ) ?? []),
      ...(research?.complaintFindings.map((finding) => ({
        claim: finding.claim,
        sourceId: finding.sourceId,
        excerpt: finding.excerpt,
        sourceRole: "complaint" as const,
      })) ?? []),
    ];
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
      missingKnowledge: research?.missingKnowledge ?? true,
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
