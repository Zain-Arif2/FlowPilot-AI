import {
  AgentExecutionStatusResponseSchema,
  type AgentExecutionStatusResponse,
} from "@flowpilot/shared";
import type { AgentRepository } from "@flowpilot/db/repositories";
import type { TenantContext } from "@flowpilot/db/tenant-transaction";
import type { AgentExecutionService } from "../../services/contracts.js";

type PersistedAgentExecution = NonNullable<
  Awaited<ReturnType<AgentRepository["findById"]>>
>;
type QueuedAgentExecution = Awaited<ReturnType<AgentRepository["createQueued"]>>;

function toQueuedResponse(
  execution: QueuedAgentExecution,
): AgentExecutionStatusResponse {
  return AgentExecutionStatusResponseSchema.parse({
    id: execution.id,
    workspaceId: execution.workspaceId,
    goal: execution.goal,
    plan: null,
    status: execution.status,
    errorCode: execution.errorCode,
    createdAt: execution.createdAt.toISOString(),
    updatedAt: execution.updatedAt.toISOString(),
    tasks: [],
  });
}

function toStatusResponse(
  execution: PersistedAgentExecution,
): AgentExecutionStatusResponse {
  return AgentExecutionStatusResponseSchema.parse({
    id: execution.id,
    workspaceId: execution.workspaceId,
    goal: execution.goal,
    plan: execution.tasks.length === 0 ? null : execution.plan,
    status: execution.status,
    errorCode: execution.errorCode,
    createdAt: execution.createdAt.toISOString(),
    updatedAt: execution.updatedAt.toISOString(),
    tasks: execution.tasks.map((task) => ({
      id: task.id,
      executionId: task.executionId,
      workspaceId: task.workspaceId,
      agentId: task.agentId,
      input: task.input,
      status: task.status,
      output: task.output,
      errorCode: task.errorCode,
      failureReason: task.failureReason,
      retryCount: task.retryCount,
      dependencyIds: task.dependencies.map((dependency) => dependency.dependsOnTaskId),
    })),
  });
}

export function createAgentExecutionService(
  repository: Pick<AgentRepository, "createQueued" | "findById">,
): AgentExecutionService {
  return {
    async create(userId, workspaceId, goal) {
      const context: TenantContext = { userId, workspaceId };
      return toQueuedResponse(await repository.createQueued(context, goal));
    },

    async get(userId, workspaceId, executionId) {
      const context: TenantContext = { userId, workspaceId };
      const execution = await repository.findById(context, executionId);
      return execution ? toStatusResponse(execution) : null;
    },
  };
}
