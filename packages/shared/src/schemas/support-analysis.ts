import { z } from "zod";
import { AgentIdSchema, AgentPlanSchema, AgentTaskStatusSchema } from "./agents.js";
import { UuidSchema } from "./common.js";

export const SupportAnalysisStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "partial",
  "failed",
]);

export const SupportSourceRoleSchema = z.enum(["complaint", "faq"]);

export const SupportAnalysisCreateRequestSchema = z
  .object({
    goal: z.string().trim().min(1).max(4_000),
    complaintDocumentIds: z.array(UuidSchema).min(1).max(10),
    faqDocumentId: UuidSchema,
  })
  .strict()
  .superRefine((input, context) => {
    if (
      new Set(input.complaintDocumentIds).size !== input.complaintDocumentIds.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["complaintDocumentIds"],
        message: "Complaint documents must be unique.",
      });
    }
    if (input.complaintDocumentIds.includes(input.faqDocumentId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["faqDocumentId"],
        message: "The FAQ must be different from complaint documents.",
      });
    }
  });

export const SupportAnalysisTaskSchema = z
  .object({
    id: UuidSchema,
    agentId: AgentIdSchema,
    status: AgentTaskStatusSchema,
    errorCode: z.string().max(80).nullable(),
    failureReason: z.string().max(240).nullable().default(null),
    createdAt: z.string().datetime().optional(),
    updatedAt: z.string().datetime().optional(),
  })
  .strict();

export const SupportFindingSchema = z
  .object({
    claim: z.string().trim().min(1).max(1_000),
    sourceId: UuidSchema,
    excerpt: z.string().trim().min(1).max(1_000),
    sourceRole: SupportSourceRoleSchema,
    complaintItemId: z.string().trim().min(1).max(80).optional(),
    needsHuman: z.boolean().optional(),
  })
  .strict();

export const SupportReportSchema = z
  .object({
    summary: z.string().trim().min(1).max(2_000),
    findings: z.array(SupportFindingSchema).max(100),
    incompleteTasks: z.array(SupportAnalysisTaskSchema).max(4),
    failedTasks: z.array(SupportAnalysisTaskSchema).max(4),
    missingKnowledge: z.boolean(),
    warnings: z.array(z.string().trim().min(1).max(500)).max(20),
  })
  .strict();

export const ReplyEvidenceSchema = z
  .object({
    sourceId: UuidSchema,
    excerpt: z.string().trim().min(1).max(1_000),
  })
  .strict();

export const ReplyDecisionSchema = z
  .object({
    revision: z.number().int().positive(),
    decision: z.enum(["approved", "rejected"]),
    decidedById: UuidSchema,
    decidedAt: z.string().datetime(),
  })
  .strict();

export const ReplyDraftStatusSchema = z.enum(["draft", "approved", "rejected"]);

export const ReplyDraftSchema = z
  .object({
    id: UuidSchema,
    complaintDocumentId: UuidSchema,
    complaintItemId: z.string().trim().min(1).max(80).nullable().optional(),
    content: z.string().trim().min(1).max(10_000),
    evidence: z.array(ReplyEvidenceSchema).max(20),
    unsupportedClaims: z.array(z.string().trim().min(1).max(500)).max(20),
    revision: z.number().int().positive(),
    status: ReplyDraftStatusSchema,
    decisions: z.array(ReplyDecisionSchema),
  })
  .strict();

export const SupportAnalysisSchema = z
  .object({
    id: UuidSchema,
    workspaceId: UuidSchema,
    goal: z.string().trim().min(1).max(4_000),
    complaintDocumentIds: z.array(UuidSchema).min(1).max(10),
    faqDocumentId: UuidSchema,
    plan: AgentPlanSchema.nullable(),
    status: SupportAnalysisStatusSchema,
    errorCode: z.string().max(80).nullable(),
    aiCallCount: z.number().int().nonnegative().default(0),
    complaintItemCount: z.number().int().nonnegative().nullable().default(null),
    tasks: z.array(SupportAnalysisTaskSchema).max(4),
    report: SupportReportSchema.nullable(),
    drafts: z.array(ReplyDraftSchema).max(36),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export const SupportAnalysisListSchema = z.array(SupportAnalysisSchema);

export const ReplyDraftEditRequestSchema = z
  .object({
    content: z.string().trim().min(1).max(10_000),
    expectedRevision: z.number().int().positive(),
  })
  .strict();

export const ReplyDecisionRequestSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    expectedRevision: z.number().int().positive(),
  })
  .strict();

export type SupportAnalysisCreateRequest = z.infer<
  typeof SupportAnalysisCreateRequestSchema
>;
export type SupportAnalysisDto = z.infer<typeof SupportAnalysisSchema>;
export type SupportReport = z.infer<typeof SupportReportSchema>;
export type ReplyDraftDto = z.infer<typeof ReplyDraftSchema>;
export type ReplyDraftEditRequest = z.infer<typeof ReplyDraftEditRequestSchema>;
export type ReplyDecisionRequest = z.infer<typeof ReplyDecisionRequestSchema>;
