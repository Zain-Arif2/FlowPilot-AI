"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  ReplyDraftSchema,
  SupportAnalysisCreateRequestSchema,
  SupportAnalysisListSchema,
  SupportAnalysisSchema,
  parseComplaintItems,
  type DocumentDto,
  type ReplyDraftDto,
  type SupportAnalysisDto,
  type Workspace,
} from "@flowpilot/shared";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  Download,
  FileUp,
  History,
  LoaderCircle,
  Plus,
  XCircle,
} from "lucide-react";
import { apiRequest, getErrorMessage } from "../../lib/api.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.js";
import { Badge } from "../../components/ui/badge.js";
import { EmptyState } from "../../components/ui/empty-state.js";
import { Skeleton } from "../../components/ui/skeleton.js";
import { useToast } from "../../components/ui/toast.js";
import { mediaTypeFor, uploadWorkspaceDocument } from "../documents/upload.js";
import { SAMPLE_COMPLAINT, SAMPLE_FAQ } from "./sample-data.js";

type Screen = "home" | "wizard";
type Step = 1 | 2 | 3;
type UploadRole = "complaint" | "faq";

const ANALYSIS_START_TIMEOUT_MS = 30_000;

interface SupportDashboardProps {
  readonly workspace: Workspace;
  readonly documents: readonly DocumentDto[];
  readonly onReload: () => Promise<void>;
  readonly historyOnly?: boolean;
}

function isActive(analysis: SupportAnalysisDto): boolean {
  return analysis.status === "queued" || analysis.status === "running";
}

function statusLabel(status: SupportAnalysisDto["status"]): string {
  switch (status) {
    case "queued":
      return "Waiting to start";
    case "running":
      return "In progress";
    case "succeeded":
      return "Ready for review";
    case "partial":
      return "Needs attention";
    case "failed":
      return "Could not finish";
  }
}

type ProgressStatus = "waiting" | "running" | "done" | "failed";

interface ProgressStep {
  readonly id: string;
  readonly label: string;
  readonly status: ProgressStatus;
  readonly elapsedMs: number | null;
}

const PROGRESS_TASKS = [
  { agentId: "research", label: "Reviewing your files" },
  { agentId: "response", label: "Preparing reply drafts" },
  { agentId: "reporting", label: "Preparing your summary" },
] as const;

function canReview(analysis: SupportAnalysisDto): boolean {
  return analysis.status === "succeeded";
}

function hasReplyDrafts(analysis: SupportAnalysisDto): boolean {
  return canReview(analysis) && analysis.drafts.length > 0;
}

function needsHumanFindings(analysis: SupportAnalysisDto) {
  const draftIds = new Set(
    analysis.drafts.map((draft) => draft.complaintItemId).filter(Boolean),
  );
  return (
    analysis.report?.findings.flatMap((finding) => {
      if (
        finding.sourceRole !== "complaint" ||
        !finding.needsHuman ||
        !finding.complaintItemId ||
        draftIds.has(finding.complaintItemId)
      ) {
        return [];
      }
      return [
        {
          complaintItemId: finding.complaintItemId,
          excerpt: finding.excerpt,
        },
      ];
    }) ?? []
  );
}

function taskProgressStatus(
  status: SupportAnalysisDto["tasks"][number]["status"],
): ProgressStatus {
  if (status === "succeeded") return "done";
  if (status === "running") return "running";
  if (status === "failed" || status === "blocked" || status === "skipped") {
    return "failed";
  }
  return "waiting";
}

function progressSteps(
  analysis: SupportAnalysisDto,
  now: number,
): readonly ProgressStep[] {
  const taskTimes = analysis.tasks
    .map((task) => task.createdAt)
    .filter((value): value is string => value !== undefined)
    .map(Date.parse);
  const planningCompletedAt =
    taskTimes.length > 0
      ? new Date(Math.min(...taskTimes)).toISOString()
      : analysis.updatedAt;
  const hasPlan = analysis.tasks.length > 0 || analysis.status === "succeeded";
  const isTerminal = analysis.status === "failed" || analysis.status === "partial";
  const planStatus: ProgressStatus = hasPlan
    ? "done"
    : isTerminal
      ? "failed"
      : analysis.status === "running"
        ? "running"
        : "waiting";
  const planEnd = hasPlan || isTerminal ? Date.parse(planningCompletedAt) : now;
  const preparation: ProgressStep = {
    id: "preparation",
    label: "Preparing your analysis",
    status: planStatus,
    elapsedMs:
      planStatus === "waiting"
        ? null
        : Math.max(0, planEnd - Date.parse(analysis.createdAt)),
  };
  const reviewSteps = PROGRESS_TASKS.map(({ agentId, label }, index) => {
    const task = analysis.tasks.find((candidate) => candidate.agentId === agentId);
    const previousTasks = PROGRESS_TASKS.slice(0, index)
      .map(({ agentId: previousAgentId }) =>
        analysis.tasks.find((candidate) => candidate.agentId === previousAgentId),
      )
      .filter((candidate) => candidate !== undefined);
    const previousTask = previousTasks[previousTasks.length - 1];
    const startedAt = previousTask?.updatedAt ?? task?.createdAt ?? analysis.createdAt;
    const status: ProgressStatus = task
      ? taskProgressStatus(task.status)
      : analysis.status === "succeeded"
        ? "done"
        : "waiting";
    const elapsedMs =
      !task || status === "waiting"
        ? null
        : task.status === "running"
          ? Math.max(0, now - Date.parse(startedAt))
          : task.status === "succeeded" ||
              task.status === "failed" ||
              task.status === "blocked" ||
              task.status === "skipped"
            ? Math.max(
                0,
                Date.parse(task.updatedAt ?? analysis.updatedAt) -
                  Date.parse(startedAt),
              )
            : Math.max(0, now - Date.parse(startedAt));
    return {
      id: agentId,
      label,
      status,
      elapsedMs,
    };
  });
  return [preparation, ...reviewSteps];
}

