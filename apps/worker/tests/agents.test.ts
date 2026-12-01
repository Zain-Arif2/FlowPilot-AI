import { describe, expect, it, vi } from "vitest";
import type { AgentRepository } from "@flowpilot/db/repositories";
import type { Prisma } from "@flowpilot/db";
import type { StructuredRequest } from "@flowpilot/shared/ai/openrouter";
import { OpenRouterError } from "@flowpilot/shared/ai/openrouter";
import type { AgentModel } from "../src/agents/model.js";
import { AGENT_REGISTRY } from "../src/agents/registry.js";
import {
  AgentToolError,
  createAgentToolRegistry,
} from "../src/agents/tools/registry.js";
import { createAgentOrchestrator } from "../src/agents/orchestrator.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const executionId = "00000000-0000-4000-8000-000000000021";
const sourceId = "00000000-0000-4000-8000-000000000031";

type StoredExecution = NonNullable<Awaited<ReturnType<AgentRepository["findById"]>>>;
type StoredTask = StoredExecution["tasks"][number];
type AgentRepositoryContract = Pick<
  AgentRepository,
  | "findById"
  | "claimExecution"
  | "savePlanAndTasks"
  | "markTaskRunning"
  | "updateTaskInput"
  | "markTaskSucceeded"
  | "markTaskRetry"
  | "markTaskFailed"
  | "markTaskBlocked"
  | "recordAiCall"
  | "finishExecution"
>;

function toStoredJson(value: Prisma.InputJsonValue): Prisma.JsonValue {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(toStoredJson);
  const result: Prisma.JsonObject = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    result[key] = toStoredJson(nestedValue);
  }
  return result;
}

interface HarnessOptions {
  readonly responseFailures?: number;
  readonly researchFailures?: number;
  readonly researchToolFailures?: number;
  readonly planFailures?: number;
  readonly plan?: unknown;
  readonly knowledgeAvailable?: boolean;
  readonly unsupportedResearch?: boolean;
}

