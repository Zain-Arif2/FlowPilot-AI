import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  createAgentRepository,
  createSupportAnalysisRepository,
} from "../src/repositories/index.js";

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
const analysisOneId = randomUUID();
const complaintDocumentId = randomUUID();
const faqDocumentId = randomUUID();
const complaintSourceId = randomUUID();
const faqSourceId = randomUUID();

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
  await migrationClient.document.createMany({
    data: [
      {
        id: complaintDocumentId,
        workspaceId: workspaceOneId,
        uploadedById: ownerId,
        uploadedByUserId: ownerId,
        originalName: "integration-complaints.txt",
        mediaType: "txt",
        byteSize: 1,
        sourcePublicId: `source-${complaintDocumentId}`,
        sourceFormat: "txt",
        status: "ready",
      },
      {
        id: faqDocumentId,
        workspaceId: workspaceOneId,
        uploadedById: ownerId,
        uploadedByUserId: ownerId,
        originalName: "integration-faq.txt",
        mediaType: "txt",
        byteSize: 1,
        sourcePublicId: `source-${faqDocumentId}`,
        sourceFormat: "txt",
        status: "ready",
      },
    ],
  });
  await migrationClient.supportAnalysis.create({
    data: {
      id: analysisOneId,
      workspaceId: workspaceOneId,
      createdById: ownerId,
      agentExecutionId: executionOneId,
      goal: "Use the fake integration FAQ.",
      sources: {
        create: [
          {
            id: complaintSourceId,
            role: "complaint",
            documentId: complaintDocumentId,
          },
          {
            id: faqSourceId,
            role: "faq",
            documentId: faqDocumentId,
          },
        ],
      },
    },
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

    await expect(repository.recordAiCall(context, executionOneId, limit)).resolves.toBe(
      false,
    );
    await expect(
      migrationClient.agentExecution.findUniqueOrThrow({
        where: { id: executionOneId },
        select: { aiCallCount: true },
      }),
    ).resolves.toEqual({ aiCallCount: limit });
  });

  it("persists one draft per complaint item, keeps retries idempotent, and preserves legacy rows", async () => {
    const repository = createSupportAnalysisRepository(databaseClient);
    const context = { userId: ownerId, workspaceId: workspaceOneId };
    const report = {
      summary: "Integration-only report.",
      findings: [
        {
          claim: "Use the approved FAQ policy.",
          sourceId: faqSourceId,
          excerpt: "Fake approved FAQ evidence.",
          sourceRole: "faq" as const,
        },
      ],
      incompleteTasks: [],
      failedTasks: [],
      missingKnowledge: false,
      warnings: [],
    };
    const drafts = [
      {
        complaintSourceId: complaintSourceId,
        complaintItemId: "complaint-1-1",
        content: "Initial draft one.",
        evidenceSourceIds: [faqSourceId],
        unsupportedClaims: [],
      },
      {
        complaintSourceId: complaintSourceId,
        complaintItemId: "complaint-1-2",
        content: "Initial draft two.",
        evidenceSourceIds: [faqSourceId],
        unsupportedClaims: [],
      },
    ];

    await repository.finalize(context, executionOneId, {
      status: "partial",
      errorCode: "TEST_RETRY",
      report,
      drafts,
    });
    const initial = await migrationClient.replyDraft.findMany({
      where: { workspaceId: workspaceOneId, analysisId: analysisOneId },
      orderBy: { complaintItemId: "asc" },
    });
    expect(initial.map((draft) => draft.complaintItemId)).toEqual([
      "complaint-1-1",
      "complaint-1-2",
    ]);

    const [first, second] = initial;
    if (!first || !second)
      throw new Error("Integration reply drafts were not created.");
    await expect(
      repository.updateDraft(context, first.id, {
        content: "Edited by a human.",
        expectedRevision: 1,
      }),
    ).resolves.toMatchObject({ revision: 2, content: "Edited by a human." });
    await expect(
      repository.decideDraft(context, second.id, {
        decision: "approved",
        expectedRevision: 1,
      }),
    ).resolves.toMatchObject({ status: "approved" });

    await migrationClient.supportAnalysis.update({
      where: { id: analysisOneId },
      data: { status: "queued", errorCode: null },
    });
    await repository.finalize(context, executionOneId, {
      status: "succeeded",
      errorCode: null,
      report,
      drafts: drafts.map((draft) => ({
        ...draft,
        content: "Retry output must not overwrite review changes.",
      })),
    });

    const retried = await migrationClient.replyDraft.findMany({
      where: { workspaceId: workspaceOneId, analysisId: analysisOneId },
      include: { decisions: true },
      orderBy: { complaintItemId: "asc" },
    });
    expect(retried).toHaveLength(2);
    expect(retried[0]).toMatchObject({
      id: first.id,
      complaintItemId: "complaint-1-1",
      content: "Edited by a human.",
      revision: 2,
      status: "draft",
    });
    expect(retried[1]).toMatchObject({
      id: second.id,
      complaintItemId: "complaint-1-2",
      content: "Initial draft two.",
      status: "approved",
      decisions: [
        {
          decision: "approved",
          decidedById: ownerId,
          revision: 1,
        },
      ],
    });

    await expect(
      migrationClient.replyDraft.create({
        data: {
          workspaceId: workspaceOneId,
          analysisId: analysisOneId,
          complaintSourceId,
          complaintItemId: "complaint-1-1",
          content: "Duplicate item.",
          evidence: [],
          unsupportedClaims: [],
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await migrationClient.replyDraft.create({
      data: {
        workspaceId: workspaceOneId,
        analysisId: analysisOneId,
        complaintSourceId,
        complaintItemId: null,
        content: "Legacy file-level draft.",
        evidence: [],
        unsupportedClaims: [],
      },
    });
    await expect(
      migrationClient.replyDraft.create({
        data: {
          workspaceId: workspaceOneId,
          analysisId: analysisOneId,
          complaintSourceId,
          complaintItemId: null,
          content: "Duplicate legacy draft.",
          evidence: [],
          unsupportedClaims: [],
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      migrationClient.replyDraft.create({
        data: {
          workspaceId: workspaceTwoId,
          analysisId: analysisOneId,
          complaintSourceId,
          complaintItemId: "foreign-workspace-item",
          content: "Cross-workspace draft.",
          evidence: [],
          unsupportedClaims: [],
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    const draftIndexNames = await migrationClient.$queryRaw<
      { name: string; definition: string }[]
    >`
      SELECT indexname AS name, indexdef AS definition
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'ReplyDraft'
    `;
    expect(draftIndexNames.map((index) => index.name)).toContain(
      "ReplyDraft_legacy_file_key",
    );
    expect(draftIndexNames.map((index) => index.name)).toContain("ReplyDraft_item_key");
    expect(
      draftIndexNames.find((index) => index.name === "ReplyDraft_legacy_file_key")
        ?.definition,
    ).toContain('WHERE ("complaintItemId" IS NULL)');
  });
});
