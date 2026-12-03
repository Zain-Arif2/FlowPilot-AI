// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../src/components/ui/toast.js";
import { WorkspacePanel } from "../src/features/workspaces/workspace-panel.js";
import type { User, Workspace } from "@flowpilot/shared";

const { push, replace } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

const workspaceId = "00000000-0000-4000-8000-000000000011";
const workspace: Workspace = {
  id: workspaceId,
  ownerId: "00000000-0000-4000-8000-000000000001",
  name: "Support team",
  createdAt: "2026-01-01T00:00:00.000Z",
  role: "admin",
};
const user: User = {
  id: workspace.ownerId,
  email: "admin@example.com",
  firstName: "Admin",
  lastName: "Tester",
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
  push.mockReset();
  replace.mockReset();
  window.history.replaceState({}, "", "/");
});

describe("workspace loading", () => {
  it("initializes Settings from the URL without loading unused Home resources", async () => {
    window.history.replaceState({}, "", "/dashboard#view=settings");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse([workspace]),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ToastProvider>
        <WorkspacePanel user={user} onLogout={vi.fn()} />
      </ToastProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Workspace settings" }),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/v1/workspaces",
    ]);
  });

  it("shows a single main skeleton instead of a second skeleton in the workspace picker", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const { container } = render(
      <ToastProvider>
        <WorkspacePanel user={user} onLogout={vi.fn()} />
      </ToastProvider>,
    );

    expect(screen.getByText("Loading workspace...")).toBeTruthy();
    expect(container.querySelector("main .animate-pulse")).toBeTruthy();
    expect(container.querySelector("aside .animate-pulse")).toBeNull();
  });

  it("keeps Reviews navigation within the dashboard shell", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse([workspace])));
    render(
      <ToastProvider>
        <WorkspacePanel user={user} onLogout={vi.fn()} />
      </ToastProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Restaurant Reviews" }),
    );

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/dashboard#view=reviews");
    });
  });
});
