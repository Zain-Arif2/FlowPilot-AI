import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@flowpilot/db/client";
import type { Queue } from "bullmq";
import { CloudinaryStorageError } from "@flowpilot/shared/storage/cloudinary";
import { createOutboxProcessor } from "../src/outbox/processor.js";
import { createCleanupProcessor } from "../src/processors/cleanup.processor.js";
import type {
  AgentExecutionJob,
  CleanupJob,
  DocumentValidationJob,
  OutboxDispatchJob,
  WorkflowExecutionJob,
} from "../src/queue/contracts.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000002";
const aggregateId = "00000000-0000-4000-8000-000000000003";

describe("cleanup processor", () => {
  it("deletes all document objects before purging the deleting row", async () => {
    const calls: string[] = [];
    const documents = {
      async findById() {
        return { id: aggregateId, status: "deleting" };
      },
      async completeDeletion() {
        calls.push("purge");
      },
    };
    const storage = {
      async deletePrefix(prefix: string) {
        calls.push(`delete:${prefix}`);
      },
      async deleteObject() {
        calls.push("delete-object");
      },
    };
    const processor = createCleanupProcessor(
      documents,
      {
        async listForExecution() {
          return [];
        },
        async deleteForExecution() {
          return { count: 0 };
        },
      },
      storage,
    );

    await processor({
      cleanupType: "document",
      aggregateId,
      workspaceId,
      userId,
    });

    expect(calls).toEqual([
      `delete:flowpilot/workspaces/${workspaceId}/documents/${aggregateId}/`,
      "purge",
    ]);
  });

  it("does not delete storage unless the document is in deleting state", async () => {
    const deletePrefix = vi.fn();
    const completeDeletion = vi.fn();
    const processor = createCleanupProcessor(
      {
        async findById() {
          return { id: aggregateId, status: "ready" };
        },
        completeDeletion,
      },
      {
        async listForExecution() {
          return [];
        },
        async deleteForExecution() {
          return { count: 0 };
        },
      },
      { deletePrefix, async deleteObject() {} },
    );

    await processor({
      cleanupType: "document",
      aggregateId,
      workspaceId,
      userId,
    });

    expect(deletePrefix).not.toHaveBeenCalled();
    expect(completeDeletion).not.toHaveBeenCalled();
  });

  it("removes execution artifact objects before deleting their references", async () => {
    const calls: string[] = [];
    const processor = createCleanupProcessor(
      {
        async findById() {
          return null;
        },
        async completeDeletion() {},
      },
      {
        async listForExecution() {
          return [
            { publicId: "private/artifact-a" },
            { publicId: "private/artifact-b" },
          ];
        },
        async deleteForExecution() {
          calls.push("delete-references");
          return { count: 2 };
        },
      },
      {
        async deleteObject(key: string) {
          calls.push(`delete:${key}`);
        },
        async deletePrefix() {},
      },
    );

    await processor({
      cleanupType: "execution_artifacts",
      aggregateId,
      workspaceId,
      userId,
    });

    expect(calls).toEqual([
      "delete:private/artifact-a",
      "delete:private/artifact-b",
      "delete-references",
    ]);
  });

  it("retries failed Cloudinary cleanup and retains the deleting record", async () => {
    const cleanupAdd = vi.fn(async () => ({}));
    const event = {
      id: aggregateId,
      eventKey: "object.delete:document",
      eventType: "object.delete",
      aggregateId,
      payload: { workspaceId, userId, aggregateId },
    };
    const outbox = createOutboxProcessor(
      {
        outboxEvent: {
          findUnique: vi.fn(async () => event),
        },
      } as unknown as PrismaClient,
      {
        workflowQueue: {
          add: vi.fn(async () => ({})),
        } as unknown as Queue<WorkflowExecutionJob>,
        documentQueue: {
          add: vi.fn(async () => ({})),
        } as unknown as Queue<DocumentValidationJob>,
        cleanupQueue: { add: cleanupAdd } as unknown as Queue<CleanupJob>,
        agentQueue: {
          add: vi.fn(async () => ({})),
        } as unknown as Queue<AgentExecutionJob>,
      },
    );

    await outbox({ outboxEventId: aggregateId } satisfies OutboxDispatchJob);
    expect(cleanupAdd).toHaveBeenCalledWith(
      "object.delete",
      {
        cleanupType: "document",
        aggregateId,
        workspaceId,
        userId,
      },
      expect.objectContaining({
        attempts: 5,
        backoff: { type: "exponential", delay: 1_000 },
      }),
    );

    let status = "deleting";
    const completeDeletion = vi.fn(async () => {
      status = "deleted";
    });
    const cleanup = createCleanupProcessor(
      {
        async findById() {
          return { id: aggregateId, status };
        },
        completeDeletion,
      },
      {
        async listForExecution() {
          return [];
        },
        async deleteForExecution() {
          return { count: 0 };
        },
      },
      {
        async deletePrefix() {
          throw new CloudinaryStorageError("STORAGE_UNAVAILABLE");
        },
        async deleteObject() {},
      },
    );

    await expect(
      cleanup({
        cleanupType: "document",
        aggregateId,
        workspaceId,
        userId,
      }),
    ).rejects.toBeInstanceOf(CloudinaryStorageError);
    expect(status).toBe("deleting");
    expect(completeDeletion).not.toHaveBeenCalled();
  });
});
