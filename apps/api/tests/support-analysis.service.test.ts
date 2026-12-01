import { describe, expect, it, vi } from "vitest";
import { ResearchOutputSchema } from "@flowpilot/shared";
import type { SupportAnalysisRepository } from "@flowpilot/db/repositories";
import { createSupportAnalysisService } from "../src/modules/analyses/service.js";

const userId = "00000000-0000-4000-8000-000000000001";
const workspaceId = "00000000-0000-4000-8000-000000000011";
const analysisId = "00000000-0000-4000-8000-000000000021";
const complaintDocumentId = "00000000-0000-4000-8000-000000000031";
const faqDocumentId = "00000000-0000-4000-8000-000000000032";
const complaintSourceId = "00000000-0000-4000-8000-000000000041";
const faqSourceId = "00000000-0000-4000-8000-000000000042";
const researchTaskId = "00000000-0000-4000-8000-000000000051";

describe("support analysis live checkpoint DTO", () => {
  it("exposes completed batch drafts while the analysis is still running", async () => {
    const output = ResearchOutputSchema.parse({
      findings: [
        {
          claim: "Delivery usually takes 5-7 days.",
          sourceId: faqSourceId,
          excerpt: "Delivery usually takes 5-7 days.",
          complaintItemId: "complaint-1-1",
        },
        {
          claim: "Order changes can be requested within 12 hours.",
          sourceId: faqSourceId,
          excerpt: "Order changes can be requested within 12 hours.",
          complaintItemId: "complaint-1-2",
        },
      ],
      complaintFindings: [],
      missingKnowledge: false,
      warnings: [],
      response: {
        drafts: [
          {
            complaintSourceId: complaintSourceId,
            complaintItemId: "complaint-1-1",
            content: "The FAQ says delivery usually takes 5-7 days.",
            evidenceSourceIds: [faqSourceId],
            unsupportedClaims: [],
          },
          {
            complaintSourceId: complaintSourceId,
            complaintItemId: "complaint-1-2",
            content: "The FAQ allows order changes within 12 hours.",
            evidenceSourceIds: [faqSourceId],
            unsupportedClaims: [],
          },
        ],
        needsHumanItemIds: [],
      },
      complaintItemCount: 4,
    });
    const now = new Date("2026-01-01T00:00:10.000Z");
    const record = {
      id: analysisId,
      workspaceId,
      goal: "Use the FAQ to answer complaints.",
      status: "running",
      errorCode: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: now,
      sources: [
        { id: complaintSourceId, role: "complaint", documentId: complaintDocumentId },
        { id: faqSourceId, role: "faq", documentId: faqDocumentId },
      ],
      report: null,
      drafts: [],
      agentExecution: {
        aiCallCount: 1,
        plan: {
          tasks: [{ key: "research", agentId: "research", dependsOn: [] }],
        },
        tasks: [
          {
            id: researchTaskId,
            agentId: "research",
            status: "running",
            errorCode: null,
            failureReason: null,
            output: null,
            checkpoint: {
              completedBatchKeys: ["complaint-1-1"],
              output,
            },
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
    };
    const repository = {
      findById: vi.fn(async () => record),
    } as unknown as SupportAnalysisRepository;

    const analysis = await createSupportAnalysisService(repository).get(
      userId,
      workspaceId,
      analysisId,
    );

    expect(analysis).toMatchObject({
      status: "running",
      complaintItemCount: 4,
      drafts: [
        {
          complaintDocumentId,
          complaintItemId: "complaint-1-1",
          content: "The FAQ says delivery usually takes 5-7 days.",
          evidence: [
            {
              sourceId: faqSourceId,
              excerpt: "Delivery usually takes 5-7 days.",
            },
          ],
        },
        {
          complaintItemId: "complaint-1-2",
          evidence: [
            {
              sourceId: faqSourceId,
              excerpt: "Order changes can be requested within 12 hours.",
            },
          ],
        },
      ],
    });
  });
});
