import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/client.js";
import {
  createSupportAnalysisRepository,
  SupportAnalysisSourceError,
} from "../src/repositories/support-analysis.repository.js";
import { TenantAccessError } from "../src/tenant-transaction.js";

const confirmation = "I_CONFIRM_THESE_ARE_DISPOSABLE_NON_PRODUCTION_SERVICES";
if (process.env.FLOWPILOT_TEST_CONFIRM_NON_PRODUCTION !== confirmation) {
  throw new Error(
    "Set the existing non-production confirmation sentinel before running this database integration test.",
  );
}

for (const name of ["DATABASE_URL", "MIGRATION_URL"] as const) {
  const value = process.env[name];
  if (!value)
    throw new Error(`${name} is required for support analysis integration tests.`);
  if (new URL(value).hostname.endsWith(".neon.tech") === false) {
    throw new Error(`${name} must point to the confirmed Neon dev endpoint.`);
  }
}

const migrationUrl = process.env.MIGRATION_URL;
if (!migrationUrl)
  throw new Error("MIGRATION_URL is required for integration cleanup.");

const migrationClient = new PrismaClient({
  datasources: { db: { url: migrationUrl } },
});
const firstUserId = randomUUID();
const secondUserId = randomUUID();
const firstWorkspaceId = randomUUID();
const secondWorkspaceId = randomUUID();
const complaintDocumentId = randomUUID();
const faqDocumentId = randomUUID();
const foreignDocumentId = randomUUID();
const repository = createSupportAnalysisRepository(prisma);

async function countOutboxForWorkspace(workspaceId: string): Promise<number> {
  const executions = await migrationClient.agentExecution.findMany({
    where: { workspaceId },
    select: { id: true },
  });
  return migrationClient.outboxEvent.count({
    where: {
      aggregateId: { in: executions.map((execution) => execution.id) },
      eventType: "agent.start",
    },
  });
}

beforeAll(async () => {
  await migrationClient.user.createMany({
    data: [
      {
        id: firstUserId,
        email: `${firstUserId}@integration.invalid`,
        passwordHash: "integration-only",
      },
      {
        id: secondUserId,
        email: `${secondUserId}@integration.invalid`,
        passwordHash: "integration-only",
      },
    ],
  });
  await migrationClient.workspace.createMany({
    data: [
      { id: firstWorkspaceId, ownerId: firstUserId, name: "Analysis integration one" },
      {
        id: secondWorkspaceId,
        ownerId: secondUserId,
        name: "Analysis integration two",
      },
    ],
  });
  await migrationClient.workspaceMember.createMany({
    data: [
      { workspaceId: firstWorkspaceId, userId: firstUserId, role: "admin" },
      { workspaceId: secondWorkspaceId, userId: secondUserId, role: "admin" },
    ],
  });
  await migrationClient.document.createMany({
    data: [
      {
        id: complaintDocumentId,
        workspaceId: firstWorkspaceId,
        uploadedById: firstUserId,
        uploadedByUserId: firstUserId,
        originalName: "synthetic-complaint.txt",
        mediaType: "txt",
        byteSize: 1,
        sourcePublicId: `integration/${complaintDocumentId}/source.txt`,
        sourceResourceType: "raw",
        sourceDeliveryType: "authenticated",
        sourceFormat: "txt",
        textPublicId: `integration/${complaintDocumentId}/text.txt`,
        textResourceType: "raw",
        textDeliveryType: "authenticated",
        textFormat: "txt",
        checksum: "integration-only",
        textCharacterCount: 1,
        status: "ready",
      },
      {
        id: faqDocumentId,
        workspaceId: firstWorkspaceId,
        uploadedById: firstUserId,
        uploadedByUserId: firstUserId,
        originalName: "synthetic-faq.txt",
        mediaType: "txt",
        byteSize: 1,
        sourcePublicId: `integration/${faqDocumentId}/source.txt`,
        sourceResourceType: "raw",
        sourceDeliveryType: "authenticated",
        sourceFormat: "txt",
        textPublicId: `integration/${faqDocumentId}/text.txt`,
        textResourceType: "raw",
        textDeliveryType: "authenticated",
        textFormat: "txt",
        checksum: "integration-only",
        textCharacterCount: 1,
        status: "ready",
      },
      {
        id: foreignDocumentId,
        workspaceId: secondWorkspaceId,
        uploadedById: secondUserId,
        uploadedByUserId: secondUserId,
        originalName: "foreign-complaint.txt",
        mediaType: "txt",
        byteSize: 1,
        sourcePublicId: `integration/${foreignDocumentId}/source.txt`,
        sourceResourceType: "raw",
        sourceDeliveryType: "authenticated",
        sourceFormat: "txt",
        textPublicId: `integration/${foreignDocumentId}/text.txt`,
        textResourceType: "raw",
        textDeliveryType: "authenticated",
        textFormat: "txt",
        checksum: "integration-only",
        textCharacterCount: 1,
        status: "ready",
      },
    ],
  });
});