function progressStatusLabel(
  progress: ProgressStep,
  analysis: SupportAnalysisDto,
): string {
  if (
    progress.id === "reporting" &&
    progress.status === "done" &&
    analysis.status !== "succeeded"
  ) {
    return "prepared · run needs attention";
  }
  return progress.status;
}

function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.floor(elapsedMs / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s elapsed` : `${seconds}s elapsed`;
}

function failureMessage(analysis: SupportAnalysisDto): string {
  const failedTask = analysis.tasks.find((task) => task.status === "failed");
  if (failedTask?.failureReason) return failedTask.failureReason;
  const code = failedTask?.errorCode ?? analysis.errorCode;
  const step = failedTask
    ? (PROGRESS_TASKS.find(
        (candidate) => candidate.agentId === failedTask.agentId,
      )?.label.toLowerCase() ?? "processing your analysis")
    : "preparing your analysis";
  switch (code) {
    case "PROVIDER_UNAVAILABLE":
      return `The AI provider could not complete a request while ${step}.`;
    case "PROVIDER_RATE_LIMITED":
      return `The AI provider's request limit was reached while ${step}.`;
    case "INVALID_MODEL_OUTPUT":
      return `The AI provider returned a response we could not use while ${step}.`;
    case "PLAN_TOO_DEEP":
      return "The analysis could not be prepared safely, so file review did not start.";
    case "TOOL_TIMEOUT":
      return `Reading your files took too long while ${step}.`;
    case "TOOL_UNAVAILABLE":
      return `A service needed to read your files was unavailable while ${step}.`;
    default:
      return `We could not finish ${step}.`;
  }
}

