import { describe, expect, it } from "vitest";
import {
  ReplyDraftEditRequestSchema,
  ReplyDecisionRequestSchema,
  SupportAnalysisCreateRequestSchema,
  SupportAnalysisStatusSchema,
} from "../src/index.js";

const complaintId = "00000000-0000-4000-8000-000000000001";
const secondComplaintId = "00000000-0000-4000-8000-000000000002";
const faqId = "00000000-0000-4000-8000-000000000003";

describe("support analysis contracts", () => {
  it("requires a goal, at least one unique complaint, and a distinct FAQ", () => {
    const valid = {
      goal: "Respond to the billing complaint using our policy.",
      complaintDocumentIds: [complaintId, secondComplaintId],
      faqDocumentId: faqId,
    };

    expect(SupportAnalysisCreateRequestSchema.safeParse(valid).success).toBe(true);
    expect(
      SupportAnalysisCreateRequestSchema.safeParse({
        ...valid,
        complaintDocumentIds: [complaintId, complaintId],
      }).success,
    ).toBe(false);
    expect(
      SupportAnalysisCreateRequestSchema.safeParse({
        ...valid,
        faqDocumentId: complaintId,
      }).success,
    ).toBe(false);
  });

  it("validates draft edits, revision-bound decisions, and explicit status", () => {
    expect(
      ReplyDraftEditRequestSchema.safeParse({
        content: "Thank you for letting us know.",
        expectedRevision: 1,
      }).success,
    ).toBe(true);
    expect(
      ReplyDraftEditRequestSchema.safeParse({
        content: " ",
        expectedRevision: 1,
      }).success,
    ).toBe(false);
    expect(
      ReplyDecisionRequestSchema.safeParse({
        decision: "approved",
        expectedRevision: 1,
      }).success,
    ).toBe(true);
    expect(SupportAnalysisStatusSchema.safeParse("running").success).toBe(true);
    expect(SupportAnalysisStatusSchema.safeParse("sent").success).toBe(false);
  });
});
