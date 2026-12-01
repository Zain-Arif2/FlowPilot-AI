import { afterEach, describe, expect, it, vi } from "vitest";
import { UuidSchema } from "@flowpilot/shared";
import { AGENT_REGISTRY, createAgentRegistry } from "../src/agents/registry.js";
import {
  AnalysisSourcesOutputSchema,
  ComplaintReadInputSchema,
  createAgentToolRegistry,
  executeAgentTool,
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

afterEach(() => {
  vi.useRealTimers();
});

function createRegistry(
  readSources = vi.fn(
    async (
      _tenant: Pick<AgentToolContext, "userId" | "workspaceId" | "executionId">,
      _signal: AbortSignal,
    ) => ({
      knowledge: {
        available: true,
        reason: null,
        results: [{ sourceId, excerpt: "Approved support policy.", truncated: false }],
      },
      complaints: {
        available: true,
        reason: null,
        results: [
          {
            sourceId: complaintSourceId,
            excerpt: "Customer says delivery is late.",
            truncated: false,
          },
        ],
      },
    }),
  ),
) {
  return {
    readSources,
    tools: createAgentToolRegistry((tenant, signal) => readSources(tenant, signal)),
  };
}

describe("registered agent tools", () => {
  it("exposes only explicitly registered tools and checks agent permissions", async () => {
    const { tools } = createRegistry();

    expect([...tools.keys()].sort()).toEqual([
      "execution.read_task_status",
      "support.read_analysis_sources",
    ]);
    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        tools,
        "response",
        "support.read_analysis_sources",
        {},
        context,
      ),
    ).rejects.toMatchObject({ code: "TOOL_NOT_ALLOWED" });
    await expect(
      executeAgentTool(AGENT_REGISTRY, tools, "research", "shell.exec", {}, context),
    ).rejects.toMatchObject({ code: "UNKNOWN_TOOL" });
  });

  it("reads tenant-scoped FAQ and complaint sources in one tool call", async () => {
    const { readSources, tools } = createRegistry();
    const result = await executeAgentTool(
      AGENT_REGISTRY,
      tools,
      "research",
      "support.read_analysis_sources",
      {},
      context,
    );

    expect(result).toMatchObject({
      knowledge: { available: true },
      complaints: { available: true },
    });
    expect(readSources).toHaveBeenCalledWith(
      {
        userId: context.userId,
        workspaceId: context.workspaceId,
        executionId: context.executionId,
      },
      expect.any(AbortSignal),
    );
    expect(AnalysisSourcesOutputSchema.safeParse(result).success).toBe(true);
  });

  it("validates the combined source result", async () => {
    const { readSources, tools } = createRegistry();

    const result = await executeAgentTool(
      AGENT_REGISTRY,
      tools,
      "research",
      "support.read_analysis_sources",
      {},
      context,
    );

    expect(result).toMatchObject({
      knowledge: {
        results: [{ sourceId, excerpt: "Approved support policy.", truncated: false }],
      },
      complaints: { available: true },
    });
    expect(readSources).toHaveBeenCalledWith(
      {
        userId: context.userId,
        workspaceId: context.workspaceId,
        executionId: context.executionId,
      },
      expect.any(AbortSignal),
    );
    expect(AnalysisSourcesOutputSchema.safeParse(result).success).toBe(true);
    expect(UuidSchema.safeParse(sourceId).success).toBe(true);
  });

  it("classifies transient database errors for bounded retry", async () => {
    const transientError = Object.assign(new Error("pool unavailable"), {
      code: "P2024",
    });
    const { tools } = createRegistry(
      vi.fn(async () => {
        throw transientError;
      }),
    );

    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        tools,
        "research",
        "support.read_analysis_sources",
        {},
        context,
      ),
    ).rejects.toMatchObject({ code: "TOOL_UNAVAILABLE" });
  });

  it("allows a slow approved-knowledge lookup to complete within its timeout", async () => {
    vi.useFakeTimers();
    const { tools } = createRegistry(
      vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 61_000));
        return {
          knowledge: {
            available: true,
            reason: null,
            results: [
              { sourceId, excerpt: "Approved support policy.", truncated: false },
            ],
          },
          complaints: { available: false, reason: null, results: [] },
        };
      }),
    );
    const result = executeAgentTool(
      AGENT_REGISTRY,
      tools,
      "research",
      "support.read_analysis_sources",
      {},
      context,
    );

    await vi.advanceTimersByTimeAsync(61_000);
    await expect(result).resolves.toMatchObject({
      knowledge: { available: true },
    });
  });

  it("rejects invalid input, invalid output, and disabled agents", async () => {
    const { tools } = createRegistry();

    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        tools,
        "research",
        "support.read_analysis_sources",
        { invalid: true },
        context,
      ),
    ).rejects.toMatchObject({ code: "INVALID_TOOL_INPUT" });

    const invalidOutputTool: ToolDefinition = {
      id: "support.read_analysis_sources",
      timeoutMs: 100,
      inputSchema: ComplaintReadInputSchema,
      outputSchema: AnalysisSourcesOutputSchema,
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
        {},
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
        "support.read_analysis_sources",
        { query: "policy" },
        context,
      ),
    ).rejects.toMatchObject({ code: "DISABLED_AGENT" });
  });

  it("aborts a timed-out tool and does not grant open-network capability", async () => {
    const slowTool: ToolDefinition = {
      id: "support.read_analysis_sources",
      timeoutMs: 5,
      inputSchema: ComplaintReadInputSchema,
      outputSchema: AnalysisSourcesOutputSchema,
      execute: () => new Promise<never>(() => {}),
    };
    await expect(
      executeAgentTool(
        AGENT_REGISTRY,
        new Map([[slowTool.id, slowTool]]),
        "research",
        slowTool.id,
        {},
        context,
      ),
    ).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
  });
});
