import type { StructuredRequest } from "@flowpilot/shared/ai/openrouter";

export interface AgentModel {
  requestStructuredOutput<T>(request: StructuredRequest<T>): Promise<T>;
}

export type BeforeAgentRequest = () => Promise<void>;
