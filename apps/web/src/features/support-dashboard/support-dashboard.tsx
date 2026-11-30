"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ReplyDraftSchema,
  SupportAnalysisCreateRequestSchema,
  SupportAnalysisListSchema,
  SupportAnalysisSchema,
  type DocumentDto,
  type ReplyDraftDto,
  type SupportAnalysisDto,
  type Workspace,
} from "@flowpilot/shared";
import { AlertCircle, ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { apiRequest, getErrorMessage } from "../../lib/api.js";
import { Button } from "../../components/ui/button.js";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card.js";
import { Skeleton } from "../../components/ui/skeleton.js";
import { mediaTypeFor, uploadWorkspaceDocument } from "../documents/upload.js";
import { SAMPLE_COMPLAINT, SAMPLE_FAQ } from "./sample-data.js";

type Screen = "home" | "wizard";
type Step = 1 | 2 | 3;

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

export function SupportDashboard({
  workspace,
  documents,
  onReload,
  historyOnly = false,
}: SupportDashboardProps) {
  const [analyses, setAnalyses] = useState<SupportAnalysisDto[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<SupportAnalysisDto | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [step, setStep] = useState<Step>(1);
  const [goal, setGoal] = useState("");
  const [complaintIds, setComplaintIds] = useState<string[]>([]);
  const [faqId, setFaqId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draftIndex, setDraftIndex] = useState(0);
  const [draftContent, setDraftContent] = useState("");

  const workspacePath = `/workspaces/${encodeURIComponent(workspace.id)}`;
  const readyDocuments = useMemo(
    () => documents.filter((document) => document.status === "ready"),
    [documents],
  );
  const currentDraft = activeAnalysis?.drafts[draftIndex] ?? null;
  const canPrepare = workspace.role !== "reviewer";
  const canDecide = workspace.role === "admin" || workspace.role === "reviewer";

  const reloadAnalyses = useCallback(async () => {
    const list = await apiRequest(
      `${workspacePath}/analyses`,
      SupportAnalysisListSchema,
    );
    setAnalyses(list);
    setActiveAnalysis((current) =>
      current ? (list.find((analysis) => analysis.id === current.id) ?? current) : null,
    );
  }, [workspacePath]);

  useEffect(() => {
    let active = true;
    apiRequest(`${workspacePath}/analyses`, SupportAnalysisListSchema)
      .then((list) => {
        if (active) setAnalyses(list);
      })
      .catch((cause: unknown) => {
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
    setDraftContent(currentDraft?.content ?? "");
  }, [activeAnalysis?.id, currentDraft?.id, currentDraft?.content]);

  function startNewAnalysis() {
    setActiveAnalysis(null);
    setComplaintIds([]);
    setFaqId("");
    setGoal("");
    setError("");
    setNotice("");
    setStep(1);
    setDraftIndex(0);
    setScreen("wizard");
  }

  async function uploadSource(file: File | undefined, role: "complaint" | "faq") {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!mediaTypeFor(file)) throw new Error("Choose a PDF, DOCX, or TXT file.");
      const uploaded = await uploadWorkspaceDocument(workspace.id, file);
      if (role === "faq") setFaqId(uploaded.id);
      else setComplaintIds((ids) => [...new Set([...ids, uploaded.id])]);
      setNotice(
        `${uploaded.filename} uploaded. It will be available after validation.`,
      );
      await onReload();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function loadSampleData() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const complaint = await uploadWorkspaceDocument(
        workspace.id,
        new File([SAMPLE_COMPLAINT], "sample-complaint.txt", { type: "text/plain" }),
      );
      const faq = await uploadWorkspaceDocument(
        workspace.id,
        new File([SAMPLE_FAQ], "sample-faq.txt", { type: "text/plain" }),
      );
      setComplaintIds([complaint.id]);
      setFaqId(faq.id);
      setGoal("Help resolve this customer complaint using the FAQ.");
      setNotice("Sample files uploaded. Start the analysis once both are ready.");
      await onReload();
      setScreen("wizard");
      setStep(1);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createAnalysis() {
    setBusy(true);
    setError("");
    try {
      const input = SupportAnalysisCreateRequestSchema.parse({
        goal,
        complaintDocumentIds: complaintIds,
        faqDocumentId: faqId,
      });
      const created = await apiRequest(
        `${workspacePath}/analyses`,
        SupportAnalysisSchema,
        { method: "POST", body: input },
      );
      setActiveAnalysis(created);
      setAnalyses((current) => [created, ...current]);
      setStep(2);
      await reloadAnalyses();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function openAnalysis(analysis: SupportAnalysisDto) {
    setActiveAnalysis(analysis);
    setDraftIndex(0);
    setScreen("wizard");
    setStep(isActive(analysis) ? 2 : 3);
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

  async function saveDraft(decision?: "approved" | "rejected") {
    if (!currentDraft) return;
    setBusy(true);
    setError("");
    try {
      let updated = currentDraft;
      if (draftContent.trim() !== currentDraft.content) {
        updated = await apiRequest(
          `${workspacePath}/replies/${encodeURIComponent(currentDraft.id)}`,
          ReplyDraftSchema,
          {
            method: "PATCH",
            body: {
              content: draftContent,
              expectedRevision: currentDraft.revision,
            },
          },
        );
        replaceDraft(updated);
      }
      if (decision) {
        updated = await apiRequest(
          `${workspacePath}/replies/${encodeURIComponent(currentDraft.id)}/decisions`,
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
      } else {
        setNotice("Draft saved.");
      }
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
                <Button size="lg" onClick={startNewAnalysis}>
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
          {error ? <ErrorMessage message={error} /> : null}
          {displayed.length === 0 ? (
            <Card className="p-6 text-sm text-[#686876]">
              No analyses yet. Start one when you are ready.
            </Card>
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
                      {new Date(analysis.updatedAt).toLocaleString()} ·{" "}
                      {statusLabel(analysis.status)}
                    </p>
                  </div>
                  <Button variant="outline" onClick={() => openAnalysis(analysis)}>
                    Open analysis
                  </Button>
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
            Step {step} of 3
          </p>
          <h2 className="mt-1 text-xl font-semibold">
            {step === 1 ? "Add files and describe the goal" : null}
            {step === 2 ? "Review the plan and progress" : null}
            {step === 3 ? "Review and approve replies" : null}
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

      {error ? <ErrorMessage message={error} /> : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}

      {step === 1 ? (
        <Card>
          <CardContent className="space-y-5 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <DocumentPicker
                title="Complaint files"
                documents={readyDocuments}
                selectedIds={complaintIds}
                multiple
                onChange={setComplaintIds}
                onUpload={(file) => void uploadSource(file, "complaint")}
                disabled={busy}
              />
              <DocumentPicker
                title="FAQ"
                documents={readyDocuments}
                selectedIds={faqId ? [faqId] : []}
                onChange={(ids) => setFaqId(ids[0] ?? "")}
                onUpload={(file) => void uploadSource(file, "faq")}
                disabled={busy}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="support-goal" className="text-sm font-medium">
                What would you like help with?
              </label>
              <textarea
                id="support-goal"
                rows={3}
                maxLength={4_000}
                value={goal}
                onChange={(event) => setGoal(event.currentTarget.value)}
                placeholder="For example: respond to billing complaints using our FAQ."
                className="w-full rounded-lg border border-[#d9d8e2] bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d4aff]/40"
              />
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
              onClick={() => void createAnalysis()}
            >
              {busy ? "Starting analysis..." : "Review progress"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {step === 2 && activeAnalysis ? (
        <Card>
          <CardHeader>
            <CardTitle>{statusLabel(activeAnalysis.status)}</CardTitle>
            <p className="text-sm text-[#686876]">{activeAnalysis.goal}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol aria-label="Analysis progress" className="space-y-3">
              {activeAnalysis.tasks.map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between rounded-lg bg-[#f7f6fb] p-3 text-sm"
                >
                  <span>
                    {task.agentId === "research" ? "Reviewing files" : null}
                    {task.agentId === "response" ? "Preparing reply drafts" : null}
                    {task.agentId === "reporting" ? "Preparing the report" : null}
                  </span>
                  <span className="text-[#686876]">
                    {task.status === "succeeded"
                      ? "Complete"
                      : (task.errorCode ?? task.status)}
                  </span>
                </li>
              ))}
              {activeAnalysis.tasks.length === 0 ? (
                <li role="status" className="text-sm text-[#686876]">
                  Waiting for the analysis to start…
                </li>
              ) : null}
            </ol>
            <p aria-live="polite" className="text-sm text-[#686876]">
              This may take a little while. You can leave this page and return from
              History.
            </p>
            <Button
              size="lg"
              disabled={isActive(activeAnalysis)}
              onClick={() => setStep(3)}
            >
              Review results
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {step === 3 && activeAnalysis ? (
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
                {activeAnalysis.report.findings.map((finding, index) => (
                  <div
                    key={`${finding.sourceId}-${index}`}
                    className="rounded-lg border border-[#e6e6ee] p-3"
                  >
                    <p className="text-sm font-medium">{finding.claim}</p>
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
            <Card className="p-5 text-sm text-[#686876]">
              The report is unavailable. Check the task statuses and try again later.
            </Card>
          )}

          {currentDraft ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  Reply {draftIndex + 1} of {activeAnalysis.drafts.length}
                </CardTitle>
                <p className="text-sm text-[#686876]">
                  This is a draft only. It will not be sent.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <label htmlFor="reply-draft" className="sr-only">
                  {canPrepare ? "Edit reply draft" : "Reply draft"}
                </label>
                <textarea
                  id="reply-draft"
                  rows={6}
                  maxLength={10_000}
                  readOnly={!canPrepare}
                  value={draftContent}
                  onChange={(event) => setDraftContent(event.currentTarget.value)}
                  className="w-full rounded-lg border border-[#d9d8e2] bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d4aff]/40 read-only:bg-[#f5f5f8]"
                />
                {currentDraft.evidence.map((evidence) => (
                  <p key={evidence.sourceId} className="text-xs text-[#686876]">
                    FAQ evidence: “{evidence.excerpt}”
                  </p>
                ))}
                {currentDraft.unsupportedClaims.length > 0 ? (
                  <div
                    role="alert"
                    className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    <p className="font-medium">
                      Review these unsupported claims before approval:
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {currentDraft.unsupportedClaims.map((claim) => (
                        <li key={claim}>{claim}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {canPrepare ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void saveDraft()}
                    >
                      Save draft
                    </Button>
                  ) : null}
                  {canDecide ? (
                    <>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => void saveDraft("rejected")}
                      >
                        Reject
                      </Button>
                      <Button disabled={busy} onClick={() => void saveDraft("approved")}>
                        {busy
                          ? "Saving..."
                          : canPrepare
                            ? "Save and approve"
                            : "Approve"}
                      </Button>
                    </>
                  ) : null}
                  {draftIndex > 0 ? (
                    <Button
                      variant="ghost"
                      onClick={() => setDraftIndex((index) => index - 1)}
                    >
                      Previous reply
                    </Button>
                  ) : null}
                  {draftIndex + 1 < activeAnalysis.drafts.length ? (
                    <Button
                      variant="ghost"
                      onClick={() => setDraftIndex((index) => index + 1)}
                    >
                      Next reply
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="p-5 text-sm text-[#686876]">
              No reply drafts were produced. Review the report and task statuses above.
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}

function DocumentPicker({
  title,
  documents,
  selectedIds,
  multiple = false,
  onChange,
  onUpload,
  disabled,
}: {
  readonly title: string;
  readonly documents: readonly DocumentDto[];
  readonly selectedIds: readonly string[];
  readonly multiple?: boolean;
  readonly onChange: (ids: string[]) => void;
  readonly onUpload: (file: File | undefined) => void;
  readonly disabled: boolean;
}) {
  const inputId = title === "FAQ" ? "faq-upload" : "complaint-upload";
  return (
    <div className="space-y-2 rounded-lg border border-[#e6e6ee] p-3">
      <label htmlFor={`${inputId}-select`} className="text-sm font-medium">
        {title}
      </label>
      <select
        id={`${inputId}-select`}
        multiple={multiple}
        value={multiple ? selectedIds : (selectedIds[0] ?? "")}
        onChange={(event) =>
          onChange(
            multiple
              ? Array.from(
                  event.currentTarget.selectedOptions,
                  (option) => option.value,
                )
              : [event.currentTarget.value].filter(Boolean),
          )
        }
        className="min-h-10 w-full rounded-md border border-[#d9d8e2] bg-white px-2 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d4aff]/40"
      >
        {!multiple ? <option value="">Choose a ready FAQ</option> : null}
        {documents.map((document) => (
          <option key={document.id} value={document.id}>
            {document.filename}
          </option>
        ))}
      </select>
      {documents.length === 0 ? (
        <p className="text-xs text-[#686876]">
          No ready files yet. Upload a PDF, DOCX, or TXT file.
        </p>
      ) : null}
      <label htmlFor={inputId} className="sr-only">
        Upload {title.toLowerCase()}
      </label>
      <input
        id={inputId}
        type="file"
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        disabled={disabled}
        onChange={(event) => {
          onUpload(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
        className="block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-[#f3f2f7] file:px-3 file:py-2 file:text-xs file:font-medium"
      />
      <p className="text-xs text-[#777684]">Maximum file size: 4,000,000 bytes.</p>
    </div>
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
