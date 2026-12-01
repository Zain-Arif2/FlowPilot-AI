import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  createDocumentRepository,
  createExecutionRepository,
} from "../src/repositories/index.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000002";
const documentId = "00000000-0000-4000-8000-000000000003";
const executionId = "00000000-0000-4000-8000-000000000004";
const executionStepId = "00000000-0000-4000-8000-000000000005";
const attemptId = "00000000-0000-4000-8000-000000000006";

function createTransactionHarness() {
  const transaction = {
    $executeRaw: vi.fn(async () => 1),
    workspaceMember: {
      findFirst: vi.fn(async () => ({ id: "active-member" })),
    },
    workspace: {
      findUnique: vi.fn(async () => ({ ownerId: userId })),
    },
    document: {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => args.data),
      updateMany: vi.fn(async (_args: { data: Record<string, unknown> }) => ({
        count: 1,
      })),
      findFirst: vi.fn(async () => ({ id: documentId })),
    },
    execution: {
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    stepAttempt: {
      findFirst: vi.fn(async () => ({ id: attemptId, attemptNumber: 1 })),
      update: vi.fn(async () => ({ id: attemptId })),
    },
    executionStep: {
      update: vi.fn(async () => ({ id: executionStepId })),
    },
    executionEvent: {
      create: vi.fn(async () => ({ id: "event-id" })),
    },
    executionArtifact: {
      upsert: vi.fn(
        async (args: {
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => args.create,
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
    transaction,
    client: client as unknown as PrismaClient,
  };
}

describe("Cloudinary metadata persistence", () => {
  it("persists Cloudinary source and extracted-text references without object-key fields", async () => {
    const { transaction, client } = createTransactionHarness();
    const repository = createDocumentRepository(client);
    const context = { userId, workspaceId };
    const sourcePublicId = `flowpilot/workspaces/${workspaceId}/documents/${documentId}/source/a.txt`;
    const textPublicId = `flowpilot/workspaces/${workspaceId}/documents/${documentId}/text/a.txt`;

    await repository.createUploadIntent(
      context,
      documentId,
      {
        filename: "complaint.txt",
        mediaType: "text/plain",
        byteSize: 64,
      },
      {
        publicId: sourcePublicId,
        resourceType: "raw",
        deliveryType: "authenticated",
        format: "txt",
      },
    );
    const sourceData = transaction.document.create.mock.calls[0]?.[0].data;
    expect(sourceData).toMatchObject({
      sourcePublicId,
      sourceResourceType: "raw",
      sourceDeliveryType: "authenticated",
      sourceFormat: "txt",
    });
    expect(sourceData).not.toHaveProperty("sourceObjectKey");

    await repository.markReady(context, documentId, {
      checksum: "a".repeat(64),
      pageCount: null,
      textCharacterCount: 12,
      text: {
        publicId: textPublicId,
        resourceType: "raw",
        deliveryType: "authenticated",
        format: "txt",
      },
    });
    const readyData = transaction.document.updateMany.mock.calls[0]?.[0].data;
    expect(readyData).toMatchObject({
      textPublicId,
      textResourceType: "raw",
      textDeliveryType: "authenticated",
      textFormat: "txt",
    });
    expect(readyData).not.toHaveProperty("textObjectKey");
  });

  it("stores an execution artifact by Cloudinary public ID", async () => {
    const { transaction, client } = createTransactionHarness();
    const repository = createExecutionRepository(client);
    const publicId = `flowpilot/workspaces/${workspaceId}/documents/${documentId}/artifacts/report.json`;

    await repository.completeStepAttempt(
      { userId, workspaceId },
      {
        executionId,
        executionStepId,
        attemptId,
        sourceDocumentId: documentId,
        asset: {
          publicId,
          resourceType: "raw",
          deliveryType: "authenticated",
          format: "json",
        },
        elapsedMs: 120,
      },
    );

    const artifact = transaction.executionArtifact.upsert.mock.calls[0]?.[0].create;
    expect(artifact).toMatchObject({
      publicId,
      resourceType: "raw",
      deliveryType: "authenticated",
      format: "json",
    });
    expect(artifact).not.toHaveProperty("objectKey");
  });
});
