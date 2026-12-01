import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { createAgentRepository } from "../src/repositories/agent.repository.js";

const nonProductionConfirmation =
  "I_CONFIRM_THESE_ARE_DISPOSABLE_NON_PRODUCTION_SERVICES";
const databaseUrl = process.env.FLOWPILOT_TEST_DATABASE_URL;
const migrationUrl = process.env.FLOWPILOT_TEST_MIGRATION_URL;
if (
  process.env.FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION !== nonProductionConfirmation ||
  !databaseUrl ||
  !migrationUrl
) {
  throw new Error(
    `Agent isolation integration tests require FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION=${nonProductionConfirmation}, FLOWPILOT_TEST_DATABASE_URL, FLOWPILOT_TEST_MIGRATION_URL, and applied migrations.`,
  );
}

function approvedDevHostname(connectionString: string): string {
  const hostname = new URL(connectionString).hostname.toLowerCase();
  if (!hostname.startsWith("ep-mute-rain-") || !hostname.endsWith(".neon.tech")) {
    throw new Error(
      "Agent isolation integration tests may only use the approved ep-mute-rain Neon dev host.",
    );
  }
  return hostname;
}

approvedDevHostname(databaseUrl);
approvedDevHostname(migrationUrl);

const databaseClient = new PrismaClient({
  datasources: { db: { url: databaseUrl } },
});
const migrationClient = new PrismaClient({
  datasources: { db: { url: migrationUrl } },
});
const ownerId = randomUUID();
const otherUserId = randomUUID();
const workspaceOneId = randomUUID();
const workspaceTwoId = randomUUID();
const executionOneId = randomUUID();
const executionTwoId = randomUUID();
const taskOneId = randomUUID();
const taskTwoId = randomUUID();

beforeAll(async () => {
  await migrationClient.user.createMany({
    data: [
      {
        id: ownerId,
        email: `${ownerId}@integration.invalid`,
        passwordHash: "test-only-hash",
      },
      {
        id: otherUserId,
        email: `${otherUserId}@integration.invalid`,
        passwordHash: "test-only-hash",
      },
    ],
  });
  await migrationClient.workspace.createMany({
    data: [
      { id: workspaceOneId, ownerId, name: "Agent isolation one" },
      { id: workspaceTwoId, ownerId, name: "Agent isolation two" },
    ],
  });
  await migrationClient.workspaceMember.createMany({
    data: [
      { workspaceId: workspaceOneId, userId: ownerId, role: "admin" },
      { workspaceId: workspaceTwoId, userId: ownerId, role: "admin" },
    ],
  });
  await migrationClient.agentExecution.createMany({
    data: [
      {
        id: executionOneId,
        workspaceId: workspaceOneId,
        createdById: ownerId,
        goal: "First workspace goal.",
        plan: { tasks: [] },
      },
      {
        id: executionTwoId,
        workspaceId: workspaceTwoId,
        createdById: ownerId,
        goal: "Second workspace goal.",
        plan: { tasks: [] },
      },
    ],
  });
  await migrationClient.agentTask.createMany({
    data: [
      {
        id: taskOneId,
        workspaceId: workspaceOneId,
        executionId: executionOneId,
        agentId: "research",
        input: { goal: "First workspace goal." },
      },
      {
        id: taskTwoId,
        workspaceId: workspaceTwoId,
        executionId: executionTwoId,
        agentId: "research",
        input: { goal: "Second workspace goal." },
      },
    ],
  });
});

afterAll(async () => {
  await migrationClient.workspace.deleteMany({
    where: { id: { in: [workspaceOneId, workspaceTwoId] } },
  });
  await migrationClient.user.deleteMany({
    where: { id: { in: [ownerId, otherUserId] } },
  });
  await migrationClient.$disconnect();
  await databaseClient.$disconnect();
});

describe("PostgreSQL agent isolation", () => {
  it("scopes agent execution reads to the verified workspace", async () => {
    const repository = createAgentRepository(databaseClient);

    await expect(
      repository.findById(
        { userId: ownerId, workspaceId: workspaceOneId },
        executionOneId,
      ),
    ).resolves.toMatchObject({ id: executionOneId });
    await expect(
      repository.findById(
        { userId: ownerId, workspaceId: workspaceOneId },
        executionTwoId,
      ),
    ).resolves.toBeNull();
  });

  it("rejects foreign owners and cross-workspace task dependencies", async () => {
    const repository = createAgentRepository(databaseClient);

    await expect(
      repository.findById(
        { userId: otherUserId, workspaceId: workspaceOneId },
        executionOneId,
      ),
    ).rejects.toThrow("cannot access this workspace");

    await expect(
      migrationClient.agentTaskDependency.create({
        data: {
          workspaceId: workspaceOneId,
          executionId: executionOneId,
          taskId: taskOneId,
          dependsOnTaskId: taskTwoId,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("accepts AI calls 1 through 12 and rejects call 13", async () => {
    const limit = 12;
    await migrationClient.agentExecution.update({
      where: { id: executionOneId },
      data: { status: "running", aiCallCount: 0 },
    });
    const repository = createAgentRepository(databaseClient);
    const context = { userId: ownerId, workspaceId: workspaceOneId };

    for (let callNumber = 1; callNumber <= limit; callNumber += 1) {
      await expect(
        repository.recordAiCall(context, executionOneId, limit),
      ).resolves.toBe(true);
    }

    await expect(
      repository.recordAiCall(context, executionOneId, limit),
    ).resolves.toBe(false);
    await expect(
      migrationClient.agentExecution.findUniqueOrThrow({
        where: { id: executionOneId },
        select: { aiCallCount: true },
      }),
    ).resolves.toEqual({ aiCallCount: limit });
  });
});
