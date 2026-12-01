export class AgentQuotaError extends Error {
  readonly code = "AI_CALL_LIMIT_REACHED";

  constructor() {
    super("AI_CALL_LIMIT_REACHED");
    this.name = "AgentQuotaError";
  }
}

export class AgentOutputError extends Error {
  constructor(
    readonly code:
      | "UNSUPPORTED_SOURCE"
      | "INVALID_OUTPUT"
      | "INVALID_AGENT_INPUT"
      | "INVALID_CHECKPOINT"
      | "INVALID_FAILURE_DIAGNOSTICS"
      | "TOO_MANY_COMPLAINT_ITEMS",
  ) {
    super(code);
    this.name = "AgentOutputError";
  }
}
