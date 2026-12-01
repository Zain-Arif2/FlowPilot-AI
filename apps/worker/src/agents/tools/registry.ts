import { z } from "zod";
import { AgentToolIdSchema, UuidSchema } from "@flowpilot/shared";
import { requireEnabledAgent, type AgentRegistry } from "../registry.js";

export const KnowledgeSearchInputSchema = z
  .object({ query: z.string().trim().min(1).max(4_000) })
  .strict();

export const KnowledgeSearchOutputSchema = z
  .object({
    available: z.boolean(),
    reason: z.string().max(300).nullable(),
    results: z
      .array(
        z
          .object({
            sourceId: UuidSchema,
            excerpt: z.string().max(1_000),
            truncated: z.boolean(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

export const ComplaintReadInputSchema = z.object({}).strict();
export const ComplaintReadOutputSchema = z
  .object({
    available: z.boolean(),
    reason: z.string().max(300).nullable(),
    results: z
      .array(
        z
          .object({
            sourceId: UuidSchema,
            excerpt: z.string().min(1).max(4_000),
            truncated: z.boolean(),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();

export const AnalysisSourcesOutputSchema = z
  .object({
    knowledge: KnowledgeSearchOutputSchema,
    complaints: ComplaintReadOutputSchema,
  })
  .strict();

const TaskStatusInputSchema = z.object({}).strict();
export const TaskStatusOutputSchema = z
  .array(
    z
      .object({
        id: UuidSchema,
        agentId: z.string().min(1).max(40),
        status: z.enum(["succeeded", "failed", "blocked", "skipped"]),
        errorCode: z.string().max(80).nullable(),
      })
      .strict(),
  )
  .max(4);

export interface AgentTaskStatusSummary {
  readonly id: string;
  readonly agentId: string;
  readonly status: "succeeded" | "failed" | "blocked" | "skipped";
  readonly errorCode: string | null;
}

export interface AgentToolContext {
  readonly userId: string;
  readonly workspaceId: string;
  readonly executionId: string;
  readonly taskId: string;
  readonly taskSummaries: readonly AgentTaskStatusSummary[];
}

export interface AnalysisSourcesRead {
  (
    context: Pick<AgentToolContext, "userId" | "workspaceId" | "executionId">,
    signal: AbortSignal,
  ): Promise<z.infer<typeof AnalysisSourcesOutputSchema>>;
}

export interface ToolDefinition {
  readonly id: z.infer<typeof AgentToolIdSchema>;
  readonly timeoutMs: number;
  readonly inputSchema: z.ZodType;
  readonly outputSchema: z.ZodType;
  execute(
    input: unknown,
    context: AgentToolContext,
    signal: AbortSignal,
  ): Promise<unknown>;
}

export type AgentToolRegistry = ReadonlyMap<string, ToolDefinition>;

export class AgentToolError extends Error {
  constructor(
    readonly code:
      | "UNKNOWN_TOOL"
      | "TOOL_NOT_ALLOWED"
      | "INVALID_TOOL_INPUT"
      | "INVALID_TOOL_OUTPUT"
      | "TOOL_TIMEOUT"
      | "TOOL_UNAVAILABLE"
      | "TOOL_FAILED",
  ) {
    super(code);
    this.name = "AgentToolError";
  }
}

const SOURCE_READ_TIMEOUT_MS = 65_000;

export function createAgentToolRegistry(
  readAnalysisSources: AnalysisSourcesRead,
): AgentToolRegistry {
  const definitions: readonly ToolDefinition[] = [
    {
      id: "support.read_analysis_sources",
      timeoutMs: SOURCE_READ_TIMEOUT_MS,
      inputSchema: ComplaintReadInputSchema,
      outputSchema: AnalysisSourcesOutputSchema,
      async execute(_input, context, signal) {
        return readAnalysisSources(
          {
            userId: context.userId,
            workspaceId: context.workspaceId,
            executionId: context.executionId,
          },
          signal,
        );
      },
    },
    {
      id: "execution.read_task_status",
      timeoutMs: 1_000,
      inputSchema: TaskStatusInputSchema,
      outputSchema: TaskStatusOutputSchema,
      async execute(_input, context) {
        return context.taskSummaries;
      },
    },
  ];
  return new Map(definitions.map((tool) => [tool.id, tool]));
}

export async function executeAgentTool(
  agents: AgentRegistry,
  tools: AgentToolRegistry,
  agentId: string,
  toolId: string,
  input: unknown,
  context: AgentToolContext,
): Promise<unknown> {
  const agent = requireEnabledAgent(agents, agentId);
  const parsedToolId = AgentToolIdSchema.safeParse(toolId);
  if (!parsedToolId.success) throw new AgentToolError("UNKNOWN_TOOL");
  if (!agent.allowedToolIds.includes(parsedToolId.data)) {
    throw new AgentToolError("TOOL_NOT_ALLOWED");
  }
  const tool = tools.get(parsedToolId.data);
  if (!tool) throw new AgentToolError("UNKNOWN_TOOL");
  const parsedInput = tool.inputSchema.safeParse(input);
  if (!parsedInput.success) throw new AgentToolError("INVALID_TOOL_INPUT");

  const controller = new AbortController();
  let timedOut = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new AgentToolError("TOOL_TIMEOUT"));
      }, tool.timeoutMs);
    });
    const result = await Promise.race([
      tool.execute(parsedInput.data, context, controller.signal),
      timeoutPromise,
    ]);
    const parsedOutput = tool.outputSchema.safeParse(result);
    if (!parsedOutput.success) throw new AgentToolError("INVALID_TOOL_OUTPUT");
    return parsedOutput.data;
  } catch (error) {
    if (error instanceof AgentToolError) throw error;
    if (timedOut) throw new AgentToolError("TOOL_TIMEOUT");
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : null;
    if (
      typeof code === "string" &&
      [
        "P1001",
        "P2028",
        "P2024",
        "STORAGE_UNAVAILABLE",
        "ECONNRESET",
        "ETIMEDOUT",
        "EAI_AGAIN",
      ].includes(code)
    ) {
      throw new AgentToolError("TOOL_UNAVAILABLE");
    }
    throw new AgentToolError("TOOL_FAILED");
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}
