import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { SupportAnalysisCreateRequestSchema } from "@flowpilot/shared";
import { withVerifiedWorkspaceMember } from "../src/tenant-transaction.js";
import {
  createSupportAnalysisRepository,
  SupportAnalysisSourceError,
} from "../src/repositories/support-analysis.repository.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const otherWorkspaceId = "00000000-0000-4000-8000-000000000012";
const complaintId = "00000000-0000-4000-8000-000000000031";
const otherComplaintId = "00000000-0000-4000-8000-000000000032";
const faqId = "00000000-0000-4000-8000-000000000033";
const faqSourceId = "00000000-0000-4000-8000-000000000034";

type NestedSourceCreate = {
  readonly id: string;
  readonly role: "complaint" | "faq";
  readonly workspace: { readonly connect: { readonly id: string } };
  readonly document: {
    readonly connect: {
      readonly workspaceId_id: {
        readonly workspaceId: string;
        readonly id: string;
      };
    };
  };
};

const request = SupportAnalysisCreateRequestSchema.parse({
  goal: "Resolve a support complaint using the FAQ.",
  complaintDocumentIds: [complaintId],
  faqDocumentId: faqId,
});

function createRepository(
  readyDocuments: readonly { id: string; workspaceId: string }[],
) {
  const transaction = {
    $executeRaw: vi.fn(async () => 1),
    document: {
      findMany: vi.fn(
        async (args: {
          where: {
            workspaceId: string;
            id: { in: string[] };
            status: string;
            textPublicId: { not: null };
          };
        }) =>
          readyDocuments
            .filter(
              (document) =>
                document.workspaceId === args.where.workspaceId &&
                args.where.id.in.includes(document.id),
            )
            .map((document) => ({ id: document.id })),
      ),
    },
    agentExecution: {
      create: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000041" })),
    },
    supportAnalysis: {
      create: vi.fn(
        async (args: {
          readonly data: {
            readonly sources: { readonly create: readonly NestedSourceCreate[] };
          };
        }) => {
          void args;
          return { id: "00000000-0000-4000-8000-000000000042" };
        },
      ),
      findFirst: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000042" })),
    },
    outboxEvent: {
      create: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000043" })),
    },
  };
  const client = {
    $transaction: vi.fn(
      async <T>(operation: (value: typeof transaction) => Promise<T>) =>
        operation(transaction),
    ),
  };
  return {
    repository: createSupportAnalysisRepository(client as unknown as PrismaClient),
    transaction,
  };
}

