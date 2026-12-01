import { describe, expect, it, vi } from "vitest";
import type {
  AgentRepository,
  SupportAnalysisRepository,
} from "@flowpilot/db/repositories";
import { AGENT_REGISTRY } from "../src/agents/registry.js";
import type { AgentExecutionJob } from "../src/queue/contracts.js";
import {
  createSupportAgentTools,
  createSupportAnalysisProcessor,
} from "../src/processors/support-analysis.processor.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const executionId = "00000000-0000-4000-8000-000000000021";
const faqSourceId = "00000000-0000-4000-8000-000000000031";
const complaintSourceId = "00000000-0000-4000-8000-000000000032";
const researchTaskId = "00000000-0000-4000-8000-000000000041";
const responseTaskId = "00000000-0000-4000-8000-000000000042";
const reportingTaskId = "00000000-0000-4000-8000-000000000043";

type StoredExecution = NonNullable<Awaited<ReturnType<AgentRepository["findById"]>>>;
type StoredTask = StoredExecution["tasks"][number];

const job: AgentExecutionJob = { executionId, workspaceId, userId };

function createTask(
  id: string,
  agentId: StoredTask["agentId"],
  status: StoredTask["status"],
  output: StoredTask["output"],
): StoredTask {
  return {
    id,
    workspaceId,
    executionId,
    agentId,
    input: { goal: "Resolve a support complaint." },
    status,
    output,
    errorCode: status === "failed" ? "PROVIDER_UNAVAILABLE" : null,
    checkpoint: null,
    failureReason: status === "failed" ? "The AI provider timed out." : null,
    failureDetails: null,
    retryCount: 0,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    dependencies: [],
  };
}

function createExecution(
  status: StoredExecution["status"],
  tasks: StoredTask[],
): StoredExecution {
  return {
    id: executionId,
    workspaceId,
    createdById: userId,
    goal: "Resolve a support complaint.",
    plan: { tasks: [] },
    status,
    errorCode: null,
    aiCallCount: 3,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:01:00.000Z"),
    tasks,
  };
}

