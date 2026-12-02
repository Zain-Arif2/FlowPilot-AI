"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApprovalListSchema,
  DocumentListSchema,
  ExecutionListSchema,
  ReportListSchema,
  WorkflowListSchema,
  type ApprovalDto,
  type DocumentDto,
  type ExecutionDto,
  type ReportDto,
  type WorkflowDto,
} from "@flowpilot/shared";
import { apiRequest, getErrorMessage } from "../lib/api.js";

export type WorkspaceResourceKey =
  | "documents"
  | "workflows"
  | "reports"
  | "approvals"
  | "executions";

type WorkspaceResourceState = {
  readonly workspaceId: string | undefined;
  readonly keys: ReadonlySet<WorkspaceResourceKey>;
};

export interface WorkspaceResources {
  readonly documents: readonly DocumentDto[];
  readonly workflows: readonly WorkflowDto[];
  readonly reports: readonly ReportDto[];
  readonly approvals: readonly ApprovalDto[];
  readonly executions: readonly ExecutionDto[];
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly error: string;
  readonly reload: () => Promise<void>;
  readonly setWorkflows: (
    updater: (current: WorkflowDto[]) => WorkflowDto[],
  ) => void;
  readonly setExecutions: (
    updater: (current: ExecutionDto[]) => ExecutionDto[],
  ) => void;
}

