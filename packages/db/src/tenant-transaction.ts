import { AsyncLocalStorage } from "node:async_hooks";
import type {
  Prisma,
  PrismaClient,
  WorkspaceMemberRole as PrismaWorkspaceMemberRole,
} from "@prisma/client";
import { measureDatabaseQuery, recordRequestTiming } from "./query-metrics.js";

export interface TenantContext {
  readonly userId: string;
  readonly workspaceId: string;
}
const verifiedWorkspaceMember = new AsyncLocalStorage<TenantContext>();

export function withVerifiedWorkspaceMember<T>(
  context: TenantContext,
  callback: () => T,
): T {
  return verifiedWorkspaceMember.run(context, callback);
}

function isWorkspaceMemberVerified(context: TenantContext): boolean {
  const verified = verifiedWorkspaceMember.getStore();
  return (
    verified?.userId === context.userId && verified.workspaceId === context.workspaceId
  );
}

export class TenantAccessError extends Error {
  constructor() {
    super("The authenticated user cannot access this workspace.");
    this.name = "TenantAccessError";
  }
}

const TENANT_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 20_000,
} as const;

export async function withUserTransaction<T>(
  client: PrismaClient,
  userId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return client.$transaction(async (transaction) => {
    await measureDatabaseQuery(
      () =>
        transaction.$executeRaw`
        SELECT set_config('app.user_id', ${userId}, true)
      `,
    );
    return operation(transaction);
  }, TENANT_TRANSACTION_OPTIONS);
}

export async function withTenantTransaction<T>(
  client: PrismaClient,
  context: TenantContext,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const transactionStartedAt = performance.now();
  try {
    return await client.$transaction(async (transaction) => {
      recordRequestTiming(
        "connectionAcquireAndBeginMs",
        performance.now() - transactionStartedAt,
      );
      await measureDatabaseQuery(
        () =>
          transaction.$executeRaw`
            SELECT
              set_config('app.user_id', ${context.userId}, true),
              set_config('app.workspace_id', ${context.workspaceId}, true)
          `,
        "tenantContextQueryMs",
      );

      if (!isWorkspaceMemberVerified(context)) {
        const workspace = await measureDatabaseQuery(
          () =>
            transaction.workspaceMember.findFirst({
              where: {
                workspaceId: context.workspaceId,
                userId: context.userId,
              },
              select: { id: true },
            }),
          "workspaceMembershipQueryMs",
        );
        if (!workspace) throw new TenantAccessError();
      }

      return operation(transaction);
    }, TENANT_TRANSACTION_OPTIONS);
  } finally {
    recordRequestTiming(
      "tenantTransactionMs",
      performance.now() - transactionStartedAt,
    );
  }
}

export async function findWorkspaceMemberRole(
  client: PrismaClient,
  context: TenantContext,
): Promise<PrismaWorkspaceMemberRole | null> {
  const transactionStartedAt = performance.now();
  try {
    return await client.$transaction(async (transaction) => {
      recordRequestTiming(
        "connectionAcquireAndBeginMs",
        performance.now() - transactionStartedAt,
      );
      await measureDatabaseQuery(
        () =>
          transaction.$executeRaw`
            SELECT
              set_config('app.user_id', ${context.userId}, true),
              set_config('app.workspace_id', ${context.workspaceId}, true)
          `,
        "tenantContextQueryMs",
      );
      return measureDatabaseQuery(
        () =>
          transaction.workspaceMember
            .findUnique({
              where: {
                workspaceId_userId: {
                  workspaceId: context.workspaceId,
                  userId: context.userId,
                },
              },
              select: { role: true },
            })
            .then((member) => member?.role ?? null),
        "workspaceMembershipQueryMs",
      );
    }, TENANT_TRANSACTION_OPTIONS);
  } finally {
    recordRequestTiming(
      "tenantTransactionMs",
      performance.now() - transactionStartedAt,
    );
  }
}
