// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import type { User } from "@flowpilot/shared";
import { ToastProvider } from "../src/components/ui/toast.js";
import { WorkspacePanel } from "../src/features/workspaces/workspace-panel.js";

const { push, replace } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

const user: User = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "jamie@example.com",
  firstName: "Jamie",
  lastName: "Example",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
  replace.mockReset();
  window.history.replaceState({}, "", "/");
});

describe("legacy view links", () => {
  it("redirects old workflow-history links to Home", async () => {
    window.history.replaceState({}, "", "/dashboard#view=workflow-history");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("[]", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    render(
      <StrictMode>
        <ToastProvider>
          <WorkspacePanel user={user} onLogout={vi.fn()} />
        </ToastProvider>
      </StrictMode>,
    );

    expect(
      await screen.findByRole("button", { name: "Create workspace" }),
    ).toBeTruthy();
    expect(replace).toHaveBeenCalledWith("/dashboard#view=home");
    expect(screen.queryByText("Workflow History")).toBeNull();
  });
});
