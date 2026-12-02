// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { StrictMode } from "react";
import type {
  DocumentDto,
  ReplyDraftDto,
  SupportAnalysisDto,
  Workspace,
} from "@flowpilot/shared";
import { SupportDashboard } from "../src/features/support-dashboard/support-dashboard.js";

const toast = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("../src/components/ui/toast.js", () => ({
  useToast: () => ({ notify: toast.notify }),
}));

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
  complaintItemCount: 1,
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

const rateLimitedAnalysis: SupportAnalysisDto = {
  ...completedAnalysis,
  status: "partial",
  tasks: [
    {
      id: "00000000-0000-4000-8000-000000000071",
      agentId: "research",
      status: "failed",
      errorCode: "PROVIDER_RATE_LIMITED",
    },
    {
      id: "00000000-0000-4000-8000-000000000072",
      agentId: "response",
      status: "blocked",
      errorCode: "DEPENDENCY_FAILED",
    },
    {
      id: "00000000-0000-4000-8000-000000000073",
      agentId: "reporting",
      status: "succeeded",
      errorCode: null,
    },
  ],
  report: {
    summary: "One task failed and one dependent task could not run.",
    findings: [],
    incompleteTasks: [
      {
        id: "00000000-0000-4000-8000-000000000072",
        agentId: "response",
        status: "blocked",
        errorCode: "DEPENDENCY_FAILED",
      },
    ],
    failedTasks: [
      {
        id: "00000000-0000-4000-8000-000000000071",
        agentId: "research",
        status: "failed",
        errorCode: "PROVIDER_RATE_LIMITED",
      },
    ],
    missingKnowledge: true,
    warnings: ["Research results are unavailable."],
  },
  drafts: [],
};

const planFailedAnalysis: SupportAnalysisDto = {
  ...completedAnalysis,
  status: "failed",
  errorCode: "PLAN_TOO_DEEP",
  tasks: [],
  report: {
    summary: "The analysis could not start.",
    findings: [],
    incompleteTasks: [],
    failedTasks: [],
    missingKnowledge: false,
    warnings: ["Research results are unavailable."],
  },
  drafts: [],
};

const failedAnalysisWithoutReport: SupportAnalysisDto = {
  ...planFailedAnalysis,
  report: null,
};

const partialAnalysisWithDraft: SupportAnalysisDto = {
  ...rateLimitedAnalysis,
  drafts: [draft],
};

const timedPartialAnalysis: SupportAnalysisDto = {
  ...rateLimitedAnalysis,
  tasks: rateLimitedAnalysis.tasks.map((task, index) => ({
    ...task,
    createdAt: "2026-01-01T00:00:10.000Z",
    updatedAt: [
      "2026-01-01T00:01:10.000Z",
      "2026-01-01T00:01:20.000Z",
      "2026-01-01T00:01:25.000Z",
    ][index],
  })),
  updatedAt: "2026-01-01T00:01:25.000Z",
};

const runningAnalysis: SupportAnalysisDto = {
  ...completedAnalysis,
  status: "running",
  errorCode: null,
  tasks: [
    {
      id: "00000000-0000-4000-8000-000000000071",
      agentId: "research",
      status: "succeeded",
      errorCode: null,
      createdAt: "2026-01-01T00:00:10.000Z",
      updatedAt: "2026-01-01T00:00:20.000Z",
    },
    {
      id: "00000000-0000-4000-8000-000000000072",
      agentId: "response",
      status: "running",
      errorCode: null,
      createdAt: "2026-01-01T00:00:20.000Z",
      updatedAt: "2026-01-01T00:00:30.000Z",
    },
    {
      id: "00000000-0000-4000-8000-000000000073",
      agentId: "reporting",
      status: "pending",
      errorCode: null,
      createdAt: "2026-01-01T00:00:20.000Z",
      updatedAt: "2026-01-01T00:00:20.000Z",
    },
  ],
  report: null,
  drafts: [draft],
};

const toolTimeoutAnalysis: SupportAnalysisDto = {
  ...rateLimitedAnalysis,
  tasks: rateLimitedAnalysis.tasks.map((task, index) =>
    index === 0 ? { ...task, errorCode: "TOOL_TIMEOUT" } : task,
  ),
};

