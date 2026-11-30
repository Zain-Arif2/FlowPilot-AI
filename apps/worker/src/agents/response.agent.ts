import { ResponseOutputSchema, ResearchOutputSchema } from "@flowpilot/shared";
import type { AgentModel, BeforeAgentRequest } from "./model.js";
import { ResponseInputSchema, type RegisteredAgent } from "./registry.js";
import { AgentOutputError } from "./errors.js";

export async function runResponseAgent(
  input: unknown,
  agent: RegisteredAgent,
  model: AgentModel,
  beforeRequest: BeforeAgentRequest,
): Promise<unknown> {
  const parsed = ResponseInputSchema.parse(input);
  const research = ResearchOutputSchema.parse(parsed.research);
  if (research.missingKnowledge || research.findings.length === 0) {
    return ResponseOutputSchema.parse({ drafts: [] });
  }

  const output = await model.requestStructuredOutput({
    schemaName: "flowpilot_agent_response_v1",
    jsonSchema: agent.outputJsonSchema,
    systemPrompt: agent.instructions,
    userPrompt: JSON.stringify({ goal: parsed.goal, research }),
    validator: ResponseOutputSchema,
    beforeRequest,
  });
  const sourceIds = new Set(
    research.findings.flatMap((finding) =>
      finding.sourceId === null ? [] : [finding.sourceId],
    ),
  );
  const complaintSourceIds = new Set(
    research.complaintFindings.map((finding) => finding.sourceId),
  );
  if (
    output.drafts.some(
      (draft) =>
        !complaintSourceIds.has(draft.complaintSourceId) ||
        draft.evidenceSourceIds.some((sourceId) => !sourceIds.has(sourceId)),
    )
  ) {
    throw new AgentOutputError("UNSUPPORTED_SOURCE");
  }
  return output;
}