function createHarness(options: HarnessOptions = {}) {
  let responseFailures = options.responseFailures ?? 0;
  let researchFailures = options.researchFailures ?? 0;
  let researchToolFailures = options.researchToolFailures ?? 0;
  let planFailures = options.planFailures ?? 0;
  let taskSequence = 0;
  const execution: StoredExecution = {
    id: executionId,
    workspaceId,
    createdById: userId,
    goal: "Draft a response using approved support policy.",
    plan: { tasks: [] },
    status: "queued",
    errorCode: null,
    aiCallCount: 0,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    tasks: [],
  };
  const modelCalls: string[] = [];
  const planInstructions: string[] = [];
  let sourceReadCount = 0;

  const repository: AgentRepositoryContract = {
    async findById(_context, requestedExecutionId) {
      return requestedExecutionId === executionId ? execution : null;
    },
    async claimExecution(_context, requestedExecutionId) {
      if (requestedExecutionId !== executionId) return false;
      if (execution.status === "queued") execution.status = "running";
      return execution.status === "running";
    },
    async savePlanAndTasks(_context, requestedExecutionId, plan) {
      if (requestedExecutionId !== executionId) return null;
      if (execution.tasks.length > 0) return execution;
      const taskIds = new Map(
        plan.tasks.map((task) => {
          taskSequence += 1;
          return [
            task.key,
            `00000000-0000-4000-8000-${String(taskSequence).padStart(12, "0")}`,
          ];
        }),
      );
      execution.tasks = plan.tasks.map((plannedTask) => {
        const id = taskIds.get(plannedTask.key);
        if (!id) throw new Error("Missing test task identifier.");
        const task: StoredTask = {
          id,
          workspaceId,
          executionId,
          agentId: plannedTask.agentId,
          input: { goal: execution.goal },
          status: "pending",
          output: null,
          errorCode: null,
          retryCount: 0,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          dependencies: plannedTask.dependsOn.map((dependencyKey) => {
            const dependsOnTaskId = taskIds.get(dependencyKey);
            if (!dependsOnTaskId) throw new Error("Missing test dependency.");
            return { dependsOnTaskId };
          }),
        };
        return task;
      });
      execution.plan = plan;
      return execution;
    },
    async markTaskRunning(_context, requestedExecutionId, taskId) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (
        requestedExecutionId !== executionId ||
        !task ||
        !["pending", "ready", "running"].includes(task.status)
      ) {
        return false;
      }
      task.status = "running";
      task.errorCode = null;
      return true;
    },
    async updateTaskInput(_context, requestedExecutionId, taskId, input) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (requestedExecutionId !== executionId || !task) return { count: 0 };
      task.input = toStoredJson(input);
      return { count: 1 };
    },
    async markTaskSucceeded(_context, requestedExecutionId, taskId, output) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (requestedExecutionId !== executionId || !task || task.status !== "running") {
        return { count: 0 };
      }
      task.status = "succeeded";
      task.output = toStoredJson(output);
      task.errorCode = null;
      return { count: 1 };
    },
    async markTaskRetry(_context, requestedExecutionId, taskId) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (
        requestedExecutionId !== executionId ||
        !task ||
        task.status !== "running" ||
        task.retryCount >= 1
      ) {
        return { count: 0 };
      }
      task.status = "pending";
      task.retryCount += 1;
      return { count: 1 };
    },
    async markTaskFailed(_context, requestedExecutionId, taskId, errorCode) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (requestedExecutionId !== executionId || !task) return { count: 0 };
      task.status = "failed";
      task.errorCode = errorCode;
      return { count: 1 };
    },
    async markTaskBlocked(_context, requestedExecutionId, taskId) {
      const task = execution.tasks.find((candidate) => candidate.id === taskId);
      if (requestedExecutionId !== executionId || !task) return { count: 0 };
      task.status = "blocked";
      task.errorCode = "DEPENDENCY_FAILED";
      return { count: 1 };
    },
    async recordAiCall(_context, requestedExecutionId, limit) {
      if (requestedExecutionId !== executionId || execution.aiCallCount >= limit) {
        return false;
      }
      execution.aiCallCount += 1;
      return true;
    },
    async finishExecution(_context, requestedExecutionId, status, errorCode) {
      if (requestedExecutionId !== executionId) return { count: 0 };
      execution.status = status;
      execution.errorCode = errorCode;
      return { count: 1 };
    },
  };

  const model: AgentModel = {
    async requestStructuredOutput<T>(request: StructuredRequest<T>): Promise<T> {
      modelCalls.push(request.schemaName);
      if (request.schemaName === "flowpilot_agent_plan_v1") {
        planInstructions.push(request.systemPrompt);
      }
      await request.beforeRequest?.();
      if (request.schemaName === "flowpilot_agent_plan_v1" && planFailures > 0) {
        planFailures -= 1;
        throw new OpenRouterError(
          "INVALID_STRUCTURED_OUTPUT",
          200,
          "STRUCTURED_OUTPUT_REJECTED",
        );
      }
      if (
        request.schemaName === "flowpilot_agent_response_v1" &&
        responseFailures > 0
      ) {
        responseFailures -= 1;
        throw new OpenRouterError("PROVIDER_UNAVAILABLE", 503, "PROVIDER_ERROR");
      }
      if (
        request.schemaName === "flowpilot_agent_research_v1" &&
        researchFailures > 0
      ) {
        researchFailures -= 1;
        throw new OpenRouterError("PROVIDER_UNAVAILABLE", 503, "PROVIDER_ERROR");
      }
      const output: unknown =
        request.schemaName === "flowpilot_agent_plan_v1"
          ? (options.plan ?? {
              tasks: [
                { key: "research", agentId: "research", dependsOn: [] },
                {
                  key: "response",
                  agentId: "response",
                  dependsOn: ["research"],
                },
              ],
            })
          : request.schemaName === "flowpilot_agent_research_v1"
            ? {
                findings:
                  options.knowledgeAvailable === false
                    ? []
                    : [
                        {
                          claim: "Use the published support policy.",
                          sourceId: options.unsupportedResearch
                            ? "00000000-0000-4000-8000-000000000099"
                            : sourceId,
                          excerpt: options.unsupportedResearch
                            ? "Not present in approved knowledge."
                            : "Approved support policy.",
                        },
                      ],
                complaintFindings: [
                  {
                    claim: "The customer reports a delayed payment.",
                    sourceId: "00000000-0000-4000-8000-000000000033",
                    excerpt: "My payment is delayed.",
                  },
                ],
                missingKnowledge: options.knowledgeAvailable === false,
                warnings: [],
              }
            : {
                drafts: [
                  {
                    complaintSourceId: "00000000-0000-4000-8000-000000000033",
                    content: "Thank you for contacting support.",
                    evidenceSourceIds: [sourceId],
                    unsupportedClaims: [],
                  },
                ],
              };
      return request.validator.parse(output);
    },
  };
  const tools = createAgentToolRegistry(async () => {
    sourceReadCount += 1;
    if (researchToolFailures > 0) {
      researchToolFailures -= 1;
      throw new AgentToolError("TOOL_UNAVAILABLE");
    }
    return {
      knowledge: {
        available: options.knowledgeAvailable ?? true,
        reason:
          options.knowledgeAvailable === false
            ? "No approved knowledge source is configured."
            : null,
        results:
          options.knowledgeAvailable === false
            ? []
            : [{ sourceId, excerpt: "Approved support policy.", truncated: false }],
      },
      complaints: {
        available: true,
        reason: null,
        results: [
          {
            sourceId: "00000000-0000-4000-8000-000000000033",
            excerpt: "My payment is delayed.",
            truncated: false,
          },
        ],
      },
    };
  });
  const quota = { reserve: vi.fn(async () => {}) };
  const orchestrator = createAgentOrchestrator({
    repository,
    model,
    agents: AGENT_REGISTRY,
    tools,
    quota,
  });

  return {
    execution,
    modelCalls,
    orchestrator,
    planInstructions,
    quota,
    repository,
    get sourceReadCount() {
      return sourceReadCount;
    },
  };
}

