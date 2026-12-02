// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { AdvancedView } from "../src/features/support-dashboard/advanced.js";

describe("Advanced view", () => {
  it("keeps settings and approvals while hiding legacy workflow pages", () => {
    const onNavigate = vi.fn();
    render(<AdvancedView onNavigate={onNavigate} />);

    expect(screen.getByRole("heading", { name: "Advanced" })).toBeTruthy();
    expect(screen.getByText("Approval Center")).toBeTruthy();
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.queryByText("Workflow overview")).toBeNull();
    expect(screen.queryByText("Workflow Builder")).toBeNull();
    expect(screen.queryByText("Documents and reports")).toBeNull();
    expect(screen.queryByText("Workflow History")).toBeNull();

    const approvalCard = screen
      .getByRole("heading", { name: "Approval Center" })
      .closest("section");
    if (!approvalCard) throw new Error("Approval Center card was not rendered.");
    fireEvent.click(
      within(approvalCard).getByRole("button", {
        name: "Open",
      }),
    );
    expect(onNavigate).toHaveBeenCalledWith("approvals");
  });
});
