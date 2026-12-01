import { ResponseOutputSchema } from "@flowpilot/shared";
import { ResponseInputSchema } from "./registry.js";

export function runResponseAgent(input: unknown): unknown {
  const parsed = ResponseInputSchema.parse(input);
  return ResponseOutputSchema.parse(parsed.research.response);
}
