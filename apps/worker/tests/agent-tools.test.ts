import { describe, expect, it, vi } from "vitest";
import { UuidSchema } from "@flowpilot/shared";
import { AGENT_REGISTRY, createAgentRegistry } from "../src/agents/registry.js";
import {
  createAgentToolRegistry,
  executeAgentTool,
  ComplaintReadOutputSchema,
  KnowledgeSearchInputSchema,
  KnowledgeSearchOutputSchema,
  type AgentToolContext,
  type ToolDefinition,
} from "../src/agents/tools/registry.js";

const sourceId = "00000000-0000-4000-8000-000000000031";
const complaintSourceId = "00000000-0000-4000-8000-000000000032";
const context: AgentToolContext = {
  userId: "00000000-0000-4000-8000-000000000001",
  workspaceId: "00000000-0000-4000-8000-000000000011",
  executionId: "00000000-0000-4000-8000-000000000021",
  taskId: "00000000-0000-4000-8000-000000000022",
  taskSummaries: [],
};

function createRegistry(
  search = vi.fn(
    async (
      _tenant: { readonly userId: string; readonly workspaceId: string },
      _query: string,
      _signal: AbortSignal,
    ) => ({
      available: true,
      reason: null,
      results: [
        { sourceId, excerpt: "Approved support policy.", truncated: false },
      ],
    }),
  ),
  readComplaints = vi.fn(
    async (
    _tenant: Pick<AgentToolContext, "userId" | "workspaceId" | "executionId">,
    _signal: AbortSignal,
    ) => ({
    available: true,
    reason: null,
    results: [
      {
        sourceId: complaintSourceId,
        excerpt: "Customer says delivery is late.",
        truncated: false,
      },
    ],
    }),
  ),
) {
  return {
    search,
    readComplaints,
    tools: createAgentToolRegistry(async (tenant, query, signal) =>
      search(tenant, query, signal),
    async (tenant, signal) => readComplaints(tenant, signal)),
  };
}

describe("registered agent tools", () => {
  it("exposes only explicitly registered tools and checks agent permissions", async () => {
    const { tools } = createRegistry();

    expect([...tools.keys()].sort()).toEqual([
      "execution.read_task_status",
      "knowledge.search_approved",
      "support.read_complaints",
    ]);
    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        tools,
        "response",
        "knowledge.search_approved",
        { query: "policy" },
        context,
      ),
    ).rejects.toMatchObject({ code: "TOOL_NOT_ALLOWED" });
    await expect(
      executeAgentTool(AGENT_REGISTRY, tools, "research", "shell.exec", {}, context),
    ).rejects.toMatchObject({ code: "UNKNOWN_TOOL" });
  });

  it("reads only tenant-scoped complaint sources and validates the tool result", async () => {
    const { readComplaints, tools } = createRegistry();
    const result = await executeAgentTool(
      AGENT_REGISTRY,
      tools,
      "research",
      "support.read_complaints",
      {},
      context,
    );

    expect(result).toEqual({
      available: true,
      reason: null,
      results: [
        {
          sourceId: complaintSourceId,
          excerpt: "Customer says delivery is late.",
          truncated: false,
        },
      ],
    });
    expect(readComplaints).toHaveBeenCalledWith(
      {
        userId: context.userId,
        workspaceId: context.workspaceId,
        executionId: context.executionId,
      },
      expect.any(AbortSignal),
    );
    expect(ComplaintReadOutputSchema.safeParse(result).success).toBe(true);
  });

  it("passes tenant scope to approved knowledge search and validates its result", async () => {
    const { search, tools } = createRegistry();

    const result = await executeAgentTool(
      AGENT_REGISTRY,
      tools,
      "research",
      "knowledge.search_approved",
      { query: "  policy  " },
      context,
    );

    expect(result).toEqual({
      available: true,
      reason: null,
      results: [
        { sourceId, excerpt: "Approved support policy.", truncated: false },
      ],
    });
    expect(search).toHaveBeenCalledWith(
      {
        userId: context.userId,
        workspaceId: context.workspaceId,
        executionId: context.executionId,
      },
      "policy",
      expect.any(AbortSignal),
    );
    expect(KnowledgeSearchOutputSchema.safeParse(result).success).toBe(true);
    expect(UuidSchema.safeParse(sourceId).success).toBe(true);
  });

  it("rejects invalid input, invalid output, and disabled agents", async () => {
    const { tools } = createRegistry();

    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        tools,
        "research",
        "knowledge.search_approved",
        { query: "" },
        context,
      ),
    ).rejects.toMatchObject({ code: "INVALID_TOOL_INPUT" });

    const invalidOutputTool: ToolDefinition = {
      id: "knowledge.search_approved",
      timeoutMs: 100,
      inputSchema: KnowledgeSearchInputSchema,
      outputSchema: KnowledgeSearchOutputSchema,
      async execute() {
        return { unexpected: true };
      },
    };
    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        new Map([[invalidOutputTool.id, invalidOutputTool]]),
        "research",
        invalidOutputTool.id,
        { query: "policy" },
        context,
      ),
    ).rejects.toMatchObject({ code: "INVALID_TOOL_OUTPUT" });

    const disabledAgent = AGENT_REGISTRY.get("research");
    if (!disabledAgent) throw new Error("Research agent test fixture is missing.");
    const disabledAgents = createAgentRegistry([
      { ...disabledAgent, status: "disabled" },
    ]);
    await expect(
      executeAgentTool(
        disabledAgents,
        tools,
        "research",
        "knowledge.search_approved",
        { query: "policy" },
        context,
      ),
    ).rejects.toMatchObject({ code: "DISABLED_AGENT" });
  });

  it("aborts a timed-out tool and does not grant open-network capability", async () => {
    const slowTool: ToolDefinition = {
      id: "knowledge.search_approved",
      timeoutMs: 5,
      inputSchema: KnowledgeSearchInputSchema,
      outputSchema: KnowledgeSearchOutputSchema,
      execute: () => new Promise<never>(() => {}),
    };
    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        new Map([[slowTool.id, slowTool]]),
        "research",
        slowTool.id,
        { query: "policy" },
        context,
      ),
    ).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
  });
});
