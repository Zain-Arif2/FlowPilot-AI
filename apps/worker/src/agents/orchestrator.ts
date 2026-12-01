import {
  AGENT_LIMITS,
  AgentPlanSchema,
  AgentPlanValidationError,
  ResearchOutputSchema,
  type AgentPlan,
} from "@flowpilot/shared";
import { OpenRouterError } from "@flowpilot/shared/ai/openrouter";
import type { AgentRepository } from "@flowpilot/db/repositories";
import type { Prisma } from "@flowpilot/db";
import type { TenantContext } from "@flowpilot/db/tenant-transaction";
import { z } from "zod";
import type { AgentModel } from "./model.js";
import {
  AgentRegistryError,
  requireEnabledAgent,
  type AgentRegistry,
  type RegisteredAgent,
} from "./registry.js";
import {
  AgentToolError,
  type AgentToolContext,
  type AgentToolRegistry,
  type AgentTaskStatusSummary,
} from "./tools/registry.js";
import { AgentOutputError } from "./errors.js";
import { planAgentGoal } from "./planner.js";
import { runResearchAgent } from "./research.agent.js";
import { runResponseAgent } from "./response.agent.js";
import { runReportingAgent } from "./reporting.agent.js";
import { workerLogger } from "../logger.js";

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

export interface AgentExecutionJob {
  readonly executionId: string;
  readonly workspaceId: string;
  readonly userId: string;
}

export interface AgentQuota {
  reserve(executionId: string): Promise<void>;
}

export interface AgentOrchestratorDependencies {
  readonly repository: AgentRepositoryContract;
  readonly model: AgentModel;
  readonly agents: AgentRegistry;
  readonly tools: AgentToolRegistry;
  readonly quota: AgentQuota;
}

type StoredTask = NonNullable<
  Awaited<ReturnType<AgentRepositoryContract["findById"]>>
>["tasks"][number];
type StoredExecution = NonNullable<
  Awaited<ReturnType<AgentRepositoryContract["findById"]>>
>;

const TERMINAL_TASK_STATUSES = new Set<string>([
  "succeeded",
  "failed",
  "blocked",
  "skipped",
]);

function isTerminalExecution(status: string): boolean {
  return (
    status === "succeeded" ||
    status === "partial" ||
    status === "failed" ||
    status === "cancelled"
  );
}

function errorCode(error: unknown): string {
  if (error instanceof OpenRouterError) {
    if (error.code === "PROVIDER_RATE_LIMITED") return "PROVIDER_RATE_LIMITED";
    if (error.code === "INVALID_STRUCTURED_OUTPUT") return "INVALID_MODEL_OUTPUT";
    return "PROVIDER_UNAVAILABLE";
  }
  if (error instanceof AgentOutputError) return error.code;
  if (error instanceof AgentToolError) return error.code;
  if (error instanceof AgentRegistryError) return error.code;
  if (error instanceof AgentPlanValidationError) return error.code;
  return "AGENT_FAILED";
}

function taskDependencies(task: StoredTask): readonly string[] {
  return task.dependencies.map((dependency) => dependency.dependsOnTaskId);
}

function dependencyTasks(task: StoredTask, tasks: readonly StoredTask[]): StoredTask[] {
  const dependencyIds = new Set(taskDependencies(task));
  return tasks.filter((candidate) => dependencyIds.has(candidate.id));
}

function reportingSummaries(
  tasks: readonly StoredTask[],
  exceptTaskId: string,
): AgentTaskStatusSummary[] {
  const summaries: AgentTaskStatusSummary[] = [];
  for (const task of tasks) {
    if (task.id === exceptTaskId) continue;
    if (
      task.status !== "succeeded" &&
      task.status !== "failed" &&
      task.status !== "blocked" &&
      task.status !== "skipped"
    ) {
      continue;
    }
    summaries.push({
      id: task.id,
      agentId: task.agentId,
      status: task.status,
      errorCode: task.errorCode,
    });
  }
  return summaries;
}

function researchFromDependencies(
  dependencies: readonly StoredTask[],
): z.infer<typeof ResearchOutputSchema> {
  const researchTask = dependencies.find(
    (task) => task.agentId === "research" && task.status === "succeeded",
  );
  const output = researchTask?.output;
  if (output === null || output === undefined) {
    return ResearchOutputSchema.parse({
      findings: [],
      complaintFindings: [],
      missingKnowledge: true,
      warnings: ["No successful Research handoff was available."],
    });
  }
  return ResearchOutputSchema.parse(output);
}

function buildTaskInput(
  task: StoredTask,
  execution: StoredExecution,
  tasks: readonly StoredTask[],
): unknown {
  switch (task.agentId) {
    case "research":
      return { goal: execution.goal };
    case "response":
      return {
        goal: execution.goal,
        research: researchFromDependencies(dependencyTasks(task, tasks)),
      };
    case "reporting": {
      const researches = tasks.filter((candidate) => candidate.agentId === "research");
      const missingKnowledge = researches.some((candidate) => {
        if (candidate.status !== "succeeded") return false;
        const output = ResearchOutputSchema.safeParse(candidate.output);
        return !output.success || output.data.missingKnowledge;
      });
      return {
        goal: execution.goal,
        taskSummaries: reportingSummaries(tasks, task.id),
        missingKnowledge,
      };
    }
  }
}

