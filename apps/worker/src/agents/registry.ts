import { z } from "zod";
import {
  AgentDefinitionSchema,
  AgentIdSchema,
  AgentStatusSchema,
  ReportingOutputSchema,
  ResearchOutputSchema,
  ResponseOutputSchema,
  type AgentDefinition,
  type AgentId,
} from "@flowpilot/shared";

export const ResearchInputSchema = z
  .object({ goal: z.string().trim().min(1).max(4_000) })
  .strict();

export const ResponseInputSchema = z
  .object({
    goal: z.string().trim().min(1).max(4_000),
    research: ResearchOutputSchema,
  })
  .strict();

export const ReportingInputSchema = z
  .object({
    goal: z.string().trim().min(1).max(4_000),
    taskSummaries: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            agentId: AgentIdSchema,
            status: z.enum(["succeeded", "failed", "blocked", "skipped"]),
            errorCode: z.string().max(80).nullable(),
          })
          .strict(),
      )
      .max(4),
    missingKnowledge: z.boolean(),
  })
  .strict();

export interface RegisteredAgent extends AgentDefinition {
  readonly inputSchema: z.ZodType;
  readonly outputSchema: z.ZodType;
  readonly outputJsonSchema: Record<string, unknown>;
}

export type AgentRegistry = ReadonlyMap<AgentId, RegisteredAgent>;

export class AgentRegistryError extends Error {
  constructor(readonly code: "DUPLICATE_AGENT" | "UNKNOWN_AGENT" | "DISABLED_AGENT") {
    super(code);
    this.name = "AgentRegistryError";
  }
}

function definition(
  metadata: AgentDefinition,
  inputSchema: z.ZodType,
  outputSchema: z.ZodType,
  outputJsonSchema: Record<string, unknown>,
): RegisteredAgent {
  return {
    ...AgentDefinitionSchema.parse(metadata),
    inputSchema,
    outputSchema,
    outputJsonSchema,
  };
}

const definitions: readonly RegisteredAgent[] = [
  definition(
    {
      id: "research",
      name: "Research",
      role: "research",
      instructions:
        "Research v2: use only the provided approved-knowledge evidence IDs. Leave evidenceIds empty when the FAQ cannot answer a complaint, and never infer policy.",
      allowedToolIds: ["support.read_analysis_sources"],
      status: "enabled",
    },
    ResearchInputSchema,
    ResearchOutputSchema,
    {
      type: "object",
      additionalProperties: false,
      required: ["findings", "complaintFindings"],
      properties: {
        findings: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["claim", "evidenceIds"],
            properties: {
              claim: { type: "string", minLength: 1, maxLength: 1_000 },
              evidenceIds: {
                type: "array",
                maxItems: 20,
                items: { type: "string", maxLength: 100 },
              },
            },
          },
        },
        complaintFindings: {
          type: "array",
          maxItems: 3,
          items: {
            type: "object",
            additionalProperties: false,
            required: [
              "claim",
              "complaintItemId",
              "evidenceIds",
              "replyContent",
              "unsupportedClaims",
            ],
            properties: {
              claim: { type: "string", minLength: 1, maxLength: 1_000 },
              complaintItemId: { type: "string", maxLength: 80 },
              evidenceIds: {
                type: "array",
                maxItems: 20,
                items: { type: "string", maxLength: 100 },
              },
              replyContent: { type: ["string", "null"], maxLength: 10_000 },
              unsupportedClaims: {
                type: "array",
                maxItems: 20,
                items: { type: "string", minLength: 1, maxLength: 500 },
              },
            },
          },
        },
      },
    },
  ),
  definition(
    {
      id: "response",
      name: "Response",
      role: "response",
      instructions:
        "Response v1: create draft text only. Use only supported research findings, identify unsupported claims, and never send or publish a reply.",
      allowedToolIds: [],
      status: "enabled",
    },
    ResponseInputSchema,
    ResponseOutputSchema,
    {
      type: "object",
      additionalProperties: false,
      required: ["drafts"],
      properties: {
        drafts: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            additionalProperties: false,
            required: [
              "complaintSourceId",
              "complaintItemId",
              "content",
              "evidenceSourceIds",
              "unsupportedClaims",
            ],
            properties: {
              complaintSourceId: { type: "string", format: "uuid" },
              complaintItemId: { type: "string", minLength: 1, maxLength: 80 },
              content: { type: "string", minLength: 1, maxLength: 10_000 },
              evidenceSourceIds: {
                type: "array",
                maxItems: 20,
                items: { type: "string", format: "uuid" },
              },
              unsupportedClaims: {
                type: "array",
                maxItems: 20,
                items: { type: "string", minLength: 1, maxLength: 500 },
              },
            },
          },
        },
      },
    },
  ),
  definition(
    {
      id: "reporting",
      name: "Reporting",
      role: "reporting",
      instructions:
        "Reporting v1: clearly report incomplete tasks, failed tasks, and missing approved knowledge. Do not claim failed or incomplete work succeeded.",
      allowedToolIds: ["execution.read_task_status"],
      status: "enabled",
    },
    ReportingInputSchema,
    ReportingOutputSchema,
    {
      type: "object",
      additionalProperties: false,
      required: ["summary", "incompleteTaskIds", "failedTaskIds", "missingKnowledge"],
      properties: {
        summary: { type: "string", minLength: 1, maxLength: 2_000 },
        incompleteTaskIds: {
          type: "array",
          maxItems: 4,
          items: { type: "string", format: "uuid" },
        },
        failedTaskIds: {
          type: "array",
          maxItems: 4,
          items: { type: "string", format: "uuid" },
        },
        missingKnowledge: { type: "boolean" },
      },
    },
  ),
];

export function createAgentRegistry(
  agents: readonly RegisteredAgent[] = definitions,
): AgentRegistry {
  const registry = new Map<AgentId, RegisteredAgent>();
  for (const agent of agents) {
    const metadata = AgentDefinitionSchema.parse({
      id: agent.id,
      name: agent.name,
      role: agent.role,
      instructions: agent.instructions,
      allowedToolIds: agent.allowedToolIds,
      status: agent.status,
    });
    if (registry.has(metadata.id)) throw new AgentRegistryError("DUPLICATE_AGENT");
    registry.set(metadata.id, {
      ...metadata,
      inputSchema: agent.inputSchema,
      outputSchema: agent.outputSchema,
      outputJsonSchema: agent.outputJsonSchema,
    });
  }
  return registry;
}

export function requireEnabledAgent(
  registry: AgentRegistry,
  id: string,
): RegisteredAgent {
  const parsedId = AgentIdSchema.safeParse(id);
  if (!parsedId.success) throw new AgentRegistryError("UNKNOWN_AGENT");
  const agent = registry.get(parsedId.data);
  if (!agent) throw new AgentRegistryError("UNKNOWN_AGENT");
  if (AgentStatusSchema.parse(agent.status) !== "enabled") {
    throw new AgentRegistryError("DISABLED_AGENT");
  }
  return agent;
}

export const AGENT_REGISTRY = createAgentRegistry();