const providerUnavailableAnalysis: SupportAnalysisDto = {
  ...rateLimitedAnalysis,
  tasks: rateLimitedAnalysis.tasks.map((task, index) =>
    index === 0 ? { ...task, errorCode: "PROVIDER_UNAVAILABLE" } : task,
  ),
};

const retryQueuedAnalysis: SupportAnalysisDto = {
  ...rateLimitedAnalysis,
  status: "queued",
  errorCode: null,
  tasks: rateLimitedAnalysis.tasks.map((task) => ({
    ...task,
    status: "pending",
    errorCode: null,
  })),
  report: null,
  drafts: [],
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
  toast.notify.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("support dashboard", () => {
  it("shows a first-time user the next action, sample option, and three steps", async () => {
    const fetchMock = installFetch(() => jsonResponse([]));
    render(
      <StrictMode>
        <SupportDashboard
          workspace={workspace}
          documents={[]}
          onReload={async () => {}}
        />
      </StrictMode>,
    );

    expect(await screen.findByRole("button", { name: "New Analysis" })).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith("/analyses"),
      ),
    ).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Try sample data" })).toBeTruthy();
    expect(screen.getByText("Three simple steps")).toBeTruthy();
    expect(screen.getByText("Add files and a goal")).toBeTruthy();
    expect(screen.getByText("Review progress and findings")).toBeTruthy();
    expect(screen.getByText("Edit and approve replies")).toBeTruthy();
  });

  it("uploads both sample files and fills the analysis goal", async () => {
    const sampleDocuments = documents.map((document, index) => ({
      ...document,
      filename: index === 0 ? "sample-complaint.txt" : "sample-faq.txt",
    }));
    let intentIndex = 0;
    const fetchMock = installFetch((url, init) => {
      if (url.endsWith("/analyses")) return jsonResponse([]);
      if (url.endsWith("/documents") && init?.method === "POST") {
        const document = sampleDocuments[intentIndex];
        intentIndex += 1;
        if (!document) throw new Error("Unexpected sample upload intent.");
        return jsonResponse({
          document: { ...document, status: "uploading" },
          uploadUrl: "/mock-upload",
          expiresAt: "2026-01-01T00:05:00.000Z",
          maxUploadBytes: 4_000_000,
        });

        it("shows a deterministic complaint count from a header-formatted TXT file", async () => {
          const uploadedComplaint = {
            ...documents[0]!,
            filename: "new-complaints.txt",
          };
          installFetch((url, init) => {
            if (url.endsWith("/analyses")) return jsonResponse([]);
            if (url.endsWith("/documents") && init?.method === "POST") {
              return jsonResponse({
                document: { ...uploadedComplaint, status: "uploading" },
                uploadUrl: "/mock-upload",
                expiresAt: "2026-01-01T00:05:00.000Z",
                maxUploadBytes: 4_000_000,
              });
            }
            if (url === "/mock-upload" && init?.method === "PUT") {
              return new Response(null, { status: 204 });
            }
            if (url.endsWith(`/documents/${complaintId}/complete`)) {
              return jsonResponse(uploadedComplaint);
            }
            throw new Error(`Unexpected dashboard request: ${url}`);
          });
          render(
            <SupportDashboard
              workspace={workspace}
              documents={[documents[1]!]}
              onReload={async () => {}}
            />,
          );

          fireEvent.click(await screen.findByRole("button", { name: "New Analysis" }));
          fireEvent.change(screen.getByLabelText("Choose complaint files to upload"), {
            target: {
              files: [
                new File(
                  [
                    "Complaint 1 - Alice\nLate delivery\n\nComplaint 2 - Bob\nBroken item\n\nComplaint 3 - Cara\nRefund question\n\nComplaint 4 - Dan\nChange request",
                  ],
                  "new-complaints.txt",
                  { type: "text/plain" },
                ),
              ],
            },
          });

          expect(await screen.findByText("4 complaints detected.")).toBeTruthy();
        });
      }
      if (url === "/mock-upload" && init?.method === "PUT") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith(`/documents/${complaintId}/complete`)) {
        return jsonResponse(sampleDocuments[0]);
      }
      if (url.endsWith(`/documents/${faqId}/complete`)) {
        return jsonResponse(sampleDocuments[1]);
      }
      throw new Error(`Unexpected dashboard request: ${url}`);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Try sample data" }));

    expect(await screen.findByText("Add files and describe the goal")).toBeTruthy();
    expect(screen.getByLabelText("What would you like help with?")).toHaveProperty(
      "value",
      "Help resolve this customer complaint using the FAQ.",
    );
    expect(screen.getByRole("button", { name: "Review progress" })).not.toHaveProperty(
      "disabled",
      true,
    );
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT"),
    ).toHaveLength(2);
  });

  it("shows a recoverable error when analysis history fails to load", async () => {
    let requests = 0;
    installFetch(() => {
      requests += 1;
      return requests === 1
        ? new Response("unavailable", { status: 503 })
        : jsonResponse([]);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={[]}
        onReload={async () => {}}
      />,
    );

    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading analyses" }));

    expect(await screen.findByText("No analyses yet")).toBeTruthy();
    expect(
      screen.getByText(
        "Start a new analysis when you are ready. Completed work will appear here.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a clear error when planning fails before a report is created", async () => {
    installFetch(() => jsonResponse([failedAnalysisWithoutReport]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText(
        "The analysis could not be prepared safely, so file review did not start.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(screen.getByText(/No reply drafts were produced\./)).toBeTruthy();
    const progress = screen.getByRole("list", { name: "Analysis progress" });
    expect(progress.querySelector('li[data-status="failed"]')?.textContent).toMatch(
      /failed\s+·\s+1m 0s elapsed/,
    );
    expect(progress.querySelectorAll('li[data-status="waiting"]')).toHaveLength(3);
    for (const waitingStep of progress.querySelectorAll('li[data-status="waiting"]')) {
      expect(waitingStep.textContent).not.toContain("elapsed");
    }
    expect(screen.queryByRole("button", { name: "Review reply drafts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("lets a user open the report when all complaints need human review", async () => {
    const needsHumanAnalysis: SupportAnalysisDto = {
      ...completedAnalysis,
      complaintItemCount: 1,
      drafts: [],
      report: {
        ...completedAnalysis.report!,
        findings: [
          {
            claim: "The FAQ does not answer this question.",
            sourceId: "00000000-0000-4000-8000-000000000081",
            excerpt: "Is this backpack covered by a lifetime warranty?",
            sourceRole: "complaint",
            complaintItemId: "complaint-1-1",
            needsHuman: true,
          },
        ],
      },
    };
    installFetch(() => jsonResponse([needsHumanAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText("Is this backpack covered by a lifetime warranty?"),
    ).toBeTruthy();
    expect(screen.getByText("Needs human review")).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review report" }));

    expect(await screen.findByText("Findings and report")).toBeTruthy();
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(screen.getByText("No reply drafts were produced.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("shows waiting, running, and done progress with elapsed time while analysis runs", async () => {
    installFetch(() => jsonResponse([runningAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    const progress = screen.getByRole("list", { name: "Analysis progress" });
    expect(within(progress).getByText("Preparing your analysis")).toBeTruthy();
    expect(within(progress).getByText("Reviewing your files")).toBeTruthy();
    expect(within(progress).getByText("Preparing reply drafts")).toBeTruthy();
    expect(progress.querySelector('li[data-status="done"]')?.textContent).toMatch(
      /done\s+·\s+10s elapsed/,
    );
    expect(progress.querySelectorAll('li[data-status="done"]')[1]?.textContent).toMatch(
      /done\s+·\s+10s elapsed/,
    );
    expect(progress.querySelector('li[data-status="running"]')?.textContent).toMatch(
      /running\s+·\s+\d+m \d+s elapsed/,
    );
    expect(progress.querySelectorAll('li[data-status="waiting"]')).toHaveLength(1);
    for (const waitingStep of progress.querySelectorAll('li[data-status="waiting"]')) {
      expect(waitingStep.textContent).not.toContain("elapsed");
    }
    expect(
      screen.getByText(/You can leave this page and return from History/),
    ).toBeTruthy();
    expect(screen.getByText("1 of 1 reply drafts ready.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Reply drafts ready" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review reply drafts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("clears a transient polling error after a successful status refresh", async () => {
    vi.useFakeTimers();
    let analysisReads = 0;
    installFetch((url) => {
      if (!url.endsWith("/analyses")) {
        throw new Error(`Unexpected dashboard request: ${url}`);
      }
      analysisReads += 1;
      if (analysisReads === 1) return jsonResponse([runningAnalysis]);
      if (analysisReads === 2) {
        return new Response("Temporary server error.", { status: 500 });
      }
      return jsonResponse([rateLimitedAnalysis]);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Open analysis" }));
    expect(screen.getByRole("heading", { name: "In progress" })).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(screen.getByText("The server returned an invalid response.")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(screen.queryByText("The server returned an invalid response.")).toBeNull();
    expect(screen.getByText("Needs attention")).toBeTruthy();
  });

  it("keeps a completed analysis without drafts on progress and hides review actions", async () => {
    installFetch(() =>
      jsonResponse([
        {
          ...completedAnalysis,
          drafts: [],
        },
      ]),
    );
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(
      screen.getByText(
        "The analysis finished, but no reply drafts were produced. Your files and results are saved.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review reply drafts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("keeps a partial failed analysis on progress even when a draft was saved", async () => {
    installFetch(() => jsonResponse([partialAnalysisWithDraft]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(screen.getByText(/1 reply draft was saved\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review reply drafts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("measures dependent step durations from the preceding step completion", async () => {
    installFetch(() => jsonResponse([timedPartialAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    const progress = screen.getByRole("list", { name: "Analysis progress" });
    const stepText = (label: string) =>
      within(progress).getByText(label).closest("li")?.textContent ?? "";
    expect(stepText("Preparing your analysis")).toMatch(/done\s+·\s+10s elapsed/);
    expect(stepText("Reviewing your files")).toMatch(/failed\s+·\s+1m 0s elapsed/);
    expect(stepText("Preparing reply drafts")).toMatch(/failed\s+·\s+10s elapsed/);
    expect(stepText("Preparing your summary")).toMatch(
      /prepared · run needs attention\s+·\s+5s elapsed/,
    );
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
    const complaintPicker = within(
      screen.getByRole("group", { name: "Complaint files" }),
    );
    const faqPicker = within(screen.getByRole("group", { name: "FAQ" }));
    expect(complaintPicker.getByText("faq.txt")).toBeTruthy();
    fireEvent.click(complaintPicker.getByRole("checkbox", { name: /complaint\.txt/ }));
    expect(faqPicker.queryByText("complaint.txt")).toBeNull();
    fireEvent.click(faqPicker.getByRole("radio", { name: /faq\.txt/ }));
    expect(complaintPicker.queryByText("faq.txt")).toBeNull();
    fireEvent.change(screen.getByLabelText("What would you like help with?"), {
      target: { value: completedAnalysis.goal },
    });

    const startButton = screen.getByRole("button", { name: "Review progress" });
    expect(startButton).not.toHaveProperty("disabled", true);
    fireEvent.click(startButton);

    expect(await screen.findByText("Review progress")).toBeTruthy();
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

  it("keeps the goal visible while starting and offers a retry after timeout", async () => {
    vi.useFakeTimers();
    const fetchMock = installFetch((url, init) => {
      if (url.endsWith("/analyses") && init?.method === "POST") {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        });
      }
      if (url.endsWith("/analyses")) return jsonResponse([]);
      throw new Error(`Unexpected dashboard request: ${url}`);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "New Analysis" }));
    const complaintPicker = within(
      screen.getByRole("group", { name: "Complaint files" }),
    );
    fireEvent.click(complaintPicker.getByRole("checkbox", { name: /complaint\.txt/ }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "FAQ" })).getByRole("radio", {
        name: /faq\.txt/,
      }),
    );
    const goalInput = screen.getByLabelText("What would you like help with?");
    fireEvent.change(goalInput, { target: { value: completedAnalysis.goal } });
    fireEvent.click(screen.getByRole("button", { name: "Review progress" }));

    expect(goalInput).toHaveProperty("value", completedAnalysis.goal);
    expect(goalInput).toHaveProperty("disabled", true);
    expect(
      screen.getByText(
        "Starting analysis. Your goal and selected files are saved here.",
      ),
    ).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByRole("alert").textContent).toContain("took too long");
    expect(goalInput).toHaveProperty("value", completedAnalysis.goal);
    vi.useRealTimers();
    fireEvent.click(screen.getByRole("button", { name: "Check History" }));
    expect(await screen.findByText(/No matching analysis is visible yet/)).toBeTruthy();
    expect(goalInput).toHaveProperty("value", completedAnalysis.goal);
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) => String(url).endsWith("/analyses") && init?.method === "POST",
      ),
    ).toHaveLength(1);
  });

  it("offers a retry when analysis creation fails", async () => {
    let createAttempts = 0;
    installFetch((url, init) => {
      if (url.endsWith("/analyses") && init?.method === "POST") {
        createAttempts += 1;
        return createAttempts === 1
          ? new Response("unavailable", { status: 503 })
          : jsonResponse(completedAnalysis);
      }
      if (url.endsWith("/analyses")) {
        return jsonResponse(createAttempts > 1 ? [completedAnalysis] : []);
      }
      throw new Error(`Unexpected dashboard request: ${url}`);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "New Analysis" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Complaint files" })).getByRole(
        "checkbox",
        { name: /complaint\.txt/ },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: "FAQ" })).getByRole("radio", {
        name: /faq\.txt/,
      }),
    );
    fireEvent.change(screen.getByLabelText("What would you like help with?"), {
      target: { value: completedAnalysis.goal },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review progress" }));

    fireEvent.click(await screen.findByRole("button", { name: "Retry analysis" }));
    expect(await screen.findByText("Analysis goal")).toBeTruthy();
    expect(createAttempts).toBe(2);
  });

  it("shows a clear error and stops the loading state after a server error", async () => {
    installFetch((url, init) => {
      if (url.endsWith("/analyses") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            error: {
              code: "INTERNAL_ERROR",
              message: "An unexpected error occurred.",
              requestId: "test-request",
            },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/analyses")) return jsonResponse([]);
      throw new Error(`Unexpected dashboard request: ${url}`);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "New Analysis" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Complaint files" })).getByRole(
        "checkbox",
        { name: /complaint\.txt/ },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: "FAQ" })).getByRole("radio", {
        name: /faq\.txt/,
      }),
    );
    const goalInput = screen.getByLabelText("What would you like help with?");
    fireEvent.change(goalInput, {
      target: { value: completedAnalysis.goal },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review progress" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We couldn't start the analysis.");
    expect(screen.getByRole("button", { name: "Retry analysis" })).toBeTruthy();
    expect(screen.queryByText(/Starting analysis\. Your goal/)).toBeNull();
    expect(goalInput).toHaveProperty("value", completedAnalysis.goal);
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
    expect(await screen.findByText("We review billing questions.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /send/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Reply editor"), {
      target: { value: updatedDraft.content },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    expect(
      await screen.findByText("Reply approved. It has not been sent."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Reply draft")).toHaveProperty(
      "value",
      updatedDraft.content,
    );
    expect(screen.getByLabelText("Reply draft")).toHaveProperty("readOnly", true);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(toast.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "success",
        title: "Reply approved",
      }),
    );
  });

  it("shows a success toast when saving a draft", async () => {
    const updatedDraft: ReplyDraftDto = {
      ...draft,
      content: "Updated reply text.",
      revision: 2,
    };
    installFetch((url, init) => {
      if (url.endsWith("/replies/" + replyId) && init?.method === "PATCH") {
        return jsonResponse(updatedDraft);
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
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Reply editor"), {
      target: { value: updatedDraft.content },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Draft saved.")).toBeTruthy();
    expect(toast.notify).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "success", title: "Draft saved" }),
    );
  });

  it("shows an error toast when saving a draft fails", async () => {
    installFetch((url, init) => {
      if (url.endsWith("/replies/" + replyId) && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            error: {
              code: "INTERNAL_ERROR",
              message: "The reply could not be saved.",
              requestId: "test-request",
            },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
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
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Reply editor"), {
      target: { value: "A changed reply." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(toast.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "error",
        title: "Could not save draft",
      }),
    );
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
  });

  it("shows a rejected reply as final with no further actions", async () => {
    const rejectedDraft: ReplyDraftDto = {
      ...draft,
      status: "rejected",
      decisions: [
        {
          revision: 1,
          decision: "rejected",
          decidedById: workspace.ownerId,
          decidedAt: "2026-01-01T00:02:00.000Z",
        },
      ],
    };
    installFetch((url, init) => {
      if (url.endsWith("/decisions") && init?.method === "POST") {
        return jsonResponse(rejectedDraft);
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
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    expect(
      await screen.findByText("Reply rejected. It has not been sent."),
    ).toBeTruthy();
    expect(screen.getByText("rejected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(toast.notify).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "success", title: "Reply rejected" }),
    );
  });

  it("explains a rate-limited failed run without advancing to review", async () => {
    installFetch(() => jsonResponse([rateLimitedAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText(
        "The AI provider's request limit was reached while reviewing your files.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(
      screen.getByText(
        "Your uploaded files and analysis request are saved. An incomplete report was saved. No reply drafts were produced.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review reply drafts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("explains research-tool timeouts before a user retries an analysis", async () => {
    installFetch(() => jsonResponse([toolTimeoutAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText(
        "Reading your files took too long while reviewing your files.",
      ),
    ).toBeTruthy();
  });

  it("explains provider failures without showing internal error codes", async () => {
    installFetch(() => jsonResponse([providerUnavailableAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText(
        "The AI provider could not complete a request while reviewing your files.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/PROVIDER_UNAVAILABLE/)).toBeNull();
  });

  it("retries a failed analysis step through the workspace API", async () => {
    const fetchMock = installFetch((url, init) => {
      if (url.endsWith("/analyses") && init?.method !== "POST") {
        return jsonResponse([rateLimitedAnalysis]);
      }
      if (url.endsWith(`/analyses/${analysisId}/retry`) && init?.method === "POST") {
        return jsonResponse(retryQueuedAnalysis);
      }
      throw new Error(`Unexpected dashboard request: ${url}`);
    });
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText("Retry queued. Completed steps will be reused."),
    ).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    const progress = screen.getByRole("list", { name: "Analysis progress" });
    expect(progress.querySelectorAll('li[data-status="waiting"]')).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith(`/analyses/${analysisId}/retry`) &&
          init?.method === "POST",
      ),
    ).toBe(true);
  });

  it("shows planner failures without claiming that FAQ knowledge was missing", async () => {
    installFetch(() => jsonResponse([planFailedAnalysis]));
    render(
      <SupportDashboard
        workspace={workspace}
        documents={documents}
        onReload={async () => {}}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));

    expect(
      await screen.findByText(
        /could not be prepared safely, so file review did not start/i,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        "No approved FAQ evidence was available. Review the report carefully.",
      ),
    ).toBeNull();
    expect(screen.getByText(/No reply drafts were produced\./)).toBeTruthy();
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

    expect(
      await screen.findByText("Review customer replies, with a human in control."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New Analysis" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try sample data" })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Open analysis" }));
    expect(await screen.findByText("We review billing questions.")).toBeTruthy();
    expect(screen.getByLabelText("Reply draft")).toHaveProperty("readOnly", true);
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("tells Reviewers who can start an analysis when history is empty", async () => {
    installFetch(() => jsonResponse([]));
    render(
      <SupportDashboard
        workspace={{ ...workspace, role: "reviewer" }}
        documents={[]}
        onReload={async () => {}}
      />,
    );

    expect(await screen.findByText("No analyses yet")).toBeTruthy();
    expect(
      screen.getByText(
        "Ask an Admin or Member to prepare an analysis for this workspace.",
      ),
    ).toBeTruthy();
  });
});
