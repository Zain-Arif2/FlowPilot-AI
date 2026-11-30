import { ResearchOutputSchema } from "@flowpilot/shared";
import type { AgentModel, BeforeAgentRequest } from "./model.js";
import {
  executeAgentTool,
  KnowledgeSearchOutputSchema,
  type AgentToolRegistry,
  type AgentToolContext,
} from "./tools/registry.js";
import {
  ResearchInputSchema,
  type AgentRegistry,
  type RegisteredAgent,
} from "./registry.js";
import { AgentOutputError } from "./errors.js";

export async function runResearchAgent(
  input: unknown,
  context: AgentToolContext,
  options: {
    readonly agent: RegisteredAgent;
    readonly agents: AgentRegistry;
    readonly tools: AgentToolRegistry;
    readonly model: AgentModel;
    readonly beforeRequest: BeforeAgentRequest;
  },
): Promise<unknown> {
  const { goal } = ResearchInputSchema.parse(input);

  const search = await executeAgentTool(
    options.agents,
    options.tools,
    options.agent.id,
    "knowledge.search_approved",
    { query: goal },
    context,
  );
  const searchResult = KnowledgeSearchOutputSchema.parse(search);
  if (!searchResult.available || searchResult.results.length === 0) {
    return ResearchOutputSchema.parse({
      findings: [],
      missingKnowledge: true,
      warnings: [searchResult.reason ?? "No approved knowledge source is available."],
    });
  }

  const output = await options.model.requestStructuredOutput({
    schemaName: "flowpilot_agent_research_v1",
    jsonSchema: options.agent.outputJsonSchema,
    systemPrompt: options.agent.instructions,
    userPrompt: JSON.stringify({
      goal,
      approvedKnowledge: searchResult.results,
    }),
    validator: ResearchOutputSchema,
    beforeRequest: options.beforeRequest,
  });
  const allowedSources = new Map(
    searchResult.results.map((result) => [result.sourceId, result.excerpt]),
  );
  if (
    output.findings.some((finding) => {
      if (
        finding.sourceId === null ||
        finding.excerpt === null ||
        finding.excerpt.trim().length === 0
      ) {
        return true;
      }
      const approvedExcerpt = allowedSources.get(finding.sourceId);
      return !approvedExcerpt || !approvedExcerpt.includes(finding.excerpt);
    })
  ) {
    throw new AgentOutputError("UNSUPPORTED_SOURCE");
  }
  return output;
}
