// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { User } from "@flowpilot/shared";
import { AppShell } from "../src/components/layout/app-shell.js";
import { ConfirmDialog, Dialog } from "../src/components/ui/dialog.js";
import { Sheet } from "../src/components/ui/sheet.js";

afterEach(cleanup);

const user: User = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "person@example.com",
  firstName: "Person",
  lastName: "Example",
};

describe("modal focus stability", () => {
  it("keeps Dialog focus through rerenders and calls the latest close handler", () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const view = (revision: number) => (
      <Dialog
        open
        onClose={revision === 0 ? firstClose : latestClose}
        title="Test dialog"
      >
        <input aria-label="Dialog input" />
      </Dialog>
    );

    const { rerender } = render(view(0));
    const input = screen.getByLabelText("Dialog input");
    input.focus();
    rerender(view(1));

    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(firstClose).not.toHaveBeenCalled();
    expect(latestClose).toHaveBeenCalledOnce();
  });

  it("keeps Sheet focus through rerenders and calls the latest close handler", () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const view = (revision: number) => (
      <Sheet
        open
        onClose={revision === 0 ? firstClose : latestClose}
        title="Test sheet"
      >
        <input aria-label="Sheet input" />
      </Sheet>
    );

    const { rerender } = render(view(0));
    const input = screen.getByLabelText("Sheet input");
    input.focus();
    rerender(view(1));

    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(firstClose).not.toHaveBeenCalled();
    expect(latestClose).toHaveBeenCalledOnce();
  });

  it("keeps ConfirmDialog focus on the active action through rerenders", () => {
    const view = (onClose: () => void) => (
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={vi.fn()}
        title="Confirm action"
        description="This is a test."
      />
    );
    const { rerender } = render(view(vi.fn()));
    const confirmButton = screen.getByRole("button", { name: "Confirm" });
    confirmButton.focus();

    rerender(view(vi.fn()));

    expect(document.activeElement).toBe(confirmButton);
  });

  it("moves focus into the mobile navigation and restores it when closed", () => {
    render(
      <AppShell
        user={user}
        workspaces={[]}
        selectedWorkspace={null}
        loadingWorkspaces={false}
        activeView="overview"
        pendingApprovalsCount={0}
        onSelectView={vi.fn()}
        onSelectWorkspace={vi.fn()}
        onOpenCreateWorkspace={vi.fn()}
        onLogout={vi.fn()}
      >
        <div />
      </AppShell>,
    );
    const trigger = screen.getByRole("button", { name: "Open navigation menu" });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog", { name: "Mobile navigation" })).toBeTruthy();
    expect(document.activeElement).not.toBe(trigger);

    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Mobile navigation" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
