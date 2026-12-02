// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import {
  useWorkspaceResources,
  type WorkspaceResourceKey,
} from "../src/hooks/use-workspace-data.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("workspace resource loading", () => {
  it("does not repeatedly reset state before a workspace is selected", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      renderHook(() => useWorkspaceResources(undefined, []), {
        wrapper: StrictMode,
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(
        consoleError.mock.calls.flat().join(" "),
      ).not.toContain("Maximum update depth exceeded");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("loads only requested resources and fetches newly requested data on navigation", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const initialResources: readonly WorkspaceResourceKey[] = [
      "documents",
      "approvals",
    ];
    const { result, rerender } = renderHook(
      ({ resources }: { resources: readonly WorkspaceResourceKey[] }) =>
        useWorkspaceResources("workspace-1", resources),
      { initialProps: { resources: initialResources }, wrapper: StrictMode },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchMock.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      "/api/v1/workspaces/workspace-1/approvals",
      "/api/v1/workspaces/workspace-1/documents",
    ]);

    rerender({ resources: ["approvals", "workflows"] });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMock.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      "/api/v1/workspaces/workspace-1/approvals",
      "/api/v1/workspaces/workspace-1/documents",
      "/api/v1/workspaces/workspace-1/workflows",
    ]);
  });
});
