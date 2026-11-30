import type { Prisma } from "@flowpilot/db";

declare global {
  namespace Express {
    interface Request {
      authUser?: {
        readonly id: string;
        readonly email: string;
        readonly firstName: string | null;
        readonly lastName: string | null;
      };
      workspaceContext?: {
        readonly userId: string;
        readonly workspaceId: string;
      };
      tenantTransaction?: Prisma.TransactionClient;
    }
  }
}

export {};
