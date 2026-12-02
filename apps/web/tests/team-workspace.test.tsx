// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Workspace, WorkspaceMember } from "@flowpilot/shared";
import { AppShell } from "../src/components/layout/app-shell.js";
import { ToastProvider } from "../src/components/ui/toast.js";
import { TeamPage } from "../src/features/team/team-page.js";
import type { User } from "@flowpilot/shared";
import { WorkspacePanel } from "../src/features/workspaces/workspace-panel.js";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const workspaceId = "00000000-0000-4000-8000-000000000011";
const workspace: Workspace = {
  id: workspaceId,
  ownerId: "00000000-0000-4000-8000-000000000001",
  name: "Support team",
  createdAt: "2026-01-01T00:00:00.000Z",
  role: "admin",
};
const member: WorkspaceMember = {
  id: "00000000-0000-4000-8000-000000000021",
  userId: "00000000-0000-4000-8000-000000000002",
  email: "member@example.com",
  firstName: "Morgan",
  lastName: "Member",
  role: "member",
  createdAt: "2026-01-01T00:00:00.000Z",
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
  window.history.replaceState({}, "", "/");
});

describe("team workspace UI", () => {
  it("shows members to non-admins without exposing administration controls", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === `/api/v1/workspaces/${workspaceId}/members`) {
        return jsonResponse([member]);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ToastProvider>
        <TeamPage
          workspace={{ ...workspace, role: "member" }}
          inviteToken={null}
          onInviteAccepted={async () => {}}
        />
      </ToastProvider>,
    );

    expect(await screen.findByText("member@example.com")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Invite someone" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/v1/workspaces/${workspaceId}/invites`,
      expect.anything(),
    );
  });

  it("creates and copies an invite link that carries the token in the URL fragment", async () => {
    const rawToken = "A".repeat(43);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/members")) return jsonResponse([member]);
      if (url.endsWith("/invites") && init?.method === "GET") return jsonResponse([]);
      if (url.endsWith("/invites") && init?.method === "POST") {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000031",
          token: rawToken,
          expiresAt: "2030-01-08T00:00:00.000Z",
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ToastProvider>
        <TeamPage
          workspace={workspace}
          inviteToken={null}
          onInviteAccepted={async () => {}}
        />
      </ToastProvider>,
    );

    fireEvent.change(await screen.findByLabelText("Email address"), {
      target: { value: "new@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));

    const linkInput = await screen.findByLabelText("Copy this invite link now");
    await waitFor(() => {
      expect(linkInput).toHaveProperty(
        "value",
        `${window.location.origin}/dashboard#invite=${rawToken}`,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/dashboard#invite=${rawToken}`,
      );
    });
    expect(await screen.findByText("Invite link copied")).toBeTruthy();
  });

  it("allows an Admin to revoke a pending invitation", async () => {
    let active = true;
    const invite = {
      id: "00000000-0000-4000-8000-000000000031",
      email: "pending@example.com",
      role: "member",
      expiresAt: "2030-01-08T00:00:00.000Z",
      revokedAt: null,
      usedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/members")) return jsonResponse([member]);
      if (url.endsWith("/invites") && init?.method === "GET") {
        return jsonResponse(active ? [invite] : []);
      }
      if (url.endsWith(`/invites/${invite.id}`) && init?.method === "DELETE") {
        active = false;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn(() => true));
    render(
      <ToastProvider>
        <TeamPage
          workspace={workspace}
          inviteToken={null}
          onInviteAccepted={async () => {}}
        />
      </ToastProvider>,
    );

    expect(await screen.findByText("pending@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/workspaces/${workspaceId}/invites/${invite.id}`,
        expect.objectContaining({ method: "DELETE" }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("pending@example.com")).toBeNull();
    });
  });

  it("does not display stale members when a workspace switch request finishes late", async () => {
    const otherWorkspaceId = "00000000-0000-4000-8000-000000000012";
    const otherWorkspace: Workspace = {
      ...workspace,
      id: otherWorkspaceId,
      name: "Other workspace",
    };
    const oldMember: WorkspaceMember = {
      ...member,
      id: "00000000-0000-4000-8000-000000000022",
      email: "old-workspace@example.com",
    };
    const newMember: WorkspaceMember = {
      ...member,
      id: "00000000-0000-4000-8000-000000000023",
      email: "new-workspace@example.com",
    };
    let resolveOldRequest: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `/api/v1/workspaces/${workspaceId}/members`) {
        return new Promise<Response>((resolve) => {
          resolveOldRequest = resolve;
        });
      }
      if (url === `/api/v1/workspaces/${otherWorkspaceId}/members`) {
        return Promise.resolve(jsonResponse([newMember]));
      }
      if (url.endsWith("/invites")) return Promise.resolve(jsonResponse([]));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(
      <ToastProvider>
        <TeamPage
          workspace={workspace}
          inviteToken={null}
          onInviteAccepted={async () => {}}
        />
      </ToastProvider>,
    );
    await waitFor(() => {
      expect(resolveOldRequest).toBeDefined();
    });

    view.rerender(
      <ToastProvider>
        <TeamPage
          workspace={otherWorkspace}
          inviteToken={null}
          onInviteAccepted={async () => {}}
        />
      </ToastProvider>,
    );
    expect(await screen.findByText("new-workspace@example.com")).toBeTruthy();

    resolveOldRequest?.(jsonResponse([oldMember]));
    await waitFor(() => {
      expect(screen.queryByText("old-workspace@example.com")).toBeNull();
    });
    expect(screen.getByText("new-workspace@example.com")).toBeTruthy();
  });

  it("exposes Team navigation and forwards workspace selections", () => {
    const otherWorkspace: Workspace = {
      ...workspace,
      id: "00000000-0000-4000-8000-000000000012",
      name: "Second workspace",
      role: "reviewer",
    };
    const onSelectView = vi.fn();
    const onSelectWorkspace = vi.fn();
    render(
      <AppShell
        user={user}
        workspaces={[workspace, otherWorkspace]}
        selectedWorkspace={workspace}
        loadingWorkspaces={false}
        activeView="reviews"
        pendingApprovalsCount={0}
        onSelectView={onSelectView}
        onSelectWorkspace={onSelectWorkspace}
        onOpenCreateWorkspace={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Workspace content</p>
      </AppShell>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Restaurant Reviews" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Select workspace" }), {
      target: { value: otherWorkspace.id },
    });

    expect(onSelectView).toHaveBeenCalledWith("team");
    expect(onSelectView).toHaveBeenCalledWith("reviews");
    expect(onSelectWorkspace).toHaveBeenCalledWith(otherWorkspace.id);
    expect(
      screen.getByRole("heading", { name: "Restaurant Reviews" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("navigation", { name: "Primary navigation" }).className,
    ).toContain("min-h-0");
  });

  it("reads invite tokens from the URL fragment and removes them from browser history", async () => {
    const token = "T".repeat(43);
    window.history.replaceState({}, "", `/dashboard#invite=${token}`);
    let workspaceListReads = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/v1/workspaces/invites/accept" && init?.method === "POST") {
        return jsonResponse({
          workspaceId,
          workspaceName: workspace.name,
          role: "member",
        });
      }
      if (url === "/api/v1/workspaces") {
        workspaceListReads += 1;
        return jsonResponse(workspaceListReads === 1 ? [] : [{ ...workspace, role: "member" }]);
      }
      if (url.endsWith("/members") || url.endsWith("/invites")) {
        return jsonResponse([]);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ToastProvider>
        <WorkspacePanel user={user} onLogout={vi.fn()} />
      </ToastProvider>,
    );

    expect(await screen.findByRole("button", { name: "Accept invitation" })).toBeTruthy();
    expect(window.location.hash).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));

    await screen.findByText(`People who can access ${workspace.name}.`);
    const acceptance = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url) === "/api/v1/workspaces/invites/accept" &&
        init?.method === "POST",
    );
    expect(JSON.parse(String(acceptance?.[1]?.body))).toEqual({ token });
  });
});
