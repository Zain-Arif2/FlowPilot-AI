// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import type { User } from "@flowpilot/shared";
import { ToastProvider } from "../src/components/ui/toast.js";
import { WorkspacePanel } from "../src/features/workspaces/workspace-panel.js";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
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
});

describe("workspace creation dialog focus", () => {
  it("keeps the name field focused while typing and restores focus on close", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/workspaces") {
        return new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <StrictMode>
        <ToastProvider>
          <WorkspacePanel user={user} onLogout={vi.fn()} />
        </ToastProvider>
      </StrictMode>,
    );

    const opener = await screen.findByRole("button", {
      name: "Create workspace",
    });
    expect(
      fetchMock.mock.calls.filter(
        ([url]) => String(url) === "/api/v1/workspaces",
      ),
    ).toHaveLength(1);
    opener.focus();
    fireEvent.click(opener);
    const nameInput = screen.getByLabelText("Workspace name");
    nameInput.focus();
    fireEvent.change(nameInput, { target: { value: "Customer support" } });

    expect(document.activeElement).toBe(nameInput);
    expect(nameInput).toHaveProperty("value", "Customer support");
    expect(nameInput).toHaveProperty("selectionStart", "Customer support".length);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