describe("support analysis processing", () => {
  it("persists only source-backed findings and draft evidence with completed task status", async () => {
    const execution = createExecution("succeeded", [
      createTask(researchTaskId, "research", "succeeded", {
        findings: [
          {
            claim: "Refunds are available within 30 days.",
            sourceId: faqSourceId,
            excerpt: "Refunds are available within 30 days.",
          },
        ],
        complaintFindings: [
          {
            claim: "The customer reports a duplicate charge.",
            sourceId: complaintSourceId,
            excerpt: "I was charged twice.",
            complaintItemId: "complaint-1-1",
            needsHuman: false,
            evidenceSourceIds: [faqSourceId],
          },
          {
            claim: "The FAQ does not cover the warranty question.",
            sourceId: complaintSourceId,
            excerpt: "Does this include a lifetime warranty?",
            complaintItemId: "complaint-1-2",
            needsHuman: true,
            evidenceSourceIds: [],
          },
        ],
        missingKnowledge: false,
        warnings: [],
      }),
      createTask(responseTaskId, "response", "succeeded", {
        drafts: [
          {
            complaintSourceId,
            complaintItemId: "complaint-1-1",
            content: "We can review the duplicate charge.",
            evidenceSourceIds: [faqSourceId],
            unsupportedClaims: [],
          },
        ],
      }),
      createTask(reportingTaskId, "reporting", "succeeded", {
        summary: "The complaint was reviewed.",
        incompleteTaskIds: [],
        failedTaskIds: [],
        missingKnowledge: false,
      }),
    ]);
    const finalize = vi.fn<SupportAnalysisRepository["finalize"]>();
    const processor = createSupportAnalysisProcessor({
      processAgentExecution: vi.fn(async () => {}),
      agents: { findById: vi.fn(async () => execution) },
      analyses: {
        markRunning: vi.fn(async () => ({ count: 1 })),
        finalize,
      },
    });

    await processor(job);

    expect(finalize).toHaveBeenCalledWith(
      { userId, workspaceId },
      executionId,
      expect.objectContaining({
        status: "succeeded",
        report: expect.objectContaining({
          summary: "The complaint was reviewed.",
          findings: [
            {
              claim: "Refunds are available within 30 days.",
              sourceId: faqSourceId,
              excerpt: "Refunds are available within 30 days.",
              sourceRole: "faq",
            },
            {
              claim: "The customer reports a duplicate charge.",
              sourceId: complaintSourceId,
              excerpt: "I was charged twice.",
              sourceRole: "complaint",
              complaintItemId: "complaint-1-1",
            },
            {
              claim: "The FAQ does not cover the warranty question.",
              sourceId: complaintSourceId,
              excerpt: "Does this include a lifetime warranty?",
              sourceRole: "complaint",
              complaintItemId: "complaint-1-2",
              needsHuman: true,
            },
          ],
          warnings: [
            "1 complaint item need human review because the FAQ does not answer them.",
          ],
        }),
        drafts: [
          expect.objectContaining({
            complaintSourceId,
            complaintItemId: "complaint-1-1",
            evidenceSourceIds: [faqSourceId],
          }),
        ],
      }),
    );
    expect(AGENT_REGISTRY.get("response")?.allowedToolIds).toEqual([]);
  });

  it("reports failed research without claiming FAQ evidence was unavailable", async () => {
    const execution = createExecution("partial", [
      createTask(researchTaskId, "research", "failed", null),
      createTask(responseTaskId, "response", "blocked", null),
      createTask(reportingTaskId, "reporting", "succeeded", {
        summary: "Research did not complete.",
        incompleteTaskIds: [researchTaskId, responseTaskId],
        failedTaskIds: [researchTaskId],
        missingKnowledge: false,
      }),
    ]);
    const finalize = vi.fn<SupportAnalysisRepository["finalize"]>();
    const processor = createSupportAnalysisProcessor({
      processAgentExecution: vi.fn(async () => {}),
      agents: { findById: vi.fn(async () => execution) },
      analyses: {
        markRunning: vi.fn(async () => ({ count: 1 })),
        finalize,
      },
    });

    await processor(job);

    expect(finalize).toHaveBeenCalledWith(
      { userId, workspaceId },
      executionId,
      expect.objectContaining({
        status: "partial",
        drafts: [],
        report: expect.objectContaining({
          missingKnowledge: false,
          findings: [],
          incompleteTasks: expect.arrayContaining([
            expect.objectContaining({ id: researchTaskId, status: "failed" }),
            expect.objectContaining({ id: responseTaskId, status: "blocked" }),
          ]),
          failedTasks: [expect.objectContaining({ id: researchTaskId })],
        }),
      }),
    );
  });

  it("reads only the FAQ and complaint sources linked to the requested execution", async () => {
    const faq = {
      sourceId: faqSourceId,
      publicId: "private/faq-text",
      originalName: "faq.txt",
      textCharacterCount: 32,
      role: "faq" as const,
    };
    const complaint = {
      sourceId: complaintSourceId,
      publicId: "private/complaint-text",
      originalName: "complaint.txt",
      textCharacterCount: 21,
      role: "complaint" as const,
    };
    const analyses = {
      findAnalysisTextReferences: vi.fn(async () => [faq, complaint]),
    };
    const storage = {
      readObject: vi.fn(async (publicId: string) =>
        new TextEncoder().encode(
          publicId === faq.publicId
            ? "Refunds are available within 30 days."
            : "I was charged twice.",
        ),
      ),
    };
    const tools = createSupportAgentTools(analyses, storage);
    const context = {
      userId,
      workspaceId,
      executionId,
      taskId: researchTaskId,
      taskSummaries: [],
    };

    const sources = await tools.readAnalysisSources(
      context,
      new AbortController().signal,
    );

    expect(analyses.findAnalysisTextReferences).toHaveBeenCalledWith(
      context,
      executionId,
    );
    expect(sources.knowledge.results[0]?.sourceId).toBe(faqSourceId);
    expect(sources.complaints.results[0]?.sourceId).toBe(complaintSourceId);
    expect(storage.readObject).toHaveBeenCalledTimes(2);
  });
});
