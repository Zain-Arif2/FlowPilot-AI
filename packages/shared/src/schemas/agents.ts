import { z } from "zod";
import { UuidSchema } from "./common.js";

export const AGENT_LIMITS = {
  maxPlanTasks: 4,
  maxDependencyDepth: 3,
  maxRetriesPerTask: 1,
  maxAiCallsPerExecution: 12,
} as const;

export const AgentIdSchema = z.enum(["research", "response", "reporting"]);
export const AgentRoleSchema = z.enum(["research", "response", "reporting"]);
export const AgentStatusSchema = z.enum(["enabled", "disabled"]);
export const AgentToolIdSchema = z.enum([
  "support.read_analysis_sources",
  "execution.read_task_status",
]);
export const AgentExecutionStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "partial",
  "failed",
  "cancelled",
]);
export const AgentTaskStatusSchema = z.enum([
  "pending",
  "ready",
  "running",
  "succeeded",
  "failed",
  "blocked",
  "skipped",
]);

export const AgentDefinitionSchema = z
  .object({
    id: AgentIdSchema,
    name: z.string().trim().min(1).max(80),
    role: AgentRoleSchema,
    instructions: z.string().trim().min(1).max(8_000),
    allowedToolIds: z.array(AgentToolIdSchema).max(4),
    status: AgentStatusSchema,
  })
  .strict();

export const AgentPlanTaskSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    agentId: AgentIdSchema,
    dependsOn: z
      .array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/))
      .max(AGENT_LIMITS.maxPlanTasks),
  })
  .strict();

export const AgentPlanSchema = z
  .object({
    tasks: z.array(AgentPlanTaskSchema).min(1).max(AGENT_LIMITS.maxPlanTasks),
  })
  .strict();

export const AgentExecutionCreateRequestSchema = z
  .object({
    goal: z.string().trim().min(1).max(4_000),
  })
  .strict();

export const ResponseOutputSchema = z
  .object({
    drafts: z
      .array(
        z
          .object({
            complaintSourceId: UuidSchema,
            complaintItemId: z.string().trim().min(1).max(80),
            content: z.string().trim().min(1).max(10_000),
            evidenceSourceIds: z.array(UuidSchema).max(20),
            unsupportedClaims: z.array(z.string().trim().min(1).max(500)).max(20),
          })
          .strict(),
      )
      .max(36),
    needsHumanItemIds: z.array(z.string().trim().min(1).max(80)).max(36).default([]),
  })
  .strict()
  .superRefine((output, context) => {
    const itemIds = output.drafts.map((draft) => draft.complaintItemId);
    if (new Set(itemIds).size !== itemIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["drafts"],
        message: "Only one draft is allowed for each complaint item.",
      });
    }
    if (new Set(output.needsHumanItemIds).size !== output.needsHumanItemIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["needsHumanItemIds"],
        message: "Human-review complaint items must be unique.",
      });
    }
  });

export const ResearchOutputSchema = z
  .object({
    findings: z
      .array(
        z
          .object({
            claim: z.string().trim().min(1).max(1_000),
            sourceId: UuidSchema.nullable(),
            excerpt: z.string().max(1_000).nullable(),
            complaintItemId: z.string().trim().min(1).max(80).optional(),
          })
          .strict(),
      )
      .max(20),
    complaintFindings: z
      .array(
        z
          .object({
            claim: z.string().trim().min(1).max(1_000),
            sourceId: UuidSchema,
            excerpt: z.string().trim().min(1).max(1_000),
            complaintItemId: z.string().trim().min(1).max(80).optional(),
            needsHuman: z.boolean().default(false),
            evidenceSourceIds: z.array(UuidSchema).max(20).default([]),
          })
          .strict(),
      )
      .max(36),
    missingKnowledge: z.boolean(),
    warnings: z.array(z.string().trim().min(1).max(500)).max(20),
    response: ResponseOutputSchema.default({
      drafts: [],
      needsHumanItemIds: [],
    }),
    complaintItemCount: z.number().int().min(0).max(36).default(0),
  })
  .strict();

export const ReportingOutputSchema = z
  .object({
    summary: z.string().trim().min(1).max(2_000),
    incompleteTaskIds: z.array(UuidSchema).max(AGENT_LIMITS.maxPlanTasks),
    failedTaskIds: z.array(UuidSchema).max(AGENT_LIMITS.maxPlanTasks),
    missingKnowledge: z.boolean(),
  })
  .strict();

