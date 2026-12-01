import { describe, expect, it } from "vitest";
import {
  AgentDefinitionSchema,
  AGENT_LIMITS,
  AgentTaskHandoffSchema,
  AgentPlanSchema,
  AgentPlanValidationError,
  ReportingOutputSchema,
  validateAgentPlan,
} from "../src/index.js";

const registry = [
  { id: "research", status: "enabled" },
  { id: "response", status: "enabled" },
  { id: "reporting", status: "disabled" },
] as const;

describe("agent contracts", () => {
  it("validates registered agent definitions and rejects disabled agents", () => {
    expect(
      AgentDefinitionSchema.parse({
        id: "research",
        name: "Research",
        role: "research",
        instructions: "Use approved knowledge only.",
        allowedToolIds: ["support.read_analysis_sources"],
        status: "enabled",
      }).id,
    ).toBe("research");
  });

  it("rejects malformed, unknown-agent, and disabled-agent plans", () => {
    expect(() => validateAgentPlan({ tasks: [] }, registry)).toThrow(
      AgentPlanValidationError,
    );
    expect(() =>
      validateAgentPlan(
        { tasks: [{ key: "research", agentId: "research", dependsOn: [] }] },
        [],
      ),
    ).toThrowError(new AgentPlanValidationError("UNKNOWN_AGENT"));
    expect(() =>
      validateAgentPlan(
        { tasks: [{ key: "report", agentId: "reporting", dependsOn: [] }] },
        registry,
      ),
    ).toThrowError(new AgentPlanValidationError("DISABLED_AGENT"));
  });

  it("rejects duplicate keys, missing dependencies, cycles, and excessive depth", () => {
    expect(() =>
      validateAgentPlan(
        {
          tasks: [
            { key: "research", agentId: "research", dependsOn: [] },
            { key: "research", agentId: "research", dependsOn: [] },
          ],
        },
        registry,
      ),
    ).toThrowError(new AgentPlanValidationError("DUPLICATE_TASK"));
    expect(() =>
      validateAgentPlan(
        {
          tasks: [{ key: "response", agentId: "response", dependsOn: ["missing"] }],
        },
        registry,
      ),
    ).toThrowError(new AgentPlanValidationError("MISSING_DEPENDENCY"));
    expect(() =>
      validateAgentPlan(
        {
          tasks: [
            { key: "research", agentId: "research", dependsOn: ["response"] },
            { key: "response", agentId: "response", dependsOn: ["research"] },
          ],
        },
        registry,
      ),
    ).toThrowError(new AgentPlanValidationError("CYCLIC_DEPENDENCY"));
    expect(() =>
      validateAgentPlan(
        {
          tasks: [
            { key: "one", agentId: "research", dependsOn: [] },
            { key: "two", agentId: "response", dependsOn: ["one"] },
            { key: "three", agentId: "research", dependsOn: ["two"] },
            { key: "four", agentId: "response", dependsOn: ["three"] },
          ],
        },
        registry,
      ),
    ).toThrowError(new AgentPlanValidationError("PLAN_TOO_DEEP"));
  });

  it("rejects plans larger than the configured finite task budget", () => {
    const tasks = Array.from({ length: AGENT_LIMITS.maxPlanTasks + 1 }, (_, index) => ({
      key: `task-${index}`,
      agentId: "research" as const,
      dependsOn: [],
    }));
    expect(AgentPlanSchema.safeParse({ tasks }).success).toBe(false);
    expect(AGENT_LIMITS).toMatchObject({
      maxPlanTasks: 4,
      maxDependencyDepth: 3,
      maxRetriesPerTask: 1,
      maxAiCallsPerExecution: 12,
    });
  });

  it("accepts a bounded dependency plan and validates task output schemas", () => {
    const plan = validateAgentPlan(
      {
        tasks: [
          { key: "draft", agentId: "response", dependsOn: ["research"] },
          { key: "research", agentId: "research", dependsOn: [] },
        ],
      },
      registry,
    );
    expect(AgentPlanSchema.parse(plan).tasks).toHaveLength(2);
    expect(
      ReportingOutputSchema.safeParse({
        summary: "One task failed.",
        incompleteTaskIds: [],
        failedTaskIds: [],
        missingKnowledge: false,
        providerResponse: "unvalidated",
      }).success,
    ).toBe(false);
  });

  it("rejects malformed or missing persisted handoff outputs", () => {
    const handoff = {
      id: "00000000-0000-4000-8000-000000000001",
      executionId: "00000000-0000-4000-8000-000000000002",
      workspaceId: "00000000-0000-4000-8000-000000000003",
      agentId: "research",
      input: { goal: "Summarize the approved policy." },
      status: "succeeded",
      errorCode: null,
      retryCount: 0,
      dependencyIds: [],
    };

    expect(AgentTaskHandoffSchema.safeParse({ ...handoff, output: {} }).success).toBe(
      false,
    );
    expect(AgentTaskHandoffSchema.safeParse(handoff).success).toBe(false);
  });
});
