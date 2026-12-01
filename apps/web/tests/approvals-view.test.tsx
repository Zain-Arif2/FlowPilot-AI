// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type {
  ApprovalDto,
  ReportDto,
  SupportAnalysisDto,
  Workspace,
  WorkspaceMember,
} from "@flowpilot/shared";
import { ToastProvider } from "../src/components/ui/toast.js";
import { ApprovalsView } from "../src/features/approvals/approvals-view.js";

const workspace: Workspace = {
  id: "00000000-0000-4000-8000-000000000011",
  ownerId: "00000000-0000-4000-8000-000000000001",
  name: "Support team",
  createdAt: "2026-01-01T00:00:00.000Z",
  role: "admin",
};
const complaintDocumentId = "00000000-0000-4000-8000-000000000031";
const faqDocumentId = "00000000-0000-4000-8000-000000000032";
const complaintItemId = "complaint-1-1";
const decisionActorId = "00000000-0000-4000-8000-000000000041";
const decidedAt = "2026-01-01T00:02:00.000Z";

const analyses: SupportAnalysisDto[] = [
  {
    id: "00000000-0000-4000-8000-000000000051",
    workspaceId: workspace.id,
    goal: "Use the FAQ to prepare replies.",
    complaintDocumentIds: [complaintDocumentId],
    faqDocumentId,
    plan: null,
    status: "succeeded",
    errorCode: null,
    complaintItemCount: 1,
    tasks: [],
    report: {
      summary: "Completed.",
      findings: [
        {
          claim: "The customer asks about delivery.",
          sourceId: "00000000-0000-4000-8000-000000000061",
          excerpt: "My order has not arrived.",
          sourceRole: "complaint",
          complaintItemId,
        },
      ],
      incompleteTasks: [],
      failedTasks: [],
      missingKnowledge: false,
      warnings: [],
    },
    drafts: [
      {
        id: "00000000-0000-4000-8000-000000000071",
        complaintDocumentId,
        complaintItemId,
        content: "The FAQ says delivery takes 5-7 days.",
        evidence: [
          {
            sourceId: "00000000-0000-4000-8000-000000000081",
            excerpt: "Delivery usually takes 5-7 days.",
          },
        ],
        unsupportedClaims: [],
        revision: 1,
        status: "approved",
        decisions: [
          {
            revision: 1,
            decision: "approved",
            decidedById: decisionActorId,
            decidedAt,
          },
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000072",
        complaintDocumentId,
        complaintItemId: "complaint-1-2",
        content: "We cannot confirm a refund.",
        evidence: [],
        unsupportedClaims: [],
        revision: 1,
        status: "rejected",
        decisions: [
          {
            revision: 1,
            decision: "rejected",
            decidedById: decisionActorId,
            decidedAt,
          },
        ],
      },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: decidedAt,
  },
];

const members: WorkspaceMember[] = [
  {
    id: "00000000-0000-4000-8000-000000000091",
    userId: decisionActorId,
    email: "reviewer@example.test",
    firstName: "Alex",
    lastName: "Reviewer",
    role: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Approval Center support reply history", () => {
  it("shows approved and rejected replies with customer text, actor, and timestamp", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/analyses")) return jsonResponse(analyses);
        if (url.endsWith("/members")) return jsonResponse(members);
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
    const approvals: ApprovalDto[] = [];
    const reports: ReportDto[] = [];

    render(
      <ToastProvider>
        <ApprovalsView
          workspace={workspace}
          approvals={approvals}
          reports={reports}
          loading={false}
          onReload={async () => {}}
        />
      </ToastProvider>,
    );

    expect(await screen.findByText("My order has not arrived.")).toBeTruthy();
    expect(screen.getByText("The FAQ says delivery takes 5-7 days.")).toBeTruthy();
    const actorRecords = screen.getAllByText(/Decided by Alex Reviewer/);
    expect(actorRecords.length).toBe(2);
    expect(screen.getAllByText("approved").length).toBeGreaterThan(0);
    expect(screen.getByText("rejected")).toBeTruthy();
    expect(actorRecords[0]?.querySelector("time")?.getAttribute("datetime")).toBe(
      decidedAt,
    );
  });
});
