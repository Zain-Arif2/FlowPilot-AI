import {
  AGENT_LIMITS,
  AgentPlanSchema,
  AgentPlanValidationError,
  ResearchOutputSchema,
  type AgentPlan,
} from "@flowpilot/shared";
import {
  OpenRouterError,
  type OpenRouterRequestAttempt,
} from "@flowpilot/shared/ai/openrouter";
import { OpenRouterQuotaLimitError } from "@flowpilot/shared/ai/quota";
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
import { AgentOutputError, AgentQuotaError } from "./errors.js";
import { createSupportAnalysisPlan } from "./planner.js";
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
  | "saveTaskCheckpoint"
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

function failureReason(error: unknown): string {
  if (error instanceof AgentQuotaError) {
    return `This analysis reached its ${AGENT_LIMITS.maxAiCallsPerExecution}-call AI limit; no further AI requests were made.`;
  }
  if (error instanceof OpenRouterQuotaLimitError) {
    switch (error.limitScope) {
      case "perMinute":
        return "The local AI request rate limit was reached; no further requests were made.";
      case "perUtcDay":
        return "The configured daily AI request limit was reached; no further requests were made.";
      case "perExecution":
        return `This analysis reached its ${AGENT_LIMITS.maxAiCallsPerExecution}-call AI limit; no further AI requests were made.`;
    }
  }
  if (error instanceof OpenRouterError) {
    switch (error.providerReason) {
      case "REQUEST_TIMEOUT":
        return "The AI provider timed out while processing this batch.";
      case "NETWORK_ERROR":
        return "The AI provider could not be reached.";
      case "RATE_LIMITED":
        return "The AI provider rate limit was reached; no further requests were made.";
      case "NO_ENDPOINTS_MATCHING_DATA_POLICY":
        return "The provider rejected the configured local privacy policy.";
      case "MODEL_REJECTED":
        return "The configured free model is unavailable for this request.";
      case "INSUFFICIENT_CREDITS":
        return "The provider's free allowance may be exhausted.";
      case "STRUCTURED_OUTPUT_REJECTED":
        return "The AI provider rejected the required response format.";
      case "AUTHENTICATION_REJECTED":
        return "The AI provider rejected its configured credentials.";
      case "INVALID_PROVIDER_RESPONSE":
        return "The AI provider returned an unreadable response.";
      case "INVALID_STRUCTURED_OUTPUT":
        return "The AI provider returned a response that did not match the required format.";
      case "PROVIDER_ERROR":
        return "The AI provider returned an error that could not be classified safely.";
      default:
        return "The AI provider could not complete this request.";
    }
  }
  if (error instanceof AgentToolError && error.code === "TOOL_TIMEOUT") {
    return "Reading the approved files timed out.";
  }
  if (error instanceof AgentToolError && error.code === "TOOL_UNAVAILABLE") {
    return "The approved files could not be read.";
  }
  if (error instanceof AgentOutputError && error.code === "TOO_MANY_COMPLAINT_ITEMS") {
    return "This analysis contains more than 36 complaints. Split them into smaller analyses.";
  }
  if (error instanceof Error && error.message === "INVALID_CHECKPOINT") {
    return "A saved batch checkpoint was invalid and could not be resumed.";
  }
  return "The task could not be completed.";
}

function priorAttemptDiagnostics(
  value: Prisma.JsonValue | null,
): OpenRouterRequestAttempt[] {
  if (value === null) return [];
  const parsed = AttemptDiagnosticsSchema.safeParse(value);
  if (!parsed.success) throw new AgentOutputError("INVALID_FAILURE_DIAGNOSTICS");
  return parsed.data.attempts.map(({ requestContext, ...attempt }) =>
    requestContext === undefined ? attempt : { ...attempt, requestContext },
  );
}