async function runAgent(
  agent: RegisteredAgent,
  input: unknown,
  execution: StoredExecution,
  task: StoredTask,
  tasks: readonly StoredTask[],
  dependencies: AgentOrchestratorDependencies,
  beforeRequest: () => Promise<void>,
): Promise<unknown> {
  const context: AgentToolContext = {
    userId: execution.createdById,
    workspaceId: execution.workspaceId,
    executionId: execution.id,
    taskId: task.id,
    taskSummaries: reportingSummaries(tasks, task.id),
  };
  switch (agent.id) {
    case "research":
      return runResearchAgent(input, context, {
        agent,
        agents: dependencies.agents,
        tools: dependencies.tools,
        model: dependencies.model,
        beforeRequest,
      });
    case "response":
      return runResponseAgent(input, agent, dependencies.model, beforeRequest);
    case "reporting":
      return runReportingAgent(
        input,
        context,
        agent,
        dependencies.agents,
        dependencies.tools,
      );
  }
}

function toInputJsonValue(value: unknown): Prisma.InputJsonValue | null {
  if (value === null) return null;
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toInputJsonValue(item));
  }
  if (typeof value === "object") return toInputJsonObject(value);
  throw new AgentOutputError("INVALID_OUTPUT");
}

function toInputJsonObject(value: unknown): Prisma.InputJsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AgentOutputError("INVALID_OUTPUT");
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [
      key,
      toInputJsonValue(nestedValue),
    ]),
  );
}

