import type { Prisma } from "@flowpilot/db";
import type { WorkspaceMemberRole } from "@flowpilot/shared";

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
      workspaceRole?: WorkspaceMemberRole;
      tenantTransaction?: Prisma.TransactionClient;
    }
  }
}

export {};
