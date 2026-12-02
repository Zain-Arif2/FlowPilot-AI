"use client";

import { useEffect, useState } from "react";
import {
  AiUsageTodaySchema,
  SupportAnalysisListSchema,
  type SupportAnalysisDto,
  type Workspace,
} from "@flowpilot/shared";
import { CheckSquare, Inbox, Settings } from "lucide-react";
import { apiRequest, getErrorMessage } from "../../lib/api.js";
import { Button } from "../../components/ui/button.js";
import { Card } from "../../components/ui/card.js";
import { EmptyState } from "../../components/ui/empty-state.js";
import { Skeleton } from "../../components/ui/skeleton.js";
import type { AppView } from "../../components/layout/app-shell.js";

interface LoadState<T> {
  readonly workspaceId: string;
  readonly data: T | null;
  readonly loading: boolean;
  readonly error: string;
}

interface DraftTotals {
  readonly approved: number;
  readonly rejected: number;
  readonly awaitingReview: number;
  readonly needsHuman: number;
}

function countDrafts(analyses: readonly SupportAnalysisDto[]): DraftTotals {
  const drafts = analyses.flatMap((analysis) =>
    analysis.drafts.map((draft) => {
      const finding = draft.complaintItemId
        ? analysis.report?.findings.find(
            (item) =>
              item.complaintItemId === draft.complaintItemId &&
              item.sourceRole === "complaint",
          )
        : undefined;
      return {
        status: draft.status,
        needsHuman: Boolean(finding?.needsHuman) || draft.unsupportedClaims.length > 0,
      };
    }),
  );
  return {
    approved: drafts.filter((draft) => draft.status === "approved").length,
    rejected: drafts.filter((draft) => draft.status === "rejected").length,
    awaitingReview: drafts.filter((draft) => draft.status === "draft").length,
    needsHuman: drafts.filter((draft) => draft.needsHuman).length,
  };
}

function localDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function SummaryCard({
  label,
  value,
  description,
}: {
  readonly label: string;
  readonly value: string | number;
  readonly description?: string;
}) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <p className="text-sm font-medium text-[#686876]">{label}</p>
      <p className="mt-2 break-words text-2xl font-semibold tracking-tight text-[#18181f]">
        {value}
      </p>
      {description ? (
        <p className="mt-1 text-xs text-[#7b7a89]">{description}</p>
      ) : null}
    </Card>
  );
}