export const AgentTaskOutputSchema = z
  .union([ResearchOutputSchema, ResponseOutputSchema, ReportingOutputSchema])
  .nullable();

export const AgentTaskHandoffSchema = z
  .object({
    id: UuidSchema,
    executionId: UuidSchema,
    workspaceId: UuidSchema,
    agentId: AgentIdSchema,
    input: z.record(z.string(), z.unknown()),
    status: AgentTaskStatusSchema,
    output: AgentTaskOutputSchema,
    errorCode: z.string().max(80).nullable(),
    failureReason: z.string().max(240).nullable().default(null),
    retryCount: z.number().int().min(0).max(1),
    dependencyIds: z.array(UuidSchema).max(AGENT_LIMITS.maxPlanTasks),
  })
  .strict();

export const AgentExecutionStatusResponseSchema = z
  .object({
    id: UuidSchema,
    workspaceId: UuidSchema,
    goal: z.string().min(1).max(4_000),
    plan: AgentPlanSchema.nullable(),
    status: AgentExecutionStatusSchema,
    errorCode: z.string().max(80).nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    tasks: z.array(AgentTaskHandoffSchema).max(AGENT_LIMITS.maxPlanTasks),
  })
  .strict();

export type AgentId = z.infer<typeof AgentIdSchema>;
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;
export type AgentPlan = z.infer<typeof AgentPlanSchema>;
export type AgentPlanTask = z.infer<typeof AgentPlanTaskSchema>;
export type AgentExecutionCreateRequest = z.infer<
  typeof AgentExecutionCreateRequestSchema
>;
export type AgentExecutionStatusResponse = z.infer<
  typeof AgentExecutionStatusResponseSchema
>;
export type AgentTaskHandoff = z.infer<typeof AgentTaskHandoffSchema>;

export class AgentPlanValidationError extends Error {
  constructor(
    readonly code:
      | "INVALID_PLAN"
      | "UNKNOWN_AGENT"
      | "DISABLED_AGENT"
      | "DUPLICATE_TASK"
      | "MISSING_DEPENDENCY"
      | "CYCLIC_DEPENDENCY"
      | "PLAN_TOO_DEEP",
  ) {
    super(code);
    this.name = "AgentPlanValidationError";
  }
}

export function validateAgentPlan(
  input: unknown,
  registry: readonly Pick<AgentDefinition, "id" | "status">[],
): AgentPlan {
  const parsed = AgentPlanSchema.safeParse(input);
  if (!parsed.success) throw new AgentPlanValidationError("INVALID_PLAN");

  const definitions = new Map(registry.map((agent) => [agent.id, agent]));
  const tasks = new Map<string, AgentPlanTask>();
  for (const task of parsed.data.tasks) {
    if (tasks.has(task.key)) {
      throw new AgentPlanValidationError("DUPLICATE_TASK");
    }
    const definition = definitions.get(task.agentId);
    if (!definition) throw new AgentPlanValidationError("UNKNOWN_AGENT");
    if (definition.status !== "enabled") {
      throw new AgentPlanValidationError("DISABLED_AGENT");
    }
    tasks.set(task.key, task);
  }

  for (const task of tasks.values()) {
    for (const dependency of task.dependsOn) {
      if (dependency === task.key || !tasks.has(dependency)) {
        throw new AgentPlanValidationError("MISSING_DEPENDENCY");
      }
    }
  }

  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  function depthOf(key: string): number {
    const cached = depths.get(key);
    if (cached !== undefined) return cached;
    if (visiting.has(key)) {
      throw new AgentPlanValidationError("CYCLIC_DEPENDENCY");
    }
    const task = tasks.get(key);
    if (!task) throw new AgentPlanValidationError("MISSING_DEPENDENCY");
    visiting.add(key);
    const depth =
      task.dependsOn.length === 0 ? 1 : 1 + Math.max(...task.dependsOn.map(depthOf));
    visiting.delete(key);
    if (depth > AGENT_LIMITS.maxDependencyDepth) {
      throw new AgentPlanValidationError("PLAN_TOO_DEEP");
    }
    depths.set(key, depth);
    return depth;
  }

  for (const key of tasks.keys()) depthOf(key);
  return parsed.data;
}
