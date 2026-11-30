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

const request = SupportAnalysisCreateRequestSchema.parse({
  goal: "Resolve a support complaint using the FAQ.",
  complaintDocumentIds: [complaintId],
  faqDocumentId: faqId,
});

function createRepository(readyDocuments: readonly { id: string; workspaceId: string }[]) {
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
      create: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000042" })),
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
});
