import { validateAgentPlan, type AgentPlan } from "@flowpilot/shared";
import type { AgentRegistry } from "./registry.js";

export function createSupportAnalysisPlan(registry: AgentRegistry): AgentPlan {
  return validateAgentPlan(
    {
      tasks: [
        { key: "support-research", agentId: "research", dependsOn: [] },
        {
          key: "support-response",
          agentId: "response",
          dependsOn: ["support-research"],
        },
        {
          key: "reporting-summary",
          agentId: "reporting",
          dependsOn: ["support-research", "support-response"],
        },
      ],
    },
    [...registry.values()],
  );
}