export function WorkspaceOverview({
  workspace,
  onNavigate,
}: {
  readonly workspace: Workspace;
  readonly onNavigate: (view: AppView) => void;
}) {
  const canViewAiUsage = workspace.role === "admin" || workspace.role === "member";
  const [reloadVersion, setReloadVersion] = useState(0);
  const [analysisState, setAnalysisState] = useState<LoadState<SupportAnalysisDto[]>>({
    workspaceId: "",
    data: null,
    loading: true,
    error: "",
  });
  const [usageState, setUsageState] = useState<
    LoadState<ReturnType<typeof AiUsageTodaySchema.parse>>
  >({
    workspaceId: "",
    data: null,
    loading: true,
    error: "",
  });

  useEffect(() => {
    let active = true;
    const workspacePath = `/workspaces/${encodeURIComponent(workspace.id)}`;
    setAnalysisState({
      workspaceId: workspace.id,
      data: null,
      loading: true,
      error: "",
    });
    void apiRequest(`${workspacePath}/analyses`, SupportAnalysisListSchema)
      .then((analyses) => {
        if (active) {
          setAnalysisState({
            workspaceId: workspace.id,
            data: analyses,
            loading: false,
            error: "",
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAnalysisState({
            workspaceId: workspace.id,
            data: null,
            loading: false,
            error: getErrorMessage(error),
          });
        }
      });

    if (canViewAiUsage) {
      setUsageState({
        workspaceId: workspace.id,
        data: null,
        loading: true,
        error: "",
      });
      void apiRequest(`${workspacePath}/usage/ai`, AiUsageTodaySchema)
        .then((usage) => {
          if (active) {
            setUsageState({
              workspaceId: workspace.id,
              data: usage,
              loading: false,
              error: "",
            });
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setUsageState({
              workspaceId: workspace.id,
              data: null,
              loading: false,
              error: getErrorMessage(error),
            });
          }
        });
    } else {
      setUsageState({
        workspaceId: workspace.id,
        data: null,
        loading: false,
        error: "",
      });
    }

    return () => {
      active = false;
    };
  }, [canViewAiUsage, reloadVersion, workspace.id]);

  const currentAnalysisState =
    analysisState.workspaceId === workspace.id
      ? analysisState
      : { workspaceId: workspace.id, data: null, loading: true, error: "" };
  const currentUsageState =
    usageState.workspaceId === workspace.id
      ? usageState
      : { workspaceId: workspace.id, data: null, loading: true, error: "" };
  const analyses = currentAnalysisState.data;
  const draftTotals = analyses ? countDrafts(analyses) : null;
  const lastAnalysis = analyses?.reduce<SupportAnalysisDto | null>(
    (latest, analysis) =>
      !latest || analysis.createdAt > latest.createdAt ? analysis : latest,
    null,
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-[#6d4aff]">
          {workspace.name}
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#18181f]">
          Workspace overview
        </h2>
        <p className="mt-1 text-sm text-[#686876]">
          Read-only summary of support analyses and reply review.
        </p>
      </header>

      {currentAnalysisState.error ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 sm:flex-row sm:items-center"
        >
          <span>Could not load workspace analyses: {currentAnalysisState.error}</span>
          <Button
            variant="outline"
            onClick={() => setReloadVersion((version) => version + 1)}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {currentAnalysisState.loading ? (
        <div
          role="status"
          aria-label="Loading workspace overview"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index} className="p-4 sm:p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-8 w-12" />
              <Skeleton className="mt-2 h-3 w-28" />
            </Card>
          ))}
        </div>
      ) : currentAnalysisState.error ? null : (
        <>
          <section
            aria-label="Analysis and reply summary"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
          >
            <SummaryCard
              label="Total analyses"
              value={analyses?.length ?? 0}
              description="In this workspace"
            />
            <SummaryCard label="Approved drafts" value={draftTotals?.approved ?? 0} />
            <SummaryCard label="Rejected drafts" value={draftTotals?.rejected ?? 0} />
            <SummaryCard
              label="Awaiting review"
              value={draftTotals?.awaitingReview ?? 0}
            />
            <SummaryCard
              label="Needs human"
              value={draftTotals?.needsHuman ?? 0}
              description="Flagged by analysis"
            />
            <SummaryCard
              label="Last analysis"
              value={lastAnalysis ? localDateTime(lastAnalysis.createdAt) : "—"}
              description={lastAnalysis ? "Local date and time" : "No analyses yet"}
            />
          </section>

          {analyses?.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No analyses yet"
              description="Start an analysis from Home to see workspace activity here."
              action={<Button onClick={() => onNavigate("home")}>Go to Home</Button>}
            />
          ) : null}
        </>
      )}

      {canViewAiUsage ? (
        <section aria-labelledby="ai-usage-heading">
          <h3
            id="ai-usage-heading"
            className="mb-3 text-lg font-semibold text-[#18181f]"
          >
            AI usage today
          </h3>
          {currentUsageState.loading ? (
            <Card
              role="status"
              aria-label="Loading AI usage"
              className="grid gap-4 p-5 sm:grid-cols-2"
            >
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </Card>
          ) : currentUsageState.error ? (
            <div
              role="alert"
              className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 sm:flex-row sm:items-center"
            >
              <span>Could not load AI usage: {currentUsageState.error}</span>
              <Button
                variant="outline"
                onClick={() => setReloadVersion((version) => version + 1)}
              >
                Retry
              </Button>
            </div>
          ) : currentUsageState.data ? (
            <Card className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              <div>
                <p className="text-sm font-medium text-[#686876]">Calls used</p>
                <p className="mt-1 text-2xl font-semibold text-[#18181f]">
                  {currentUsageState.data.callsUsed}
                  <span className="ml-1 text-base font-normal text-[#686876]">
                    / {currentUsageState.data.dailyLimit}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-sm font-medium text-[#686876]">Calls remaining</p>
                <p className="mt-1 text-2xl font-semibold text-[#18181f]">
                  {currentUsageState.data.callsRemaining}
                </p>
                <p className="mt-1 text-xs text-[#7b7a89]">
                  Resets at {localDateTime(currentUsageState.data.resetsAt)} local time
                </p>
              </div>
            </Card>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="workspace-tools-heading">
        <h3
          id="workspace-tools-heading"
          className="mb-3 text-lg font-semibold text-[#18181f]"
        >
          Workspace tools
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h4 className="font-semibold text-[#18181f]">Approval Center</h4>
              <p className="mt-1 text-sm text-[#686876]">
                Review report approvals and support reply decisions.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => onNavigate("approvals")}
              className="w-full sm:w-auto"
            >
              <CheckSquare className="h-4 w-4" aria-hidden="true" />
              Open
            </Button>
          </Card>
          <Card className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h4 className="font-semibold text-[#18181f]">Settings</h4>
              <p className="mt-1 text-sm text-[#686876]">
                Manage your workspace and account settings.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => onNavigate("settings")}
              className="w-full sm:w-auto"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              Open
            </Button>
          </Card>
        </div>
      </section>
    </div>
  );
}