const job = { executionId, workspaceId, userId };

describe("durable agent orchestration", () => {
  it("plans, persists ordered handoffs, validates outputs, and skips completed delivery", async () => {
    const harness = createHarness();

    await harness.orchestrator.process(job);

    expect(harness.execution.status).toBe("succeeded");
    expect(harness.execution.tasks.map((task) => task.agentId)).toEqual([
      "research",
      "response",
      "reporting",
    ]);
    expect(harness.execution.tasks[2]?.dependencies).toEqual([
      { dependsOnTaskId: harness.execution.tasks[0]?.id },
      { dependsOnTaskId: harness.execution.tasks[1]?.id },
    ]);
    expect(harness.execution.tasks.every((task) => task.status === "succeeded")).toBe(
      true,
    );
    expect(harness.execution.tasks[1]?.output).toMatchObject({
      drafts: [
        {
          complaintSourceId: "00000000-0000-4000-8000-000000000033",
          evidenceSourceIds: [sourceId],
        },
      ],
    });
    expect(harness.modelCalls).toEqual([
      "flowpilot_agent_plan_v1",
      "flowpilot_agent_research_v1",
      "flowpilot_agent_response_v1",
    ]);
    expect(harness.planInstructions[0]).toContain(
      "Include one Research task and one Response task.",
    );
    expect(harness.quota.reserve).toHaveBeenCalledTimes(3);

    await harness.orchestrator.process(job);
    expect(harness.modelCalls).toHaveLength(3);

    harness.execution.status = "running";
    const reportingTask = harness.execution.tasks.find(
      (task) => task.agentId === "reporting",
    );
    if (!reportingTask) throw new Error("Reporting task test fixture is missing.");
    reportingTask.status = "running";
    await harness.orchestrator.process(job);
    expect(harness.execution.status).toBe("succeeded");
    expect(harness.modelCalls).toHaveLength(3);
  });

  it("normalizes model dependencies so reporting stays within the plan depth limit", async () => {
    const harness = createHarness({
      plan: {
        tasks: [
          { key: "research-one", agentId: "research", dependsOn: [] },
          {
            key: "research-two",
            agentId: "research",
            dependsOn: ["research-one"],
          },
          {
            key: "response",
            agentId: "response",
            dependsOn: ["research-two"],
          },
        ],
      },
    });

    await harness.orchestrator.process(job);

    expect(harness.execution.status).toBe("succeeded");
    expect(harness.execution.tasks.map((task) => task.agentId)).toEqual([
      "research",
      "response",
      "reporting",
    ]);
    expect(harness.execution.tasks[0]?.dependencies).toEqual([]);
    expect(harness.execution.tasks[1]?.dependencies).toEqual([
      { dependsOnTaskId: harness.execution.tasks[0]?.id },
    ]);
    expect(harness.execution.tasks[2]?.dependencies).toHaveLength(2);
  });

  it("retries a transient task failure once and reports failed dependencies safely", async () => {
    const retryHarness = createHarness({ responseFailures: 1 });
    await retryHarness.orchestrator.process(job);
    const responseTask = retryHarness.execution.tasks.find(
      (task) => task.agentId === "response",
    );
    expect(responseTask).toMatchObject({ status: "succeeded", retryCount: 1 });
    expect(
      retryHarness.modelCalls.filter((name) => name === "flowpilot_agent_response_v1"),
    ).toHaveLength(2);

    const failureHarness = createHarness({ responseFailures: 2 });
    await failureHarness.orchestrator.process(job);
    const failedTask = failureHarness.execution.tasks.find(
      (task) => task.agentId === "response",
    );
    const reportingTask = failureHarness.execution.tasks.find(
      (task) => task.agentId === "reporting",
    );
    expect(failedTask).toMatchObject({
      status: "failed",
      retryCount: 1,
      errorCode: "PROVIDER_UNAVAILABLE",
    });

    expect(failureHarness.execution.status).toBe("partial");
    expect(reportingTask?.output).toMatchObject({
      failedTaskIds: [failedTask?.id],
    });
  });

  it("retries one transient research-tool failure with the existing task plan", async () => {
    const harness = createHarness({ researchToolFailures: 1 });

    await harness.orchestrator.process(job);

    expect(harness.execution.status).toBe("succeeded");
    expect(
      harness.execution.tasks.find((task) => task.agentId === "research"),
    ).toMatchObject({ status: "succeeded", retryCount: 1 });
    expect(harness.sourceReadCount).toBe(2);
    expect(harness.modelCalls).toEqual([
      "flowpilot_agent_plan_v1",
      "flowpilot_agent_research_v1",
      "flowpilot_agent_response_v1",
    ]);
  });

  it("bounds malformed plan retries and stores only a sanitized failure code", async () => {
    const harness = createHarness({ planFailures: 2 });

    await harness.orchestrator.process(job);

    expect(harness.execution.status).toBe("failed");
    expect(harness.modelCalls).toEqual([
      "flowpilot_agent_plan_v1",
      "flowpilot_agent_plan_v1",
    ]);
    expect(harness.execution.aiCallCount).toBeLessThanOrEqual(5);
    expect(harness.execution.errorCode).toBe("INVALID_MODEL_OUTPUT");
    expect(harness.execution.errorCode).not.toContain("prompt");
  });

  it("reports missing approved knowledge and rejects unsupported source citations", async () => {
    const missing = createHarness({ knowledgeAvailable: false });
    await missing.orchestrator.process(job);
    expect(missing.execution.status).toBe("succeeded");
    expect(
      missing.execution.tasks.find((task) => task.agentId === "response")?.output,
    ).toEqual({ drafts: [] });
    expect(
      missing.execution.tasks.find((task) => task.agentId === "reporting")?.output,
    ).toMatchObject({ missingKnowledge: true });

    const unsupported = createHarness({ unsupportedResearch: true });
    await unsupported.orchestrator.process(job);
    const failedResearch = unsupported.execution.tasks.find(
      (task) => task.agentId === "research",
    );
    const report = unsupported.execution.tasks.find(
      (task) => task.agentId === "reporting",
    );
    expect(failedResearch).toMatchObject({
      status: "failed",
      errorCode: "UNSUPPORTED_SOURCE",
    });
    expect(report?.output).toMatchObject({
      missingKnowledge: false,
      summary: "1 task failed. 1 task incomplete.",
    });
  });

  it("does not claim knowledge was unavailable when Research did not complete", async () => {
    const harness = createHarness({ researchFailures: 2 });

    await harness.orchestrator.process(job);

    const reportingTask = harness.execution.tasks.find(
      (task) => task.agentId === "reporting",
    );
    expect(reportingTask?.output).toMatchObject({
      missingKnowledge: false,
      summary: "1 task failed. 1 task incomplete.",
    });
  });
});