function diagnosticsJson(
  attempts: readonly OpenRouterRequestAttempt[],
): Prisma.InputJsonObject {
  return toInputJsonObject({ attempts: attempts.slice(-25) });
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
const OpenRouterRequestAttemptSchema = z
  .object({
    schemaName: z.string().max(100),
    attemptNumber: z.number().int().positive(),
    dataCollection: z.enum(["deny", "allow"]),
    zdr: z.boolean(),
    requireParameters: z.literal(true),
    httpStatus: z.number().int().min(100).max(599).nullable(),
    durationMs: z.number().int().nonnegative(),
    inputBytes: z.number().int().nonnegative(),
    timedOut: z.boolean(),
    safeReason: z.enum([
      "NO_ENDPOINTS_MATCHING_DATA_POLICY",
      "INSUFFICIENT_CREDITS",
      "AUTHENTICATION_REJECTED",
      "STRUCTURED_OUTPUT_REJECTED",
      "MODEL_REJECTED",
      "RATE_LIMITED",
      "PROVIDER_ERROR",
      "REQUEST_TIMEOUT",
      "NETWORK_ERROR",
      "INVALID_PROVIDER_RESPONSE",
      "INVALID_STRUCTURED_OUTPUT",
      "OK",
    ]),
    requestContext: z
      .object({
        executionId: z.string().uuid(),
        taskId: z.string().uuid(),
        agentId: z.string().max(40),
        batchNumber: z.number().int().positive(),
      })
      .strict()
      .optional(),
  })
  .strict();
const AttemptDiagnosticsSchema = z
  .object({
    attempts: z.array(OpenRouterRequestAttemptSchema).max(25),
  })
  .strict();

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
  if (error instanceof AgentQuotaError) return error.code;
  if (error instanceof OpenRouterQuotaLimitError) {
    switch (error.limitScope) {
      case "perMinute":
        return "AI_RATE_LIMIT_REACHED";
      case "perUtcDay":
        return "AI_DAILY_LIMIT_REACHED";
      case "perExecution":
        return "AI_CALL_LIMIT_REACHED";
    }
  }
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
  checkpoint: unknown,
  onCheckpoint: (checkpoint: unknown) => Promise<void>,
  onRequestAttempt: (attempt: OpenRouterRequestAttempt) => void,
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
        checkpoint,
        onCheckpoint,
        onRequestAttempt,
      });
    case "response":
      return runResponseAgent(input);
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
  const taskStartedAt = performance.now();
  const logTaskFinished = (status: "succeeded" | "failed"): void => {
    workerLogger.info(
      {
        executionId: execution.id,
        taskId: task.id,
        agentId: task.agentId,
        status,
        taskDurationMs: Math.round(performance.now() - taskStartedAt),
      },
      "Agent task finished",
    );
  };
  const attemptDiagnostics = priorAttemptDiagnostics(task.failureDetails);
  const markFailed = (error: unknown) =>
    dependencies.repository.markTaskFailed(
      context,
      execution.id,
      task.id,
      errorCode(error),
      failureReason(error),
      diagnosticsJson(attemptDiagnostics),
    );
  let agent: RegisteredAgent;
  try {
    agent = requireEnabledAgent(dependencies.agents, task.agentId);
  } catch (error) {
    await markFailed(error);
    logTaskFinished("failed");
    return;
  }
  let input: unknown;
  try {
    input = buildTaskInput(task, execution, tasks);
  } catch (error) {
    await markFailed(error);
    logTaskFinished("failed");
    return;
  }
  const parsedInput = agent.inputSchema.safeParse(input);
  if (!parsedInput.success) {
    await markFailed(new AgentOutputError("INVALID_AGENT_INPUT"));
    logTaskFinished("failed");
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
      throw new AgentQuotaError();
    }
  };
  let checkpoint: unknown = task.checkpoint;
  const onCheckpoint = async (value: unknown): Promise<void> => {
    const saved = await dependencies.repository.saveTaskCheckpoint(
      context,
      execution.id,
      task.id,
      toInputJsonObject(value),
    );
    if (saved.count !== 1) throw new Error("AGENT_TASK_CHECKPOINT_SAVE_FAILED");
    checkpoint = value;
  };
  const onRequestAttempt = (attempt: OpenRouterRequestAttempt): void => {
    attemptDiagnostics.push(attempt);
    workerLogger.info(
      {
        executionId: execution.id,
        taskId: task.id,
        agentId: task.agentId,
        ...attempt,
      },
      "OpenRouter agent request attempt",
    );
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
        checkpoint,
        onCheckpoint,
        onRequestAttempt,
      );
      const validatedOutput = agent.outputSchema.parse(output);
      await dependencies.repository.markTaskSucceeded(
        context,
        execution.id,
        task.id,
        toInputJsonObject(validatedOutput),
      );
      logTaskFinished("succeeded");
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
        (
          await dependencies.repository.markTaskRetry(
            context,
            execution.id,
            task.id,
            failureReason(error),
            diagnosticsJson(attemptDiagnostics),
          )
        ).count === 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1_000 * 2 ** attempt));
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
          failureReason: failureReason(error),
          attempts: attemptDiagnostics,
        },
        "Agent task failed",
      );
      await markFailed(error);
      logTaskFinished("failed");
      return;
    }
  }
}

export function createAgentOrchestrator(dependencies: AgentOrchestratorDependencies) {
  return {
    async process(job: AgentExecutionJob): Promise<void> {
      const executionStartedAt = performance.now();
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
          const plan = createSupportAnalysisPlan(dependencies.agents);
          const planningDurationMs = Math.round(performance.now() - planningStartedAt);
          const persistenceStartedAt = performance.now();
          const saved = await dependencies.repository.savePlanAndTasks(
            context,
            execution.id,
            plan,
          );
          if (!saved) throw new Error("AGENT_EXECUTION_NOT_FOUND");
          execution = saved;
          workerLogger.info(
            {
              executionId: execution.id,
              planningDurationMs,
              planPersistenceDurationMs: Math.round(
                performance.now() - persistenceStartedAt,
              ),
            },
            "Fixed agent plan prepared",
          );
        } catch (error) {
          const code = errorCode(error);
          workerLogger.warn(
            {
              executionId: execution.id,
              errorCode: code,
              planningDurationMs: Math.round(performance.now() - planningStartedAt),
            },
            "Fixed agent plan creation failed",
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
      workerLogger.info(
        {
          executionId: execution.id,
          status,
          aiCallCount: execution.aiCallCount,
          executionDurationMs: Math.round(performance.now() - executionStartedAt),
        },
        "Agent execution finished",
      );
    },
  };
}
