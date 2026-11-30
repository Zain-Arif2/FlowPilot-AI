import { z } from "zod";
import { EmailSchema, UuidSchema } from "./common.js";

export const WorkspaceMemberRoleSchema = z.enum(["admin", "member", "reviewer"]);

export const WorkspaceMemberSchema = z
  .object({
    id: UuidSchema,
    userId: UuidSchema,
    email: z.string().email(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    role: WorkspaceMemberRoleSchema,
    createdAt: z.string().datetime(),
  })
  .strict();

export const WorkspaceInviteSchema = z
  .object({
    id: UuidSchema,
    email: z.string().email(),
    role: WorkspaceMemberRoleSchema,
    expiresAt: z.string().datetime(),
    revokedAt: z.string().datetime().nullable(),
    usedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();

export const CreateWorkspaceInviteRequestSchema = z
  .object({
    email: EmailSchema,
    role: WorkspaceMemberRoleSchema,
  })
  .strict();

export const CreateWorkspaceInviteResponseSchema = z
  .object({
    id: UuidSchema,
    token: z.string().min(40).max(128),
    expiresAt: z.string().datetime(),
  })
  .strict();

export const AcceptWorkspaceInviteRequestSchema = z
  .object({ token: z.string().min(40).max(128) })
  .strict();

export const WorkspaceInviteAcceptanceSchema = z
  .object({
    workspaceId: UuidSchema,
    workspaceName: z.string().min(1).max(120),
    role: WorkspaceMemberRoleSchema,
  })
  .strict();

export const UpdateWorkspaceMemberRoleRequestSchema = z
  .object({ role: WorkspaceMemberRoleSchema })
  .strict();

export const WorkspaceMemberListSchema = z.array(WorkspaceMemberSchema);
export const WorkspaceInviteListSchema = z.array(WorkspaceInviteSchema);

export type WorkspaceMemberRole = z.infer<typeof WorkspaceMemberRoleSchema>;
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
export type WorkspaceInvite = z.infer<typeof WorkspaceInviteSchema>;
export type CreateWorkspaceInviteRequest = z.infer<
  typeof CreateWorkspaceInviteRequestSchema
>;
export type WorkspaceInviteAcceptance = z.infer<
  typeof WorkspaceInviteAcceptanceSchema
>;
