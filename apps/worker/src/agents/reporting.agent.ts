import { ReportingOutputSchema } from "@flowpilot/shared";
import {
  executeAgentTool,
  TaskStatusOutputSchema,
  type AgentToolRegistry,
} from "./tools/registry.js";
import type { AgentToolContext } from "./tools/registry.js";
import {
  ReportingInputSchema,
  type AgentRegistry,
  type RegisteredAgent,
} from "./registry.js";
import { AgentOutputError } from "./errors.js";

export async function runReportingAgent(
  input: unknown,
  context: AgentToolContext,
  agent: RegisteredAgent,
  agents: AgentRegistry,
  tools: AgentToolRegistry,
): Promise<unknown> {
  const parsed = ReportingInputSchema.parse(input);
  const taskSummaries = TaskStatusOutputSchema.parse(
    await executeAgentTool(
      agents,
      tools,
      agent.id,
      "execution.read_task_status",
      {},
      context,
    ),
  );
  const failedTaskIds = taskSummaries
    .filter((task) => task.status === "failed")
    .map((task) => task.id);
  const incompleteTaskIds = taskSummaries
    .filter((task) => task.status === "blocked" || task.status === "skipped")
    .map((task) => task.id);
  const summaryParts = [
    failedTaskIds.length > 0
      ? `${failedTaskIds.length} task${failedTaskIds.length === 1 ? "" : "s"} failed.`
      : "",
    incompleteTaskIds.length > 0
      ? `${incompleteTaskIds.length} task${incompleteTaskIds.length === 1 ? "" : "s"} incomplete.`
      : "",
    parsed.missingKnowledge ? "No approved knowledge was available." : "",
  ].filter(Boolean);

  const output = ReportingOutputSchema.parse({
    summary:
      summaryParts.join(" ") ||
      "All planned tasks completed; the result remains a draft for human review.",
    incompleteTaskIds,
    failedTaskIds,
    missingKnowledge: parsed.missingKnowledge,
  });
  const allowedIds = new Set(taskSummaries.map((task) => task.id));
  if (
    [...output.failedTaskIds, ...output.incompleteTaskIds].some(
      (id) => !allowedIds.has(id),
    )
  ) {
    throw new AgentOutputError("INVALID_OUTPUT");
  }
  return output;
}
