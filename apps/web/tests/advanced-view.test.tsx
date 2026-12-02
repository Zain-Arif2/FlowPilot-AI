// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReplyDraftDto, SupportAnalysisDto, Workspace } from "@flowpilot/shared";
import { WorkspaceOverview } from "../src/features/support-dashboard/advanced.js";

const workspaceId = "00000000-0000-4000-8000-000000000011";
const workspace: Workspace = {
  id: workspaceId,
  ownerId: "00000000-0000-4000-8000-000000000001",
  name: "Support team",
  createdAt: "2026-01-01T00:00:00.000Z",
  role: "admin",
};

function draft(
  id: string,
  status: ReplyDraftDto["status"],
  complaintItemId: string,
  unsupportedClaims: string[] = [],
): ReplyDraftDto {
  return {
    id,
    complaintDocumentId: "00000000-0000-4000-8000-000000000031",
    complaintItemId,
    content: `Reply content ${id}`,
    evidence: [],
    unsupportedClaims,
    revision: 1,
    status,
    decisions: [],
  };
}

const analysis: SupportAnalysisDto = {
  id: "00000000-0000-4000-8000-000000000021",
  workspaceId,
  goal: "Review these complaints with the FAQ.",
  complaintDocumentIds: ["00000000-0000-4000-8000-000000000031"],
  faqDocumentId: "00000000-0000-4000-8000-000000000032",
  plan: null,
  status: "succeeded",
  errorCode: null,
  aiCallCount: 0,
  complaintItemCount: 4,
  tasks: [],
  report: {
    summary: "Review completed.",
    findings: [
      {
        claim: "A human needs to review this item.",
        sourceId: "00000000-0000-4000-8000-000000000031",
        excerpt: "Please review this issue.",
        sourceRole: "complaint",
        complaintItemId: "item-needs-human",
        needsHuman: true,
      },
    ],
    incompleteTasks: [],
    failedTasks: [],
    missingKnowledge: false,
    warnings: [],
  },
  drafts: [
    draft("00000000-0000-4000-8000-000000000041", "approved", "item-approved"),
    draft("00000000-0000-4000-8000-000000000042", "rejected", "item-rejected"),
    draft("00000000-0000-4000-8000-000000000043", "draft", "item-awaiting"),
    draft("00000000-0000-4000-8000-000000000044", "draft", "item-needs-human", [
      "A claim needs review.",
    ]),
  ],
  createdAt: "2026-01-03T11:30:00.000Z",
  updatedAt: "2026-01-03T11:30:00.000Z",
};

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

describe("Workspace overview", () => {
  it("shows analysis and reply totals plus daily AI quota for Admins and Members", async () => {
    for (const role of ["admin", "member"] as const) {
      const currentWorkspace = { ...workspace, role };
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/analyses")) return jsonResponse([analysis]);
        if (url.endsWith("/usage/ai")) {
          return jsonResponse({
            callsUsed: 7,
            callsRemaining: 43,
            dailyLimit: 50,
            resetsAt: "2026-01-04T00:00:00.000Z",
          });
        }
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal("fetch", fetchMock);
      const onNavigate = vi.fn();
      render(
        <WorkspaceOverview workspace={currentWorkspace} onNavigate={onNavigate} />,
      );

      expect(await screen.findByText("Calls remaining")).toBeTruthy();
      const summary = screen.getByRole("region", {
        name: "Analysis and reply summary",
      });
      const valueFor = (label: string) =>
        within(summary).getByText(label).parentElement?.textContent ?? "";

      expect(valueFor("Total analyses")).toContain("1");
      expect(valueFor("Approved drafts")).toContain("1");
      expect(valueFor("Rejected drafts")).toContain("1");
      expect(valueFor("Awaiting review")).toContain("2");
      expect(valueFor("Needs human")).toContain("1");
      expect(valueFor("Last analysis")).toContain(
        new Intl.DateTimeFormat(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(analysis.createdAt)),
      );
      expect(screen.getByText("7", { selector: "p" })).toBeTruthy();
      expect(screen.getByText("43", { selector: "p" })).toBeTruthy();
      expect(screen.getByText(/Resets at .* local time/)).toBeTruthy();
      expect(screen.getByText("Approval Center")).toBeTruthy();
      expect(screen.getByText("Settings")).toBeTruthy();
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).endsWith("/usage/ai")),
      ).toBe(true);

      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("hides AI quota and does not request it for Reviewers", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/analyses")) return jsonResponse([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <WorkspaceOverview
        workspace={{ ...workspace, role: "reviewer" }}
        onNavigate={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "No analyses yet" }),
    ).toBeTruthy();
    expect(screen.queryByText("AI usage today")).toBeNull();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith("/usage/ai")),
    ).toBe(false);
    expect(screen.getByRole("button", { name: "Go to Home" })).toBeTruthy();
  });

  it("keeps the Approval Center and Settings shortcuts available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse([])),
    );
    const onNavigate = vi.fn();
    render(<WorkspaceOverview workspace={workspace} onNavigate={onNavigate} />);

    const approvalCard = await screen.findByText("Approval Center");
    fireEvent.click(
      within(approvalCard.closest("div")?.parentElement ?? document.body).getByRole(
        "button",
        { name: /Open/ },
      ),
    );
    expect(onNavigate).toHaveBeenCalledWith("approvals");
  });
});
