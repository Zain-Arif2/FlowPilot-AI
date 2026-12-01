import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { AgentPlan } from "@flowpilot/shared";
import type { TenantContext } from "../tenant-transaction.js";
import { withTenantTransaction } from "../tenant-transaction.js";

const EXECUTION_WITH_TASKS = {
  tasks: {
    include: {
      dependencies: { select: { dependsOnTaskId: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

function toPlanJson(plan: AgentPlan): Prisma.InputJsonObject {
  return {
    tasks: plan.tasks.map((task) => ({
      key: task.key,
      agentId: task.agentId,
      dependsOn: task.dependsOn,
    })),
  };
}

export function createAgentRepository(client: PrismaClient) {
  return {
    createQueued(context: TenantContext, goal: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        const execution = await transaction.agentExecution.create({
          data: {
            workspaceId: context.workspaceId,
            createdById: context.userId,
            goal,
            plan: { tasks: [] },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            eventKey: `agent.start:${execution.id}:${randomUUID()}`,
            eventType: "agent.start",
            aggregateId: execution.id,
            payload: {
              workspaceId: context.workspaceId,
              userId: context.userId,
              aggregateId: execution.id,
            },
          },
        });
        return execution;
      });
    },

    findById(context: TenantContext, executionId: string) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentExecution.findFirst({
          where: { id: executionId, workspaceId: context.workspaceId },
          include: EXECUTION_WITH_TASKS,
        }),
      );
    },

    claimExecution(context: TenantContext, executionId: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        const updated = await transaction.agentExecution.updateMany({
          where: {
            id: executionId,
            workspaceId: context.workspaceId,
            status: "queued",
          },
          data: { status: "running", errorCode: null },
        });
        if (updated.count === 1) return true;
        const current = await transaction.agentExecution.findFirst({
          where: { id: executionId, workspaceId: context.workspaceId },
          select: { status: true },
        });
        return current?.status === "running";
      });
    },

    savePlanAndTasks(context: TenantContext, executionId: string, plan: AgentPlan) {
      return withTenantTransaction(client, context, async (transaction) => {
        const existing = await transaction.agentExecution.findFirst({
          where: { id: executionId, workspaceId: context.workspaceId },
          include: { tasks: { select: { id: true } } },
        });
        if (!existing) return null;
        if (existing.tasks.length > 0) {
          return transaction.agentExecution.findFirst({
            where: { id: executionId, workspaceId: context.workspaceId },
            include: EXECUTION_WITH_TASKS,
          });
        }

        const idsByKey = new Map(plan.tasks.map((task) => [task.key, randomUUID()]));
        await transaction.agentTask.createMany({
          data: plan.tasks.map((task) => ({
            id: idsByKey.get(task.key) ?? randomUUID(),
            workspaceId: context.workspaceId,
            executionId,
            agentId: task.agentId,
            input: { goal: existing.goal },
          })),
        });
        const dependencies = plan.tasks.flatMap((task) =>
          task.dependsOn.map((dependencyKey) => {
            const taskId = idsByKey.get(task.key);
            const dependsOnTaskId = idsByKey.get(dependencyKey);
            if (!taskId || !dependsOnTaskId) {
              throw new Error("Validated agent plan dependency was not mapped.");
            }
            return {
              workspaceId: context.workspaceId,
              executionId,
              taskId,
              dependsOnTaskId,
            };
          }),
        );
        if (dependencies.length > 0) {
          await transaction.agentTaskDependency.createMany({
            data: dependencies,
          });
        }
        await transaction.agentExecution.update({
          where: {
            workspaceId_id: { workspaceId: context.workspaceId, id: executionId },
          },
          data: { plan: toPlanJson(plan), status: "running" },
        });
        return transaction.agentExecution.findFirst({
          where: { id: executionId, workspaceId: context.workspaceId },
          include: EXECUTION_WITH_TASKS,
        });
      });
    },

    markTaskRunning(context: TenantContext, executionId: string, taskId: string) {
      return withTenantTransaction(client, context, async (transaction) => {
        const result = await transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: { in: ["pending", "ready", "running"] },
          },
          data: { status: "running", errorCode: null },
        });
        return result.count === 1;
      });
    },

    updateTaskInput(
      context: TenantContext,
      executionId: string,
      taskId: string,
      input: Prisma.InputJsonValue,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: "running",
          },
          data: { input },
        }),
      );
    },

    saveTaskCheckpoint(
      context: TenantContext,
      executionId: string,
      taskId: string,
      checkpoint: Prisma.InputJsonValue,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: "running",
          },
          data: { checkpoint },
        }),
      );
    },

    markTaskSucceeded(
      context: TenantContext,
      executionId: string,
      taskId: string,
      output: Prisma.InputJsonValue,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: "running",
          },
          data: {
            status: "succeeded",
            output,
            checkpoint: Prisma.DbNull,
            errorCode: null,
            failureReason: null,
            failureDetails: Prisma.DbNull,
          },
        }),
      );
    },

    markTaskRetry(
      context: TenantContext,
      executionId: string,
      taskId: string,
      failureReason: string,
      failureDetails: Prisma.InputJsonValue,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: "running",
            retryCount: { lt: 1 },
          },
          data: {
            status: "pending",
            retryCount: { increment: 1 },
            failureReason,
            failureDetails,
          },
        }),
      );
    },

    markTaskFailed(
      context: TenantContext,
      executionId: string,
      taskId: string,
      errorCode: string,
      failureReason: string,
      failureDetails: Prisma.InputJsonValue,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
          },
          data: { status: "failed", errorCode, failureReason, failureDetails },
        }),
      );
    },

    markTaskBlocked(context: TenantContext, executionId: string, taskId: string) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentTask.updateMany({
          where: {
            id: taskId,
            executionId,
            workspaceId: context.workspaceId,
            status: { in: ["pending", "ready"] },
          },
          data: { status: "blocked", errorCode: "DEPENDENCY_FAILED" },
        }),
      );
    },

    recordAiCall(context: TenantContext, executionId: string, limit: number) {
      return withTenantTransaction(client, context, async (transaction) => {
        const result = await transaction.agentExecution.updateMany({
          where: {
            id: executionId,
            workspaceId: context.workspaceId,
            status: "running",
            aiCallCount: { lt: limit },
          },
          data: { aiCallCount: { increment: 1 } },
        });
        return result.count === 1;
      });
    },

    finishExecution(
      context: TenantContext,
      executionId: string,
      status: "succeeded" | "partial" | "failed",
      errorCode: string | null,
    ) {
      return withTenantTransaction(client, context, (transaction) =>
        transaction.agentExecution.updateMany({
          where: {
            id: executionId,
            workspaceId: context.workspaceId,
            status: "running",
          },
          data: { status, errorCode },
        }),
      );
    },
  };
}

export type AgentRepository = ReturnType<typeof createAgentRepository>;
