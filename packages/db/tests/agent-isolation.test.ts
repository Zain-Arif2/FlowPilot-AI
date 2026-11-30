import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createAgentRepository } from "../src/repositories/agent.repository.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const otherWorkspaceId = "00000000-0000-4000-8000-000000000012";
const executionId = "00000000-0000-4000-8000-000000000021";

function createRepository() {
  const transaction = {
    $executeRaw: vi.fn(async () => 1),
    workspaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { workspaceId: string; userId: string } }) =>
        where.workspaceId === workspaceId && where.userId === userId
          ? { id: workspaceId, role: "admin" as const }
          : null,
      ),
      findUnique: vi.fn(async () => ({ id: workspaceId, role: "admin" as const })),
    },
    workspace: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; ownerId: string } }) =>
        where.id === workspaceId && where.ownerId === userId
          ? { id: workspaceId }
          : null,
      ),
    },
    agentExecution: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; workspaceId: string } }) =>
          where.id === executionId && where.workspaceId === workspaceId
            ? {
                id: executionId,
                workspaceId,
                createdById: userId,
                goal: "Summarize customer feedback.",
                plan: { tasks: [] },
                status: "queued",
                errorCode: null,
                aiCallCount: 0,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
                tasks: [],
              }
            : null,
      ),
    },
  };
  const client = {
    $transaction: vi.fn(
      async <T>(operation: (value: typeof transaction) => Promise<T>) =>
        operation(transaction),
    ),
  };
  return {
    repository: createAgentRepository(client as unknown as PrismaClient),
    transaction,
  };
}

describe("agent repository workspace isolation", () => {
  it("scopes execution reads and denies another workspace's execution", async () => {
    const { repository, transaction } = createRepository();

    await expect(
      repository.findById({ userId, workspaceId: otherWorkspaceId }, executionId),
    ).rejects.toThrow("cannot access this workspace");

    expect(transaction.agentExecution.findFirst).not.toHaveBeenCalled();
    expect(transaction.workspaceMember.findFirst).toHaveBeenCalledWith({
      where: { workspaceId: otherWorkspaceId, userId },
      select: { id: true },
    });
  });

  it("returns no record when the execution is outside the authorized workspace", async () => {
    const { repository, transaction } = createRepository();

    const result = await repository.findById({ userId, workspaceId }, executionId);

    expect(result?.id).toBe(executionId);
    expect(transaction.agentExecution.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: executionId, workspaceId },
      }),
    );
  });
});
