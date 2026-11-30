// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  DocumentDto,
  ReplyDraftDto,
  SupportAnalysisDto,
  Workspace,
} from "@flowpilot/shared";
import { SupportDashboard } from "../src/features/support-dashboard/support-dashboard.js";

const workspace: Workspace = {
  id: "00000000-0000-4000-8000-000000000011",
  ownerId: "00000000-0000-4000-8000-000000000001",
  name: "Support team",
  createdAt: "2026-01-01T00:00:00.000Z",
  role: "admin",
};
const complaintId = "00000000-0000-4000-8000-000000000031";
const faqId = "00000000-0000-4000-8000-000000000032";
const analysisId = "00000000-0000-4000-8000-000000000041";
const replyId = "00000000-0000-4000-8000-000000000051";
const faqSourceId = "00000000-0000-4000-8000-000000000061";

const documents: readonly DocumentDto[] = [
  {
    id: complaintId,
    status: "ready",
    filename: "complaint.txt",
    mediaType: "text/plain",
    byteSize: 64,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: faqId,
    status: "ready",
    filename: "faq.txt",
    mediaType: "text/plain",
    byteSize: 72,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const draft: ReplyDraftDto = {
  id: replyId,
  complaintDocumentId: complaintId,
  content: "We can review the duplicate charge.",
  evidence: [{ sourceId: faqSourceId, excerpt: "We review billing questions." }],
  unsupportedClaims: [],
  revision: 1,
  status: "draft",
  decisions: [],
};

const completedAnalysis: SupportAnalysisDto = {
  id: analysisId,
  workspaceId: workspace.id,
  goal: "Resolve this complaint using the FAQ.",
  complaintDocumentIds: [complaintId],
  faqDocumentId: faqId,
  plan: null,
  status: "succeeded",
  errorCode: null,
  tasks: [],
  report: {
    summary: "The customer reports a duplicate charge.",
    findings: [
      {
        claim: "The FAQ addresses billing questions.",
        sourceId: faqSourceId,
        excerpt: "We review billing questions.",
        sourceRole: "faq",
      },
    ],
    incompleteTasks: [],
    failedTasks: [],
    missingKnowledge: false,
    warnings: [],
  },
  drafts: [draft],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:01:00.000Z",
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function installFetch(
  handler: (url: string, init?: RequestInit) => Response,
): ReturnType<typeof vi.fn> {
  const mockedFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init),
  );
  vi.stubGlobal("fetch", mockedFetch);
  return mockedFetch;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("support dashboard", () => {
  it("shows a first-time user the next action, sample option, and three steps", async () => {
    installFetch(() => jsonResponse([]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={[]}
        onReload={async () => {}}
      />,
    );

    expect(await screen.findByRole("button", { name: "New Analysis" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try sample data" })).toBeTruthy();
    expect(screen.getByText("Three simple steps")).toBeTruthy();
    expect(screen.getByText("Add files and a goal")).toBeTruthy();
    expect(screen.getByText("Review progress and findings")).toBeTruthy();
    expect(screen.getByText("Edit and approve replies")).toBeTruthy();
  });

  it("creates an analysis only after a ready complaint, FAQ, and goal are selected", async () => {
    const fetchMock = installFetch((url, init) => {
      if (init?.method === "POST") return jsonResponse(completedAnalysis);
      return jsonResponse([completedAnalysis]);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "New Analysis" }));
    fireEvent.change(screen.getByLabelText("Complaint files"), {
      target: { value: complaintId },
    });
    fireEvent.change(screen.getByLabelText("FAQ"), {
      target: { value: faqId },
    });
    fireEvent.change(screen.getByLabelText("What would you like help with?"), {
      target: { value: completedAnalysis.goal },
    });

    const startButton = screen.getByRole("button", { name: "Review progress" });
    expect(startButton).not.toHaveProperty("disabled", true);
    fireEvent.click(startButton);

    expect(await screen.findByText("Review the plan and progress")).toBeTruthy();
    await waitFor(() => {
      const createCall = fetchMock.mock.calls.find(
        ([url, init]) => String(url).endsWith("/analyses") && init?.method === "POST",
      );
      expect(createCall).toBeDefined();
      expect(JSON.parse(String(createCall?.[1]?.body))).toEqual({
        goal: completedAnalysis.goal,
        complaintDocumentIds: [complaintId],
        faqDocumentId: faqId,
      });
    });
  });

  it("shows FAQ evidence and requires an explicit draft decision without any send action", async () => {
    const updatedDraft: ReplyDraftDto = {
      ...draft,
      content: "We will review the duplicate charge.",
      revision: 2,
    };
    const decidedDraft: ReplyDraftDto = {
      ...updatedDraft,
      status: "approved",
      decisions: [
        {
          revision: 2,
          decision: "approved",
          decidedById: workspace.ownerId,
          decidedAt: "2026-01-01T00:02:00.000Z",
        },
      ],
    };
    installFetch((url, init) => {
      if (url.endsWith("/replies/" + replyId) && init?.method === "PATCH") {
        return jsonResponse(updatedDraft);
      }
      if (url.endsWith("/decisions") && init?.method === "POST") {
        return jsonResponse(decidedDraft);
      }
      return jsonResponse([completedAnalysis]);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));
    expect(
      await screen.findByText("FAQ evidence: “We review billing questions.”"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /send/i })).toBeNull();
    fireEvent.change(screen.getByLabelText("Edit reply draft"), {
      target: { value: updatedDraft.content },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save and approve" }));

    expect(
      await screen.findByText("Reply approved. It has not been sent."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Edit reply draft")).toHaveProperty(
      "value",
      updatedDraft.content,
    );
  });

  it("lets Reviewers review evidence and decide without editing or starting analyses", async () => {
    installFetch(() => jsonResponse([completedAnalysis]));
    render(
      <SupportDashboard
        workspace={{ ...workspace, role: "reviewer" }}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    expect(await screen.findByText("Review customer replies, with a human in control."))
      .toBeTruthy();
    expect(screen.queryByRole("button", { name: "New Analysis" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try sample data" })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));
    expect(
      await screen.findByText("FAQ evidence: “We review billing questions.”"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Reply draft")).toHaveProperty("readOnly", true);
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });
});