function downloadSupportReport(analysis: SupportAnalysisDto): void {
  if (!analysis.report) return;
  const content = [
    "Support analysis report",
    `Analysis: ${analysis.id}`,
    "",
    "Summary",
    analysis.report.summary,
    "",
    "Findings",
    ...analysis.report.findings.map(
      (finding) =>
        `- ${finding.claim}${finding.needsHuman ? " (needs human review)" : ""}\n  ${finding.sourceRole}: ${finding.excerpt}`,
    ),
    "",
    "Warnings",
    ...(analysis.report.warnings.length > 0
      ? analysis.report.warnings.map((warning) => `- ${warning}`)
      : ["- None"]),
  ].join("\n");
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `support-analysis-${analysis.id}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

function savedStateMessage(analysis: SupportAnalysisDto): string {
  const saved = [
    "Your uploaded files and analysis request are saved.",
    analysis.report ? "An incomplete report was saved." : null,
    analysis.drafts.length > 0
      ? `${analysis.drafts.length} reply draft${analysis.drafts.length === 1 ? "" : "s"} ${analysis.drafts.length === 1 ? "was" : "were"} saved.`
      : "No reply drafts were produced.",
  ].filter((part): part is string => part !== null);
  return saved.join(" ");
}

export function SupportDashboard({
  workspace,
  documents,
  onReload,
  historyOnly = false,
}: SupportDashboardProps) {
  const { notify } = useToast();
  const [analyses, setAnalyses] = useState<SupportAnalysisDto[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<SupportAnalysisDto | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [step, setStep] = useState<Step>(1);
  const [goal, setGoal] = useState("");
  const [complaintIds, setComplaintIds] = useState<string[]>([]);
  const [complaintItemCounts, setComplaintItemCounts] = useState<
    Record<string, number>
  >({});
  const [faqId, setFaqId] = useState("");
  const [loading, setLoading] = useState(true);
  const initialAnalysesRequest = useRef<{
    readonly workspacePath: string;
    readonly promise: Promise<SupportAnalysisDto[]>;
  } | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [startingAnalysis, setStartingAnalysis] = useState(false);
  const [checkingStartStatus, setCheckingStartStatus] = useState(false);
  const [analysisStartFailed, setAnalysisStartFailed] = useState(false);
  const [analysisStartTimedOut, setAnalysisStartTimedOut] = useState(false);
  const [uploadingRole, setUploadingRole] = useState<UploadRole | null>(null);
  const [uploadingFileName, setUploadingFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const analysisAttemptRef = useRef<{
    readonly startedAt: number;
    readonly existingIds: ReadonlySet<string>;
    readonly goal: string;
    readonly complaintIds: readonly string[];
    readonly faqId: string;
  } | null>(null);

  const workspacePath = `/workspaces/${encodeURIComponent(workspace.id)}`;
  const readyDocuments = useMemo(
    () => documents.filter((document) => document.status === "ready"),
    [documents],
  );
  const selectedComplaintItemCount = complaintIds.every((id) =>
    Object.prototype.hasOwnProperty.call(complaintItemCounts, id),
  )
    ? complaintIds.reduce((total, id) => total + (complaintItemCounts[id] ?? 0), 0)
    : null;
  const canPrepare = workspace.role !== "reviewer";
  const canDecide = workspace.role === "admin" || workspace.role === "reviewer";
  const visibleStep =
    step === 3 && (!activeAnalysis || !canReview(activeAnalysis)) ? 2 : step;

  const reloadAnalyses = useCallback(async () => {
    const list = await apiRequest(
      `${workspacePath}/analyses`,
      SupportAnalysisListSchema,
    );
    setError("");
    setAnalyses(list);
    setActiveAnalysis((current) =>
      current ? (list.find((analysis) => analysis.id === current.id) ?? current) : null,
    );
  }, [workspacePath]);

  async function retryLoadingAnalyses() {
    setLoading(true);
    setError("");
    try {
      await reloadAnalyses();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const request =
      initialAnalysesRequest.current?.workspacePath === workspacePath
        ? initialAnalysesRequest.current.promise
        : apiRequest(
            `${workspacePath}/analyses`,
            SupportAnalysisListSchema,
          );
    initialAnalysesRequest.current = { workspacePath, promise: request };
    request
      .then((list) => {
        if (active) setAnalyses(list);
      })
      .catch((cause: unknown) => {
        if (initialAnalysesRequest.current?.promise === request) {
          initialAnalysesRequest.current = null;
        }
        if (active) setError(getErrorMessage(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspacePath]);

  const hasRunningAnalysis = analyses.some(isActive);
  useEffect(() => {
    if (!hasRunningAnalysis) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const current = await apiRequest(
          `${workspacePath}/analyses`,
          SupportAnalysisListSchema,
        );
        if (active) {
          setError("");
          setAnalyses(current);
          setActiveAnalysis((selected) =>
            selected
              ? (current.find((analysis) => analysis.id === selected.id) ?? selected)
              : null,
          );
        }
      } catch (cause) {
        if (active) setError(getErrorMessage(cause));
      }
      if (active) timer = setTimeout(() => void poll(), 4_000);
    };
    timer = setTimeout(() => void poll(), 4_000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hasRunningAnalysis, workspacePath]);

  useEffect(() => {
    if (!activeAnalysis || !isActive(activeAnalysis) || screen !== "wizard") return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [activeAnalysis?.id, activeAnalysis?.status, screen]);

  function startNewAnalysis() {
    setActiveAnalysis(null);
    setComplaintIds([]);
    setComplaintItemCounts({});
    setFaqId("");
    setGoal("");
    setError("");
    setNotice("");
    setStep(1);
    setScreen("wizard");
  }

  async function uploadSource(file: File | undefined, role: "complaint" | "faq") {
    if (!file) return;
    setBusy(true);
    setUploadingRole(role);
    setUploadingFileName(file.name);
    setError("");
    setNotice("");
    try {
      if (!mediaTypeFor(file)) throw new Error("Choose a PDF, DOCX, or TXT file.");
      const uploaded = await uploadWorkspaceDocument(workspace.id, file);
      if (role === "faq") {
        setFaqId(uploaded.id);
      } else {
        setComplaintIds((ids) => [...new Set([...ids, uploaded.id])]);
        if (mediaTypeFor(file) === "text/plain") {
          const count = parseComplaintItems(await file.text()).length;
          setComplaintItemCounts((counts) => ({
            ...counts,
            [uploaded.id]: count,
          }));
        }
      }
      setNotice(
        `${uploaded.filename} uploaded. It will be available after validation.`,
      );
      await onReload();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setUploadingRole(null);
      setUploadingFileName("");
      setBusy(false);
    }
  }

  async function loadSampleData() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setUploadingRole("complaint");
      setUploadingFileName("sample-complaint.txt");
      const complaint = await uploadWorkspaceDocument(
        workspace.id,
        new File([SAMPLE_COMPLAINT], "sample-complaint.txt", { type: "text/plain" }),
      );
      setUploadingRole("faq");
      setUploadingFileName("sample-faq.txt");
      const faq = await uploadWorkspaceDocument(
        workspace.id,
        new File([SAMPLE_FAQ], "sample-faq.txt", { type: "text/plain" }),
      );
      setComplaintIds([complaint.id]);
      setComplaintItemCounts({
        [complaint.id]: parseComplaintItems(SAMPLE_COMPLAINT).length,
      });
      setFaqId(faq.id);
      setGoal("Help resolve this customer complaint using the FAQ.");
      setNotice("Sample files uploaded. Start the analysis once both are ready.");
      await onReload();
      setScreen("wizard");
      setStep(1);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setUploadingRole(null);
      setUploadingFileName("");
      setBusy(false);
    }
  }

  async function createAnalysis() {
    setBusy(true);
    setStartingAnalysis(true);
    setAnalysisStartFailed(false);
    setAnalysisStartTimedOut(false);
    setError("");
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      ANALYSIS_START_TIMEOUT_MS,
    );
    try {
      const input = SupportAnalysisCreateRequestSchema.parse({
        goal,
        complaintDocumentIds: complaintIds,
        faqDocumentId: faqId,
      });
      analysisAttemptRef.current = {
        startedAt: Date.now(),
        existingIds: new Set(analyses.map((analysis) => analysis.id)),
        goal: input.goal,
        complaintIds: input.complaintDocumentIds,
        faqId: input.faqDocumentId,
      };
      const created = await apiRequest(
        `${workspacePath}/analyses`,
        SupportAnalysisSchema,
        { method: "POST", body: input, signal: controller.signal },
      );
      setActiveAnalysis(created);
      setAnalyses((current) => [created, ...current]);
      setStep(2);
      try {
        await reloadAnalyses();
      } catch (cause) {
        setError(
          `Analysis started, but its latest status could not be refreshed. ${getErrorMessage(cause)}`,
        );
      }
    } catch (cause) {
      setAnalysisStartFailed(true);
      setAnalysisStartTimedOut(controller.signal.aborted);
      setError(
        controller.signal.aborted
          ? "Starting the analysis took too long. Your goal and file selections are still here. Check History before starting another attempt."
          : `We couldn't start the analysis. Your files and goal are still here. ${getErrorMessage(cause)}`,
      );
    } finally {
      window.clearTimeout(timeout);
      setStartingAnalysis(false);
      setBusy(false);
    }
  }

  async function checkTimedOutAnalysis() {
    const attempt = analysisAttemptRef.current;
    if (!attempt) {
      setError(
        "Could not verify the timed-out request. Reload History before trying again.",
      );
      return;
    }
    setBusy(true);
    setCheckingStartStatus(true);
    setError("");
    try {
      const current = await apiRequest(
        `${workspacePath}/analyses`,
        SupportAnalysisListSchema,
      );
      setAnalyses(current);
      const matchingAnalysis = current.find((analysis) => {
        const sameComplaints =
          analysis.complaintDocumentIds.length === attempt.complaintIds.length &&
          attempt.complaintIds.every((id) =>
            analysis.complaintDocumentIds.includes(id),
          );
        return (
          !attempt.existingIds.has(analysis.id) &&
          analysis.goal === attempt.goal &&
          analysis.faqDocumentId === attempt.faqId &&
          Date.parse(analysis.createdAt) >= attempt.startedAt - 60_000 &&
          sameComplaints
        );
      });
      if (matchingAnalysis) {
        setActiveAnalysis(matchingAnalysis);
        setStep(hasReplyDrafts(matchingAnalysis) ? 3 : 2);
        setAnalysisStartFailed(false);
        setAnalysisStartTimedOut(false);
      } else {
        setError(
          "No matching analysis is visible yet. The original request may still be processing; check History again before retrying.",
        );
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setCheckingStartStatus(false);
      setBusy(false);
    }
  }

  function openAnalysis(analysis: SupportAnalysisDto) {
    setActiveAnalysis(analysis);
    setScreen("wizard");
    setStep(hasReplyDrafts(analysis) ? 3 : 2);
    setError("");
  }

  function replaceDraft(updated: ReplyDraftDto) {
    setActiveAnalysis((analysis) =>
      analysis
        ? {
            ...analysis,
            drafts: analysis.drafts.map((draft) =>
              draft.id === updated.id ? updated : draft,
            ),
          }
        : analysis,
    );
    setAnalyses((current) =>
      current.map((analysis) => ({
        ...analysis,
        drafts: analysis.drafts.map((draft) =>
          draft.id === updated.id ? updated : draft,
        ),
      })),
    );
  }

  async function saveDraft(
    draft: ReplyDraftDto,
    content: string,
    decision?: "approved" | "rejected",
  ): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      let updated = draft;
      if (content.trim() !== draft.content) {
        updated = await apiRequest(
          `${workspacePath}/replies/${encodeURIComponent(draft.id)}`,
          ReplyDraftSchema,
          {
            method: "PATCH",
            body: {
              content,
              expectedRevision: draft.revision,
            },
          },
        );
        replaceDraft(updated);
      }
      if (decision) {
        updated = await apiRequest(
          `${workspacePath}/replies/${encodeURIComponent(draft.id)}/decisions`,
          ReplyDraftSchema,
          {
            method: "POST",
            body: { decision, expectedRevision: updated.revision },
          },
        );
        replaceDraft(updated);
        setNotice(
          decision === "approved"
            ? "Reply approved. It has not been sent."
            : "Reply rejected. It has not been sent.",
        );
        notify({
          tone: "success",
          title: decision === "approved" ? "Reply approved" : "Reply rejected",
          description: "The decision was recorded. The reply has not been sent.",
        });
      } else {
        setNotice("Draft saved.");
        notify({
          tone: "success",
          title: "Draft saved",
          description: "Your reply changes were saved.",
        });
      }
      return true;
    } catch (cause) {
      const message = getErrorMessage(cause);
      setError(message);
      notify({
        tone: "error",
        title: decision ? "Could not record reply decision" : "Could not save draft",
        description: message,
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function retryFailedStep() {
    if (!activeAnalysis || !canPrepare) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const retried = await apiRequest(
        `${workspacePath}/analyses/${encodeURIComponent(activeAnalysis.id)}/retry`,
        SupportAnalysisSchema,
        { method: "POST" },
      );
      setActiveAnalysis(retried);
      setAnalyses((current) =>
        current.map((analysis) => (analysis.id === retried.id ? retried : analysis)),
      );
      setStep(2);
      setNotice("Retry queued. Completed steps will be reused.");
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div
        className="mx-auto max-w-5xl space-y-4"
        role="status"
        aria-label="Loading analyses"
      >
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (screen === "home") {
    const displayed = historyOnly ? analyses : analyses.slice(0, 5);
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        {!historyOnly ? (
          <Card>
            <CardHeader>
              <p className="text-sm font-semibold text-[#6d4aff]">FlowPilot Support</p>
              <CardTitle className="text-2xl">
                {canPrepare
                  ? "Prepare thoughtful replies, with a human in control."
                  : "Review customer replies, with a human in control."}
              </CardTitle>
              <p className="max-w-2xl text-sm text-[#686876]">
                {canPrepare
                  ? "Add customer complaints and your FAQ. FlowPilot prepares findings, reply drafts, and a report for your review. Replies are never sent."
                  : "Review findings, FAQ evidence, and reply drafts. Approve or reject each reply; nothing is ever sent."}
              </p>
            </CardHeader>
            {canPrepare ? (
              <CardContent className="flex flex-wrap gap-3">
                <Button size="lg" disabled={busy} onClick={startNewAnalysis}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Analysis
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void loadSampleData()}
                >
                  {busy ? "Preparing sample files..." : "Try sample data"}
                </Button>
              </CardContent>
            ) : null}
          </Card>
        ) : (
          <div>
            <h2 className="text-2xl font-semibold">Analysis history</h2>
            <p className="mt-1 text-sm text-[#686876]">
              Reopen an analysis to review its report and reply drafts.
            </p>
          </div>
        )}

        {!historyOnly ? (
          <section aria-labelledby="how-it-works">
            <h2 id="how-it-works" className="mb-3 text-lg font-semibold">
              Three simple steps
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["1", "Add files and a goal"],
                ["2", "Review progress and findings"],
                ["3", "Edit and approve replies"],
              ].map(([number, label]) => (
                <Card key={number} className="p-4">
                  <span className="text-xs font-semibold text-[#6d4aff]">
                    STEP {number}
                  </span>
                  <p className="mt-1 text-sm font-medium">{label}</p>
                </Card>
              ))}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="recent-analyses">
          <h2 id="recent-analyses" className="mb-3 text-lg font-semibold">
            {historyOnly ? "All analyses" : "Recent analyses"}
          </h2>
          {error ? (
            <div className="space-y-2">
              <ErrorMessage message={error} />
              <Button
                size="sm"
                variant="outline"
                onClick={() => void retryLoadingAnalyses()}
              >
                Retry loading analyses
              </Button>
            </div>
          ) : null}
          {displayed.length === 0 ? (
            <EmptyState
              icon={History}
              title={historyOnly ? "No analyses in history yet" : "No analyses yet"}
              description={
                canPrepare
                  ? "Start a new analysis when you are ready. Completed work will appear here."
                  : "Ask an Admin or Member to prepare an analysis for this workspace."
              }
              action={
                !historyOnly && canPrepare ? (
                  <Button onClick={startNewAnalysis}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New analysis
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {displayed.map((analysis) => (
                <Card
                  key={analysis.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{analysis.goal}</p>
                    <p className="mt-1 text-sm text-[#686876]">
                      {new Date(analysis.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                    <Badge
                      variant={
                        analysis.status === "succeeded"
                          ? "success"
                          : analysis.status === "failed" || analysis.status === "partial"
                            ? "warning"
                            : "purple"
                      }
                    >
                      {statusLabel(analysis.status)}
                    </Badge>
                    <Button variant="outline" onClick={() => openAnalysis(analysis)}>
                      Open analysis
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6d4aff]">
            Step {visibleStep} of 3
          </p>
          <h2 className="mt-1 text-xl font-semibold">
            {visibleStep === 1 ? "Add files and describe the goal" : null}
            {visibleStep === 2 ? "Review progress" : null}
            {visibleStep === 3
              ? activeAnalysis?.drafts.length
                ? "Review and approve replies"
                : "Review findings and report"
              : null}
          </h2>
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setScreen("home");
            setActiveAnalysis(null);
          }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Home
        </Button>
      </div>

      <ol
        aria-label="Analysis steps"
        className="grid grid-cols-3 gap-2 rounded-2xl border border-[#e6e6ee] bg-white p-3 shadow-sm sm:gap-4 sm:p-4"
      >
        {[
          ["1", "Add files"],
          ["2", "Progress"],
          ["3", "Review replies"],
        ].map(([number, label], index) => {
          const isComplete = index + 1 < visibleStep;
          const isCurrent = index + 1 === visibleStep;
          return (
            <li
              key={number}
              aria-current={isCurrent ? "step" : undefined}
              className="flex min-w-0 items-center gap-2 sm:gap-3"
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  isComplete || isCurrent
                    ? "bg-[#6d4aff] text-white"
                    : "bg-[#f1f0f5] text-[#777684]"
                }`}
              >
                {isComplete ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  number
                )}
              </span>
              <span
                className={`truncate text-xs font-medium sm:text-sm ${
                  isCurrent ? "text-[#18181f]" : "text-[#777684]"
                }`}
              >
                <span className="sm:hidden">
                  {label === "Review replies" ? "Review" : label}
                </span>
                <span className="hidden sm:inline">{label}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {error ? <ErrorMessage message={error} /> : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}

      {visibleStep === 1 ? (
        <Card>
          <CardContent className="space-y-5 p-5 sm:p-6">
            <fieldset disabled={busy} className="min-w-0 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <DocumentPicker
                  title="Complaint files"
                  documents={readyDocuments.filter((document) => document.id !== faqId)}
                  selectedIds={complaintIds}
                  multiple
                  uploading={uploadingRole === "complaint"}
                  uploadingFileName={uploadingFileName}
                  onChange={setComplaintIds}
                  onUpload={(file) => void uploadSource(file, "complaint")}
                  disabled={busy}
                />
                <DocumentPicker
                  title="FAQ"
                  documents={readyDocuments.filter(
                    (document) => !complaintIds.includes(document.id),
                  )}
                  selectedIds={faqId ? [faqId] : []}
                  uploading={uploadingRole === "faq"}
                  uploadingFileName={uploadingFileName}
                  onChange={(ids) => setFaqId(ids[0] ?? "")}
                  onUpload={(file) => void uploadSource(file, "faq")}
                  disabled={busy}
                />
              </div>
              {complaintIds.length > 0 ? (
                <p className="text-sm text-[#686876]" role="status">
                  {selectedComplaintItemCount === null
                    ? "Complaint count will be available after the files are read."
                    : `${selectedComplaintItemCount} complaint${selectedComplaintItemCount === 1 ? "" : "s"} detected.`}
                </p>
              ) : null}
              <div className="space-y-2">
                <label htmlFor="support-goal" className="text-sm font-medium">
                  What would you like help with?
                </label>
                <textarea
                  id="support-goal"
                  rows={3}
                  maxLength={4_000}
                  value={goal}
                  disabled={busy}
                  onChange={(event) => setGoal(event.currentTarget.value)}
                  placeholder="For example: respond to billing complaints using our FAQ."
                  aria-describedby={
                    startingAnalysis || checkingStartStatus
                      ? "analysis-start-status"
                      : undefined
                  }
                  className="w-full rounded-lg border border-[#d9d8e2] bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d4aff]/40 disabled:bg-[#f8f8fa] disabled:text-[#545363]"
                />
                {startingAnalysis || checkingStartStatus ? (
                  <p
                    id="analysis-start-status"
                    role="status"
                    className="flex items-center gap-2 text-sm text-[#5e5d6e]"
                  >
                    <LoaderCircle
                      className="h-4 w-4 animate-spin text-[#6d4aff]"
                      aria-hidden="true"
                    />
                    {startingAnalysis
                      ? "Starting analysis. Your goal and selected files are saved here."
                      : "Checking History for your analysis."}
                  </p>
                ) : null}
              </div>
              <Button
                size="lg"
                disabled={
                  busy ||
                  complaintIds.length === 0 ||
                  !faqId ||
                  !goal.trim() ||
                  !complaintIds.every((id) =>
                    readyDocuments.some((doc) => doc.id === id),
                  ) ||
                  !readyDocuments.some((doc) => doc.id === faqId)
                }
                onClick={() =>
                  void (analysisStartTimedOut
                    ? checkTimedOutAnalysis()
                    : createAnalysis())
                }
              >
                {startingAnalysis ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : checkingStartStatus ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : uploadingRole ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                )}
                {startingAnalysis
                  ? "Starting analysis..."
                  : checkingStartStatus
                    ? "Checking History..."
                    : uploadingRole
                      ? "Uploading files..."
                      : analysisStartTimedOut
                        ? "Check History"
                        : analysisStartFailed
                          ? "Retry analysis"
                          : "Review progress"}
              </Button>
            </fieldset>
          </CardContent>
        </Card>
      ) : null}

      {visibleStep === 2 && activeAnalysis ? (
        <Card>
          <CardHeader>
            <CardTitle>{statusLabel(activeAnalysis.status)}</CardTitle>
            <div className="rounded-lg border border-[#e6e6ee] bg-[#fafafe] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#686876]">
                Analysis goal
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-[#18181f]">
                {activeAnalysis.goal}
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol aria-label="Analysis progress" className="space-y-3">
              {progressSteps(activeAnalysis, clockNow).map((progress) => (
                <li
                  key={progress.id}
                  className="flex min-h-[68px] items-center gap-3 rounded-xl border border-[#e9e7f0] bg-white p-3 text-sm sm:p-4"
                  data-status={progress.status}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f2effc] text-[#6d4aff]">
                    {progress.status === "done" ? (
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    ) : progress.status === "running" ? (
                      <LoaderCircle
                        className="h-5 w-5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : progress.status === "failed" ? (
                      <XCircle
                        className="h-5 w-5 text-amber-700"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle className="h-5 w-5 text-[#9896a5]" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-[#18181f]">
                      {progress.label}
                    </span>
                    <span className="mt-0.5 block text-xs capitalize text-[#686876]">
                      {progressStatusLabel(progress, activeAnalysis)}
                    </span>
                  </span>
                  <span className="w-28 shrink-0 text-right text-xs text-[#686876]">
                    {progress.elapsedMs === null
                      ? "—"
                      : ` · ${formatElapsed(progress.elapsedMs)}`}
                  </span>
                </li>
              ))}
            </ol>
            {activeAnalysis.complaintItemCount !== null ? (
              <p className="text-sm font-medium text-[#42414f]" role="status">
                {activeAnalysis.drafts.length} of {activeAnalysis.complaintItemCount}{" "}
                reply drafts ready.
              </p>
            ) : null}
            {activeAnalysis.drafts.length > 0 ? (
              <section aria-label="Reply drafts ready" className="space-y-2">
                {activeAnalysis.drafts.map((draft, index) => (
                  <div
                    key={draft.id}
                    className="rounded-lg border border-[#e6e6ee] bg-white p-3"
                  >
                    <p className="text-xs font-medium text-[#686876]">
                      Reply draft {index + 1} · not sent
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-[#18181f]">
                      {draft.content}
                    </p>
                  </div>
                ))}
              </section>
            ) : null}
            {needsHumanFindings(activeAnalysis).length > 0 ? (
              <section
                aria-label="Complaints needing human review"
                className="space-y-2"
              >
                <h3 className="text-sm font-semibold text-amber-900">
                  Needs human review
                </h3>
                {needsHumanFindings(activeAnalysis).map((finding) => (
                  <div
                    key={finding.complaintItemId}
                    className="rounded-lg border border-amber-200 bg-amber-50 p-3"
                  >
                    <p className="text-xs font-medium text-amber-900">
                      Complaint · no reply draft was prepared
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-amber-950">
                      {finding.excerpt}
                    </p>
                  </div>
                ))}
              </section>
            ) : null}
            {isActive(activeAnalysis) ? (
              <p aria-live="polite" className="text-sm text-[#686876]">
                This may take a little while. You can leave this page and return from
                History.
              </p>
            ) : null}
            {["partial", "failed"].includes(activeAnalysis.status) ? (
              <Card role="alert" className="space-y-3 border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-medium text-amber-950">
                  {failureMessage(activeAnalysis)}
                </p>
                <p className="text-sm text-amber-900">
                  {savedStateMessage(activeAnalysis)}
                </p>
                {canPrepare ? (
                  <Button disabled={busy} onClick={() => void retryFailedStep()}>
                    {busy ? "Retrying..." : "Retry"}
                  </Button>
                ) : (
                  <p className="text-sm text-amber-900">
                    Ask an Admin or Member to retry this analysis.
                  </p>
                )}
              </Card>
            ) : null}
            {activeAnalysis.status === "succeeded" &&
            activeAnalysis.drafts.length === 0 ? (
              <p role="status" className="text-sm text-[#686876]">
                The analysis finished, but no reply drafts were produced. Your files and
                results are saved.
              </p>
            ) : null}
            {canReview(activeAnalysis) ? (
              <Button size="lg" onClick={() => setStep(3)}>
                {activeAnalysis.drafts.length > 0
                  ? "Review reply drafts"
                  : "Review report"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {visibleStep === 3 && activeAnalysis && canReview(activeAnalysis) ? (
        <div className="space-y-4">
          {activeAnalysis.report ? (
            <Card>
              <CardHeader>
                <CardTitle>Findings and report</CardTitle>
                <p className="text-sm text-[#686876]">
                  {activeAnalysis.report.summary}
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  variant="outline"
                  onClick={() => downloadSupportReport(activeAnalysis)}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download report
                </Button>
                {activeAnalysis.report.findings.map((finding, index) => (
                  <div
                    key={`${finding.sourceId}-${index}`}
                    className="rounded-lg border border-[#e6e6ee] p-3"
                  >
                    <p className="text-sm font-medium">{finding.claim}</p>
                    {finding.needsHuman ? (
                      <p className="mt-1 text-xs font-semibold text-amber-800">
                        Needs human review
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-[#686876]">
                      {finding.sourceRole === "faq"
                        ? "FAQ evidence"
                        : "Complaint detail"}{" "}
                      · “{finding.excerpt}”
                    </p>
                  </div>
                ))}
                {activeAnalysis.report.warnings.map((warning) => (
                  <p key={warning} className="text-sm text-amber-800">
                    {warning}
                  </p>
                ))}
                {activeAnalysis.report.missingKnowledge ? (
                  <p role="alert" className="text-sm text-amber-800">
                    No approved FAQ evidence was available. Review the report carefully.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Card role="alert" className="p-5 text-sm text-amber-800">
              The report is unavailable. Your reply drafts are still saved.
            </Card>
          )}

          {needsHumanFindings(activeAnalysis).length > 0 ? (
            <section aria-label="Complaints needing human review">
              <Card>
                <CardHeader>
                  <CardTitle>Needs human review</CardTitle>
                  <CardDescription>
                    These complaints could not be answered safely from the FAQ.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {needsHumanFindings(activeAnalysis).map((finding) => (
                    <div
                      key={finding.complaintItemId}
                      className="rounded-lg border border-amber-200 bg-amber-50 p-3"
                    >
                      <p className="text-sm font-medium text-amber-950">
                        {finding.excerpt}
                      </p>
                      <p className="mt-1 text-xs text-amber-900">
                        No safe reply draft was produced.
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </section>
          ) : null}

          {activeAnalysis.drafts.length > 0 ? (
            <div className="space-y-4">
              {activeAnalysis.drafts.map((draft, index) => {
                const customerFinding = activeAnalysis.report?.findings.find(
                  (finding) =>
                    finding.complaintItemId === draft.complaintItemId &&
                    finding.sourceRole === "complaint",
                );
                return (
                  <ReplyReviewCard
                    key={draft.id}
                    draft={draft}
                    index={index}
                    customerMessage={
                      customerFinding?.excerpt ?? "Complaint details are unavailable."
                    }
                    needsHuman={
                      Boolean(customerFinding?.needsHuman) ||
                      draft.unsupportedClaims.length > 0
                    }
                    canEdit={canPrepare}
                    canDecide={canDecide}
                    busy={busy}
                    onSave={(content, decision) =>
                      saveDraft(draft, content, decision)
                    }
                  />
                );
              })}
            </div>
          ) : (
            <Card className="p-5 text-sm text-[#686876]">
              No reply drafts were produced.
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ReplyReviewCard({
  draft,
  index,
  customerMessage,
  needsHuman,
  canEdit,
  canDecide,
  busy,
  onSave,
}: {
  readonly draft: ReplyDraftDto;
  readonly index: number;
  readonly customerMessage: string;
  readonly needsHuman: boolean;
  readonly canEdit: boolean;
  readonly canDecide: boolean;
  readonly busy: boolean;
  readonly onSave: (
    content: string,
    decision?: "approved" | "rejected",
  ) => Promise<boolean>;
}) {
  const [content, setContent] = useState(draft.content);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing || draft.status !== "draft") {
      setContent(draft.content);
      if (editing) setEditing(false);
    }
  }, [draft.content, draft.status, editing]);

  const isEditable = editing && draft.status === "draft";

  async function save(decision?: "approved" | "rejected") {
    const saved = await onSave(content, decision);
    if (saved && decision) setEditing(false);
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <div>
          <CardTitle>Reply draft {index + 1}</CardTitle>
          <CardDescription className="mt-1">
            Prepared reply · never sent automatically
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {needsHuman ? <Badge variant="warning">Needs human review</Badge> : null}
          <Badge
            variant={
              draft.status === "approved"
                ? "success"
                : draft.status === "rejected"
                  ? "destructive"
                  : "default"
            }
          >
            {draft.status.replaceAll("_", " ")}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="min-w-0 rounded-xl border border-[#e9e7f0] bg-[#fafafe] p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#686876]">
              Customer message
            </h4>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#302f3b]">
              {customerMessage}
            </p>
          </section>
          <section className="min-w-0">
            <label
              htmlFor={`reply-draft-${draft.id}`}
              className="text-xs font-semibold uppercase tracking-wide text-[#686876]"
            >
              Reply {isEditable ? "editor" : "draft"}
            </label>
            <textarea
              id={`reply-draft-${draft.id}`}
              rows={6}
              maxLength={10_000}
              readOnly={!isEditable}
              value={content}
              onChange={(event) => setContent(event.currentTarget.value)}
              className="mt-2 min-h-36 w-full resize-y rounded-xl border border-[#d9d8e2] bg-white px-3 py-2.5 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d4aff]/40 read-only:bg-[#f5f5f8]"
            />
          </section>
        </div>

        {draft.evidence.length > 0 ? (
          <section className="rounded-xl border border-[#dfd7fa] bg-[#faf8ff] p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#5b3be0]">
              FAQ evidence
            </h4>
            <ul className="mt-2 space-y-2">
              {draft.evidence.map((evidence) => (
                <li
                  key={`${evidence.sourceId}-${evidence.excerpt}`}
                  className="border-l-2 border-[#b6a6f5] pl-3 text-sm leading-relaxed text-[#454253]"
                >
                  {evidence.excerpt}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {draft.unsupportedClaims.length > 0 ? (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
          >
            <p className="font-medium">Review unsupported claims before approval</p>
            <ul className="mt-1 list-disc pl-5">
              {draft.unsupportedClaims.map((claim) => (
                <li key={claim}>{claim}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-[#efeff4] pt-4 sm:flex-row sm:justify-end">
          {canEdit && draft.status === "draft" ? (
            editing ? (
              <>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setContent(draft.content);
                    setEditing(false);
                  }}
                >
                  Cancel edit
                </Button>
                <Button disabled={busy} onClick={() => void save()}>
                  {busy ? "Saving..." : "Save draft"}
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
            )
          ) : null}
          {canDecide && draft.status === "draft" ? (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void save("rejected")}
                className="text-rose-700 hover:bg-rose-50"
              >
                Reject
              </Button>
              <Button disabled={busy} onClick={() => void save("approved")}>
                {busy ? "Saving..." : "Approve"}
              </Button>
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function DocumentPicker({
  title,
  documents,
  selectedIds,
  multiple = false,
  uploading,
  uploadingFileName,
  onChange,
  onUpload,
  disabled,
}: {
  readonly title: string;
  readonly documents: readonly DocumentDto[];
  readonly selectedIds: readonly string[];
  readonly multiple?: boolean;
  readonly uploading: boolean;
  readonly uploadingFileName: string;
  readonly onChange: (ids: string[]) => void;
  readonly onUpload: (file: File | undefined) => void;
  readonly disabled: boolean;
}) {
  const inputId = title === "FAQ" ? "faq-upload" : "complaint-upload";
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    onUpload(event.dataTransfer.files[0]);
  }

  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border border-[#e6e6ee] p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <ul className="max-h-44 space-y-1 overflow-y-auto">
        {documents.map((document) => (
          <li key={document.id}>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-[#f7f6fb] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#6d4aff]">
              <input
                type={multiple ? "checkbox" : "radio"}
                name={multiple ? `${inputId}-files` : inputId}
                checked={selectedIds.includes(document.id)}
                disabled={disabled}
                onChange={(event) => {
                  if (!multiple) {
                    onChange([document.id]);
                    return;
                  }
                  onChange(
                    event.currentTarget.checked
                      ? [...selectedIds, document.id]
                      : selectedIds.filter((id) => id !== document.id),
                  );
                }}
                className="h-4 w-4 shrink-0 accent-[#6d4aff]"
              />
              <span className="min-w-0 flex-1 truncate">{document.filename}</span>
              {selectedIds.includes(document.id) ? (
                <span className="shrink-0 rounded-full bg-[#f2effc] px-2 py-0.5 text-[11px] font-medium text-[#5b3be0]">
                  Selected
                </span>
              ) : null}
            </label>
          </li>
        ))}
      </ul>
      {documents.length === 0 ? (
        <p className="text-xs text-[#686876]">
          No ready files yet. Upload a PDF, DOCX, or TXT file.
        </p>
      ) : null}
      {selectedIds.length > 0 ? (
        <p className="text-xs text-[#686876]">
          {selectedIds.length} {selectedIds.length === 1 ? "file" : "files"} selected
        </p>
      ) : null}
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-4 text-center transition-colors ${
          dragging
            ? "border-[#6d4aff] bg-[#f2effc]"
            : "border-[#d7d5e0] bg-[#fafafe] hover:border-[#9b88ee] hover:bg-[#f7f5ff]"
        }`}
      >
        <FileUp className="h-5 w-5 text-[#6d4aff]" aria-hidden="true" />
        <span className="text-sm font-medium text-[#302d3b]">
          Drop a file here or choose to browse
        </span>
        <span className="text-xs text-[#686876]">PDF, DOCX, or TXT · max 4 MB</span>
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        disabled={disabled}
        aria-label={`Choose ${title.toLowerCase()} to upload`}
        onChange={(event) => {
          onUpload(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
        className="sr-only"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="md"
          variant="outline"
          disabled={disabled}
          aria-controls={inputId}
          onClick={() => inputRef.current?.click()}
        >
          Browse files
        </Button>
        {uploading ? (
          <div className="min-w-36 flex-1" role="status" aria-live="polite">
            <p className="truncate text-xs font-medium text-[#545363]">
              Uploading {uploadingFileName}
            </p>
            <progress
              className="mt-2 h-2 w-full accent-[#6d4aff]"
              aria-label={`Uploading ${uploadingFileName}`}
              max={100}
            />
          </div>
        ) : null}
      </div>
      <p className="text-xs text-[#777684]">Maximum file size: 4,000,000 bytes.</p>
    </fieldset>
  );
}

function ErrorMessage({ message }: { readonly message: string }) {
  return (
    <p
      role="alert"
      className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
    >
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}