export function useWorkspaceResources(
  workspaceId: string | undefined,
  requestedResources: readonly WorkspaceResourceKey[],
): WorkspaceResources {
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDto[]>([]);
  const [reports, setReports] = useState<ReportDto[]>([]);
  const [approvals, setApprovals] = useState<ApprovalDto[]>([]);
  const [executions, setExecutions] = useState<ExecutionDto[]>([]);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<
    string | undefined
  >(undefined);
  const loadedWorkspaceIdRef = useRef<string | undefined>(undefined);
  const [loadedResources, setLoadedResources] = useState<WorkspaceResourceState>({
    workspaceId: undefined,
    keys: new Set(),
  });
  const [settledResources, setSettledResources] = useState<WorkspaceResourceState>({
    workspaceId: undefined,
    keys: new Set(),
  });
  const [refreshing, setRefreshing] = useState(false);
  const [resourceError, setResourceError] = useState<{
    readonly workspaceId: string | undefined;
    readonly message: string;
  }>({ workspaceId: undefined, message: "" });
  const requestVersion = useRef(0);
  const requestWorkspaceId = useRef(workspaceId);
  const inFlightRequests = useRef(new Map<string, Promise<void>>());

  const loadResources = useCallback(
    async (force: boolean) => {
      if (requestWorkspaceId.current !== workspaceId) {
        requestWorkspaceId.current = workspaceId;
        requestVersion.current += 1;
        inFlightRequests.current.clear();
      }
      const currentRequestVersion = requestVersion.current;
      const requestKey = `${workspaceId ?? ""}:${requestedResources.join(",")}`;
      const existingRequest = inFlightRequests.current.get(requestKey);
      if (existingRequest) {
        await existingRequest;
        return;
      }

      const request = (async () => {
        if (!workspaceId) {
          if (
            loadedWorkspaceIdRef.current === undefined &&
            loadedResources.workspaceId === undefined
          ) {
            return;
          }
          setDocuments([]);
          setWorkflows([]);
          setReports([]);
          setApprovals([]);
          setExecutions([]);
          loadedWorkspaceIdRef.current = undefined;
          setLoadedWorkspaceId(undefined);
          setLoadedResources({ workspaceId: undefined, keys: new Set() });
          setSettledResources({ workspaceId: undefined, keys: new Set() });
          setRefreshing(false);
          setResourceError({ workspaceId: undefined, message: "" });
          return;
        }

        const hasCachedData = loadedWorkspaceIdRef.current === workspaceId;
        const cachedKeys =
          loadedResources.workspaceId === workspaceId
            ? loadedResources.keys
            : new Set<WorkspaceResourceKey>();
        const keysToLoad = force
          ? requestedResources
          : requestedResources.filter((key) => !cachedKeys.has(key));
        if (keysToLoad.length === 0) return;

        setRefreshing(hasCachedData);
        setResourceError({ workspaceId, message: "" });
        try {
          const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
          const [docs, wfs, reps, apps, execs] = await Promise.all([
            keysToLoad.includes("documents")
              ? apiRequest(`${base}/documents`, DocumentListSchema)
              : Promise.resolve(null),
            keysToLoad.includes("workflows")
              ? apiRequest(`${base}/workflows`, WorkflowListSchema)
              : Promise.resolve(null),
            keysToLoad.includes("reports")
              ? apiRequest(`${base}/reports`, ReportListSchema)
              : Promise.resolve(null),
            keysToLoad.includes("approvals")
              ? apiRequest(`${base}/approvals`, ApprovalListSchema)
              : Promise.resolve(null),
            keysToLoad.includes("executions")
              ? apiRequest(`${base}/executions`, ExecutionListSchema)
              : Promise.resolve(null),
          ]);
          if (currentRequestVersion !== requestVersion.current) return;

          const sameWorkspace = loadedWorkspaceIdRef.current === workspaceId;
          if (!sameWorkspace) {
            setDocuments(docs ?? []);
            setWorkflows(wfs ?? []);
            setReports(reps ?? []);
            setApprovals(apps ?? []);
            setExecutions(execs ?? []);
          } else {
            if (docs !== null) setDocuments(docs);
            if (wfs !== null) setWorkflows(wfs);
            if (reps !== null) setReports(reps);
            if (apps !== null) setApprovals(apps);
            if (execs !== null) setExecutions(execs);
          }

          setLoadedResources((current) => {
            const nextKeys = new Set(
              current.workspaceId === workspaceId ? current.keys : [],
            );
            for (const key of keysToLoad) nextKeys.add(key);
            return { workspaceId, keys: nextKeys };
          });
          loadedWorkspaceIdRef.current = workspaceId;
          setLoadedWorkspaceId(workspaceId);
        } catch (err) {
          if (currentRequestVersion !== requestVersion.current) return;
          setResourceError({ workspaceId, message: getErrorMessage(err) });
        } finally {
          if (currentRequestVersion === requestVersion.current) {
            setSettledResources((current) => {
              const nextKeys = new Set(
                current.workspaceId === workspaceId ? current.keys : [],
              );
              for (const key of keysToLoad) nextKeys.add(key);
              return { workspaceId, keys: nextKeys };
            });
            setRefreshing(false);
          }
        }
      })();
      inFlightRequests.current.set(requestKey, request);
      try {
        await request;
      } finally {
        if (inFlightRequests.current.get(requestKey) === request) {
          inFlightRequests.current.delete(requestKey);
        }
      }
    },
    [loadedResources, requestedResources, workspaceId],
  );

  const reload = useCallback(() => loadResources(true), [loadResources]);

  useEffect(() => {
    void loadResources(false);
  }, [loadResources]);

  useEffect(() => {
    if (
      !workspaceId ||
      !requestedResources.includes("documents") ||
      !documents.some(
        (document) =>
          document.status === "uploading" || document.status === "validating",
      )
    ) {
      return;
    }

    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    const pollDocuments = async () => {
      try {
        const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
        const current = await apiRequest(
          `${base}/documents`,
          DocumentListSchema,
        );
        if (active) setDocuments(current);
      } catch (err) {
        if (active) {
          setResourceError({ workspaceId, message: getErrorMessage(err) });
        }
      }

      if (active) {
        timeout = setTimeout(() => void pollDocuments(), 2_000);
      }
    };

    timeout = setTimeout(() => void pollDocuments(), 2_000);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [documents, requestedResources, workspaceId]);

  const hasActiveExecutions = executions.some(
    (execution) => execution.status === "queued" || execution.status === "running",
  );

  useEffect(() => {
    if (
      !workspaceId ||
      !requestedResources.includes("executions") ||
      !hasActiveExecutions
    ) {
      return;
    }

    let active = true;
    let requestInFlight = false;
    const pollExecutions = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const current = await apiRequest(
          `/workspaces/${encodeURIComponent(workspaceId)}/executions`,
          ExecutionListSchema,
        );
        if (active) setExecutions(current);
      } catch (err) {
        if (active) {
          setResourceError({ workspaceId, message: getErrorMessage(err) });
        }
      } finally {
        requestInFlight = false;
      }
    };

    void pollExecutions();
    const interval = setInterval(() => void pollExecutions(), 2_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [hasActiveExecutions, requestedResources, workspaceId]);

  const hasCurrentWorkspaceData =
    workspaceId !== undefined &&
    loadedWorkspaceId === workspaceId &&
    requestedResources.every((key) => loadedResources.keys.has(key));
  const visibleDocuments = hasCurrentWorkspaceData ? documents : [];
  const visibleWorkflows = hasCurrentWorkspaceData ? workflows : [];
  const visibleReports = hasCurrentWorkspaceData ? reports : [];
  const visibleApprovals = hasCurrentWorkspaceData ? approvals : [];
  const visibleExecutions = hasCurrentWorkspaceData ? executions : [];
  const loading =
    workspaceId !== undefined &&
    requestedResources.some((key) => {
      const isLoaded =
        loadedResources.workspaceId === workspaceId &&
        loadedResources.keys.has(key);
      const isSettled =
        settledResources.workspaceId === workspaceId &&
        settledResources.keys.has(key);
      return !isLoaded && !isSettled;
    });
  const error =
    resourceError.workspaceId === workspaceId ? resourceError.message : "";

  return {
    documents: visibleDocuments,
    workflows: visibleWorkflows,
    reports: visibleReports,
    approvals: visibleApprovals,
    executions: visibleExecutions,
    loading,
    refreshing: hasCurrentWorkspaceData && refreshing,
    error,
    reload,
    setWorkflows: (updater) => {
      if (hasCurrentWorkspaceData && loadedResources.keys.has("workflows")) {
        setWorkflows(updater);
      }
    },
    setExecutions: (updater) => {
      if (hasCurrentWorkspaceData && loadedResources.keys.has("executions")) {
        setExecutions(updater);
      }
    },
  };
}