function createRetryRepository(planningFailed = false) {
  const researchId = "00000000-0000-4000-8000-000000000051";
  const responseId = "00000000-0000-4000-8000-000000000052";
  const reportingId = "00000000-0000-4000-8000-000000000053";
  const retryAnalysisId = "00000000-0000-4000-8000-000000000061";
  const analysis = {
    id: retryAnalysisId,
    workspaceId,
    agentExecutionId: "00000000-0000-4000-8000-000000000062",
    status: planningFailed ? "failed" : "partial",
    sources: [],
    agentExecution: {
      status: planningFailed ? "failed" : "partial",
      tasks: planningFailed
        ? []
        : [
            {
              id: researchId,
              status: "succeeded",
              dependencies: [],
            },
            {
              id: responseId,
              status: "failed",
              dependencies: [{ dependsOnTaskId: researchId }],
            },
            {
              id: reportingId,
              status: "succeeded",
              dependencies: [
                { dependsOnTaskId: researchId },
                { dependsOnTaskId: responseId },
              ],
            },
          ],
    },
  };
  const transaction = {
    $executeRaw: vi.fn(async () => 1),
    supportAnalysis: {
      findFirst: vi.fn(async () => analysis),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    agentExecution: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    agentTask: {
      updateMany: vi.fn(async () => ({ count: 2 })),
    },
    supportReport: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    outboxEvent: {
      create: vi.fn(async () => ({ id: "retry-event" })),
    },
  };
  const client = {
    $transaction: vi.fn(
      async <T>(operation: (value: typeof transaction) => Promise<T>) =>
        operation(transaction),
    ),
  };
  return {
    analysis,
    repository: createSupportAnalysisRepository(client as unknown as PrismaClient),
    transaction,
    researchId,
    responseId,
    reportingId,
  };
}

describe("support analysis source isolation", () => {
  it("rejects a complaint document that belongs to another workspace before writing", async () => {
    const { repository, transaction } = createRepository([
      { id: otherComplaintId, workspaceId: otherWorkspaceId },
      { id: faqId, workspaceId },
    ]);

    await expect(
      withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
        repository.createQueued(
          { userId, workspaceId },
          { ...request, complaintDocumentIds: [otherComplaintId] },
        ),
      ),
    ).rejects.toBeInstanceOf(SupportAnalysisSourceError);

    expect(transaction.document.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId,
          status: "ready",
          textPublicId: { not: null },
        }),
      }),
    );
    expect(transaction.agentExecution.create).not.toHaveBeenCalled();
    expect(transaction.supportAnalysis.create).not.toHaveBeenCalled();
    expect(transaction.outboxEvent.create).not.toHaveBeenCalled();
  });

  it("rejects selected documents that are not ready in the current workspace", async () => {
    const { repository, transaction } = createRepository([
      { id: complaintId, workspaceId },
    ]);

    await expect(
      withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
        repository.createQueued({ userId, workspaceId }, request),
      ),
    ).rejects.toBeInstanceOf(SupportAnalysisSourceError);

    expect(transaction.agentExecution.create).not.toHaveBeenCalled();
    expect(transaction.supportAnalysis.create).not.toHaveBeenCalled();
  });

  it("uses parent-scoped relation connects for nested complaint and FAQ sources", async () => {
    const { repository, transaction } = createRepository([
      { id: complaintId, workspaceId },
      { id: faqId, workspaceId },
    ]);

    await withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
      repository.createQueued({ userId, workspaceId }, request),
    );

    const createCall = transaction.supportAnalysis.create.mock.calls[0]?.[0];
    expect(createCall).toBeDefined();
    const nestedSources = createCall?.data.sources.create;
    expect(nestedSources).toHaveLength(2);
    expect(nestedSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "complaint",
          workspace: { connect: { id: workspaceId } },
          document: {
            connect: { workspaceId_id: { workspaceId, id: complaintId } },
          },
        }),
        expect.objectContaining({
          role: "faq",
          workspace: { connect: { id: workspaceId } },
          document: {
            connect: { workspaceId_id: { workspaceId, id: faqId } },
          },
        }),
      ]),
    );
    for (const source of nestedSources ?? []) {
      expect(source).not.toHaveProperty("workspaceId");
      expect(source).not.toHaveProperty("analysisId");
      expect(source).not.toHaveProperty("documentId");
    }
  });

  it("retries the failed step and dependents while preserving completed prerequisites", async () => {
    const { analysis, repository, transaction, researchId, responseId, reportingId } =
      createRetryRepository();

    await withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
      repository.retryFailed({ userId, workspaceId }, analysis.id),
    );

    const reset = transaction.agentTask.updateMany.mock.calls[0]?.[0];
    expect(reset?.where).toMatchObject({
      id: { in: [responseId, reportingId] },
      executionId: analysis.agentExecutionId,
      workspaceId,
    });
    expect(reset?.data).toMatchObject({
      status: "pending",
      retryCount: 0,
    });
    expect(reset?.data.output).toBeDefined();
    expect(transaction.supportAnalysis.updateMany).toHaveBeenCalledOnce();
    expect(transaction.agentExecution.updateMany).toHaveBeenCalledOnce();
    expect(transaction.outboxEvent.create).toHaveBeenCalledOnce();
    expect(transaction.supportReport.deleteMany).toHaveBeenCalledOnce();
    expect(reset?.where.id.in).not.toContain(researchId);
  });

  it("retries a planning failure even when no tasks were persisted", async () => {
    const { analysis, repository, transaction } = createRetryRepository(true);

    await withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
      repository.retryFailed({ userId, workspaceId }, analysis.id),
    );

    expect(transaction.supportAnalysis.updateMany).toHaveBeenCalledOnce();
    expect(transaction.agentExecution.updateMany).toHaveBeenCalledOnce();
    expect(transaction.agentTask.updateMany).not.toHaveBeenCalled();
    expect(transaction.supportReport.deleteMany).toHaveBeenCalledOnce();
    expect(transaction.outboxEvent.create).toHaveBeenCalledOnce();
  });

  it("does not duplicate or overwrite a decided draft while finalizing a retry", async () => {
    const transaction = {
      $executeRaw: vi.fn(async () => 1),
      supportAnalysis: {
        findFirst: vi.fn(async () => ({ id: faqId, status: "running" })),
        update: vi.fn(async () => ({ id: faqId })),
      },
      supportReport: {
        upsert: vi.fn(async () => ({ id: "report-id" })),
      },
      replyDraft: {
        createMany: vi.fn(async () => ({ count: 0 })),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
    };
    const client = {
      $transaction: vi.fn(
        async <T>(operation: (value: typeof transaction) => Promise<T>) =>
          operation(transaction),
      ),
    };
    const repository = createSupportAnalysisRepository(
      client as unknown as PrismaClient,
    );

    await withVerifiedWorkspaceMember({ userId, workspaceId }, () =>
      repository.finalize({ userId, workspaceId }, "execution-id", {
        status: "succeeded",
        errorCode: null,
        report: {
          summary: "Completed.",
          findings: [
            {
              claim: "The customer can request an order change.",
              sourceId: faqSourceId,
              excerpt: "Order changes can be requested within 12 hours.",
              sourceRole: "faq",
              complaintItemId: "complaint-1-2",
            },
            {
              claim: "Delivery usually takes 5-7 days.",
              sourceId: faqSourceId,
              excerpt: "Delivery usually takes 5-7 days.",
              sourceRole: "faq",
              complaintItemId: "complaint-1-1",
            },
          ],
          incompleteTasks: [],
          failedTasks: [],
          missingKnowledge: false,
          warnings: [],
        },
        drafts: [
          {
            complaintSourceId: complaintId,
            complaintItemId: "complaint-1-1",
            content: "Delivery information.",
            evidenceSourceIds: [faqSourceId],
            unsupportedClaims: [],
          },
          {
            complaintSourceId: complaintId,
            complaintItemId: "complaint-1-2",
            content: "Order change information.",
            evidenceSourceIds: [faqSourceId],
            unsupportedClaims: [],
          },
        ],
      }),
    );

    expect(transaction.replyDraft.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          expect.objectContaining({
            complaintItemId: "complaint-1-1",
            evidence: [
              {
                sourceId: faqSourceId,
                excerpt: "Delivery usually takes 5-7 days.",
              },
            ],
          }),
          expect.objectContaining({
            complaintItemId: "complaint-1-2",
            evidence: [
              {
                sourceId: faqSourceId,
                excerpt: "Order changes can be requested within 12 hours.",
              },
            ],
          }),
        ]),
      }),
    );
    expect(transaction.replyDraft.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          complaintItemId: "complaint-1-1",
          status: "draft",
          revision: 1,
          decisions: { none: {} },
        }),
      }),
    );
  });
});