function planFromStoredJson(value: Prisma.JsonValue): AgentPlan | null {
  const parsed = AgentPlanSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function executeTask(
  execution: StoredExecution,
  task: StoredTask,
  tasks: readonly StoredTask[],
  context: TenantContext,
  dependencies: AgentOrchestratorDependencies,
): Promise<void> {
  if (
    !(await dependencies.repository.markTaskRunning(context, execution.id, task.id))
  ) {
    return;
  }
  let agent: RegisteredAgent;
  try {
    agent = requireEnabledAgent(dependencies.agents, task.agentId);
  } catch (error) {
    await dependencies.repository.markTaskFailed(
      context,
      execution.id,
      task.id,
      errorCode(error),
    );
    return;
  }
  let input: unknown;
  try {
    input = buildTaskInput(task, execution, tasks);
  } catch (error) {
    await dependencies.repository.markTaskFailed(
      context,
      execution.id,
      task.id,
      errorCode(error),
    );
    return;
  }
  const parsedInput = agent.inputSchema.safeParse(input);
  if (!parsedInput.success) {
    await dependencies.repository.markTaskFailed(
      context,
      execution.id,
      task.id,
      "INVALID_AGENT_INPUT",
    );
    return;
  }
  await dependencies.repository.updateTaskInput(
    context,
    execution.id,
    task.id,
    toInputJsonObject(input),
  );
  const beforeRequest = async (): Promise<void> => {
    await dependencies.quota.reserve(execution.id);
    const recorded = await dependencies.repository.recordAiCall(
      context,
      execution.id,
      AGENT_LIMITS.maxAiCallsPerExecution,
    );
    if (!recorded) {
      throw new OpenRouterError("PROVIDER_RATE_LIMITED", 429, "RATE_LIMITED");
    }
  };

  for (
    let attempt = task.retryCount;
    attempt <= AGENT_LIMITS.maxRetriesPerTask;
    attempt += 1
  ) {
    try {
      const output = await runAgent(
        agent,
        parsedInput.data,
        execution,
        task,
        tasks,
        dependencies,
        beforeRequest,
      );
      const validatedOutput = agent.outputSchema.parse(output);
      await dependencies.repository.markTaskSucceeded(
        context,
        execution.id,
        task.id,
        toInputJsonObject(validatedOutput),
      );
      return;
    } catch (error) {
      const retryable =
        (error instanceof OpenRouterError &&
          (error.code === "PROVIDER_UNAVAILABLE" ||
            error.code === "INVALID_STRUCTURED_OUTPUT")) ||
        (error instanceof AgentToolError &&
          (error.code === "TOOL_TIMEOUT" || error.code === "TOOL_UNAVAILABLE"));
      if (
        retryable &&
        attempt < AGENT_LIMITS.maxRetriesPerTask &&
        (await dependencies.repository.markTaskRetry(context, execution.id, task.id))
          .count === 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
        const reclaimed = await dependencies.repository.markTaskRunning(
          context,
          execution.id,
          task.id,
        );
        if (!reclaimed) return;
        continue;
      }
      const code = errorCode(error);
      workerLogger.warn(
        {
          executionId: execution.id,
          taskId: task.id,
          agentId: task.agentId,
          errorCode: code,
        },
        "Agent task failed",
      );
      await dependencies.repository.markTaskFailed(
        context,
        execution.id,
        task.id,
        code,
      );
      return;
    }
  }
}

export function createAgentOrchestrator(dependencies: AgentOrchestratorDependencies) {
  return {
    async process(job: AgentExecutionJob): Promise<void> {
      const context: TenantContext = {
        userId: job.userId,
        workspaceId: job.workspaceId,
      };
      const loadedExecution = await dependencies.repository.findById(
        context,
        job.executionId,
      );
      if (!loadedExecution) throw new Error("AGENT_EXECUTION_NOT_FOUND");
      let execution: StoredExecution = loadedExecution;
      if (isTerminalExecution(execution.status)) return;
      if (!(await dependencies.repository.claimExecution(context, execution.id))) {
        return;
      }

      if (execution.tasks.length === 0) {
        const planningStartedAt = performance.now();
        try {
          const beforeRequest = async (): Promise<void> => {
            await dependencies.quota.reserve(execution.id);
            const recorded = await dependencies.repository.recordAiCall(
              context,
              execution.id,
              AGENT_LIMITS.maxAiCallsPerExecution,
            );
            if (!recorded) {
              throw new OpenRouterError("PROVIDER_RATE_LIMITED", 429, "RATE_LIMITED");
            }
          };
          const plan = await planAgentGoal(
            execution.goal,
            dependencies.model,
            dependencies.agents,
            beforeRequest,
          );
          const saved = await dependencies.repository.savePlanAndTasks(
            context,
            execution.id,
            plan,
          );
          if (!saved) throw new Error("AGENT_EXECUTION_NOT_FOUND");
          execution = saved;
        } catch (error) {
          const code = errorCode(error);
          workerLogger.warn(
            {
              executionId: execution.id,
              errorCode: code,
              planningDurationMs: Math.round(performance.now() - planningStartedAt),
              ...(error instanceof OpenRouterError
                ? {
                    providerHttpStatus: error.httpStatus ?? null,
                    providerFailureReason: error.providerReason ?? null,
                    providerMessage: error.message,
                  }
                : {}),
            },
            "Agent plan generation failed",
          );
          await dependencies.repository.finishExecution(
            context,
            execution.id,
            "failed",
            code,
          );
          return;
        }
      }

      const persistedPlan = planFromStoredJson(execution.plan);
      if (!persistedPlan) {
        await dependencies.repository.finishExecution(
          context,
          execution.id,
          "failed",
          "INVALID_PERSISTED_PLAN",
        );
        return;
      }

      for (let step = 0; step < AGENT_LIMITS.maxPlanTasks; step += 1) {
        execution =
          (await dependencies.repository.findById(context, execution.id)) ?? execution;
        const tasks = execution.tasks;
        const pending = tasks.filter(
          (task) =>
            task.status === "pending" ||
            task.status === "ready" ||
            task.status === "running",
        );
        if (pending.length === 0) break;

        let progressed = false;
        for (const task of pending) {
          const taskDeps = dependencyTasks(task, tasks);
          const reporting = task.agentId === "reporting";
          const allDependenciesTerminal = taskDeps.every((dependency) =>
            TERMINAL_TASK_STATUSES.has(dependency.status),
          );
          const allDependenciesSucceeded = taskDeps.every(
            (dependency) => dependency.status === "succeeded",
          );
          const allOtherTasksTerminal =
            !reporting ||
            tasks.every(
              (candidate) =>
                candidate.id === task.id ||
                TERMINAL_TASK_STATUSES.has(candidate.status),
            );

          if (
            !allDependenciesTerminal ||
            (!reporting && !allDependenciesSucceeded) ||
            !allOtherTasksTerminal
          ) {
            if (
              !reporting &&
              taskDeps.some((dependency) =>
                ["failed", "blocked", "skipped"].includes(dependency.status),
              )
            ) {
              await dependencies.repository.markTaskBlocked(
                context,
                execution.id,
                task.id,
              );
              progressed = true;
            }
            continue;
          }

          await executeTask(execution, task, tasks, context, dependencies);
          progressed = true;
        }
        if (!progressed) {
          for (const task of pending) {
            await dependencies.repository.markTaskBlocked(
              context,
              execution.id,
              task.id,
            );
          }
          break;
        }
      }

      execution =
        (await dependencies.repository.findById(context, execution.id)) ?? execution;
      const hasFailures = execution.tasks.some((task) =>
        ["failed", "blocked", "skipped"].includes(task.status),
      );
      const hasNonTerminalTasks = execution.tasks.some(
        (task) => !TERMINAL_TASK_STATUSES.has(task.status),
      );
      if (hasNonTerminalTasks) {
        throw new Error("AGENT_TASKS_INCOMPLETE");
      }
      const status = hasFailures
        ? execution.tasks.some((task) => task.status === "succeeded")
          ? "partial"
          : "failed"
        : "succeeded";
      await dependencies.repository.finishExecution(
        context,
        execution.id,
        status,
        hasFailures ? "TASKS_INCOMPLETE" : null,
      );
    },
  };
}
