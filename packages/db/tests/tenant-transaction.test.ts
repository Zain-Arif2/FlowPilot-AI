import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createWorkspaceRepository } from "../src/repositories/workspace.repository.js";
import {
  TenantAccessError,
  withTenantTransaction,
  withVerifiedWorkspaceMember,
} from "../src/tenant-transaction.js";

const context = {
  userId: "00000000-0000-4000-8000-000000000001",
  workspaceId: "00000000-0000-4000-8000-000000000002",
};

function createTransactionClient(workspaceExists = true) {
  const setTenantContext = vi.fn(async () => 1);
  const findMember = vi.fn(async () =>
    workspaceExists ? { id: context.workspaceId, role: "admin" as const } : null,
  );
  const fakeTransaction = {
    $executeRaw: setTenantContext,
    workspaceMember: { findFirst: findMember, findUnique: findMember },
    workspace: { findUnique: async () => ({ id: context.workspaceId }) },
  };
  const client = {
    $transaction: async <T>(
      operation: (transaction: typeof fakeTransaction) => Promise<T>,
    ) => operation(fakeTransaction),
  } as unknown as PrismaClient;

  return { client, setTenantContext, findMember };
}

describe("tenant transaction authorization", () => {
  it("keeps checking active membership when no verified request context exists", async () => {
    const { client, setTenantContext, findMember } =
      createTransactionClient(false);

    await expect(
      withTenantTransaction(client, context, async () => "not reached"),
    ).rejects.toBeInstanceOf(TenantAccessError);

    expect(setTenantContext).toHaveBeenCalledOnce();
    expect(findMember).toHaveBeenCalledOnce();
  });

  it("reuses middleware-verified membership while still setting RLS context", async () => {
    const { client, setTenantContext, findMember } =
      createTransactionClient();

    const result = await withVerifiedWorkspaceMember(context, () =>
      withTenantTransaction(client, context, async () => "authorized"),
    );

    expect(result).toBe("authorized");
    expect(setTenantContext).toHaveBeenCalledOnce();
    expect(findMember).not.toHaveBeenCalled();
  });

  it("does not repeat the membership lookup in the verifier", async () => {
    const { client, findMember } = createTransactionClient();

    await expect(
      createWorkspaceRepository(client).roleFor(
        context.userId,
        context.workspaceId,
      ),
    ).resolves.toBe("admin");

    expect(findMember).toHaveBeenCalledTimes(2);
  });
});
