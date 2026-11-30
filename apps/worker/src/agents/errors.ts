export class AgentOutputError extends Error {
  constructor(readonly code: "UNSUPPORTED_SOURCE" | "INVALID_OUTPUT") {
    super(code);
    this.name = "AgentOutputError";
  }
}