afterAll(async () => {
  const executions = await migrationClient.agentExecution.findMany({
    where: { workspaceId: { in: [firstWorkspaceId, secondWorkspaceId] } },
    select: { id: true },
  });
  const executionIds = executions.map((execution) => execution.id);
  if (executionIds.length > 0) {
    await migrationClient.outboxEvent.deleteMany({
      where: { aggregateId: { in: executionIds } },
    });
  }
  await migrationClient.workspace.deleteMany({
    where: { id: { in: [firstWorkspaceId, secondWorkspaceId] } },
  });
  await migrationClient.user.deleteMany({
    where: { id: { in: [firstUserId, secondUserId] } },
  });
  await migrationClient.$disconnect();
  await prisma.$disconnect();
});

describe("Neon support analysis writes and workspace isolation", () => {
  it("creates agent execution, analysis, sources, and outbox within one workspace", async () => {
    const created = await repository.createQueued(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      {
        goal: "Use the synthetic FAQ to review the synthetic complaint.",
        complaintDocumentIds: [complaintDocumentId],
        faqDocumentId,
      },
    );

    expect(created.workspaceId).toBe(firstWorkspaceId);
    expect(created.sources).toHaveLength(2);
    expect(created.sources.map((source) => source.role).sort()).toEqual([
      "complaint",
      "faq",
    ]);
    expect(
      created.sources.every(
        (source) =>
          source.workspaceId === firstWorkspaceId && source.analysisId === created.id,
      ),
    ).toBe(true);
    const textReferences = await repository.findAnalysisTextReferences(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      created.agentExecutionId,
    );
    expect(textReferences.map((source) => source.role).sort()).toEqual([
      "complaint",
      "faq",
    ]);

    const persistedOutbox = await migrationClient.outboxEvent.findFirst({
      where: {
        aggregateId: created.agentExecutionId,
        eventType: "agent.start",
      },
    });
    expect(persistedOutbox).not.toBeNull();
  });

  it("denies foreign workspace sources and does not create partial records", async () => {
    const before = {
      executions: await migrationClient.agentExecution.count({
        where: { workspaceId: firstWorkspaceId },
      }),
      analyses: await migrationClient.supportAnalysis.count({
        where: { workspaceId: firstWorkspaceId },
      }),
      outbox: await countOutboxForWorkspace(firstWorkspaceId),
    };

    await expect(
      repository.createQueued(
        { userId: firstUserId, workspaceId: firstWorkspaceId },
        {
          goal: "Attempt to use a document from another workspace.",
          complaintDocumentIds: [foreignDocumentId],
          faqDocumentId,
        },
      ),
    ).rejects.toBeInstanceOf(SupportAnalysisSourceError);

    await expect(
      repository.list({ userId: firstUserId, workspaceId: secondWorkspaceId }),
    ).rejects.toBeInstanceOf(TenantAccessError);
    expect(
      await repository.findById(
        { userId: secondUserId, workspaceId: secondWorkspaceId },
        (
          await migrationClient.supportAnalysis.findFirstOrThrow({
            where: { workspaceId: firstWorkspaceId },
            select: { id: true },
          })
        ).id,
      ),
    ).toBeNull();

    expect(
      await migrationClient.agentExecution.count({
        where: { workspaceId: firstWorkspaceId },
      }),
    ).toBe(before.executions);
    expect(
      await migrationClient.supportAnalysis.count({
        where: { workspaceId: firstWorkspaceId },
      }),
    ).toBe(before.analyses);
    expect(await countOutboxForWorkspace(firstWorkspaceId)).toBe(before.outbox);
  });

  it("retries failed work and dependent tasks without resetting successful prerequisites", async () => {
    const queued = await repository.createQueued(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      {
        goal: "Resume the synthetic complaint analysis.",
        complaintDocumentIds: [complaintDocumentId],
        faqDocumentId,
      },
    );
    const researchId = randomUUID();
    const responseId = randomUUID();
    const reportingId = randomUUID();
    await migrationClient.agentTask.createMany({
      data: [
        {
          id: researchId,
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          agentId: "research",
          input: { goal: "Research" },
          output: {
            findings: [],
            complaintFindings: [],
            missingKnowledge: false,
            warnings: [],
          },
          status: "succeeded",
        },
        {
          id: responseId,
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          agentId: "response",
          input: { goal: "Respond" },
          status: "failed",
          errorCode: "PROVIDER_UNAVAILABLE",
        },
        {
          id: reportingId,
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          agentId: "reporting",
          input: { goal: "Report" },
          output: {
            summary: "Previous incomplete state.",
            failedTaskIds: [responseId],
            incompleteTaskIds: [],
            missingKnowledge: false,
          },
          status: "succeeded",
        },
      ],
    });
    await migrationClient.agentTaskDependency.createMany({
      data: [
        {
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          taskId: responseId,
          dependsOnTaskId: researchId,
        },
        {
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          taskId: reportingId,
          dependsOnTaskId: researchId,
        },
        {
          workspaceId: firstWorkspaceId,
          executionId: queued.agentExecutionId,
          taskId: reportingId,
          dependsOnTaskId: responseId,
        },
      ],
    });
    await migrationClient.agentExecution.update({
      where: {
        workspaceId_id: {
          workspaceId: firstWorkspaceId,
          id: queued.agentExecutionId,
        },
      },
      data: { status: "partial" },
    });
    await migrationClient.supportAnalysis.update({
      where: {
        workspaceId_id: { workspaceId: firstWorkspaceId, id: queued.id },
      },
      data: { status: "partial" },
    });

    const retried = await repository.retryFailed(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      queued.id,
    );

    expect(retried?.status).toBe("queued");
    const statuses = new Map(
      retried?.agentExecution.tasks.map(({ id, status }) => [id, status]),
    );
    expect(statuses.get(researchId)).toBe("succeeded");
    expect(statuses.get(responseId)).toBe("pending");
    expect(statuses.get(reportingId)).toBe("pending");
  });

  it("retries a planning failure when no tasks were persisted", async () => {
    const queued = await repository.createQueued(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      {
        goal: "Retry planning for the synthetic complaint.",
        complaintDocumentIds: [complaintDocumentId],
        faqDocumentId,
      },
    );
    const outboxBefore = await countOutboxForWorkspace(firstWorkspaceId);
    await migrationClient.agentExecution.update({
      where: {
        workspaceId_id: {
          workspaceId: firstWorkspaceId,
          id: queued.agentExecutionId,
        },
      },
      data: { status: "failed", errorCode: "PROVIDER_UNAVAILABLE" },
    });
    await migrationClient.supportAnalysis.update({
      where: {
        workspaceId_id: { workspaceId: firstWorkspaceId, id: queued.id },
      },
      data: { status: "failed", errorCode: "PROVIDER_UNAVAILABLE" },
    });

    const retried = await repository.retryFailed(
      { userId: firstUserId, workspaceId: firstWorkspaceId },
      queued.id,
    );

    expect(retried?.status).toBe("queued");
    expect(retried?.agentExecution.status).toBe("queued");
    expect(retried?.agentExecution.tasks).toHaveLength(0);
    expect(await countOutboxForWorkspace(firstWorkspaceId)).toBe(outboxBefore + 1);
  });
});
