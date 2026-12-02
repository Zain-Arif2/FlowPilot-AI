"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  WorkspaceInviteAcceptanceSchema,
  WorkspaceInviteListSchema,
  WorkspaceMemberListSchema,
  WorkspaceMemberRoleSchema,
  CreateWorkspaceInviteResponseSchema,
  type Workspace,
  type WorkspaceInvite,
  type WorkspaceMember,
  type WorkspaceMemberRole,
} from "@flowpilot/shared";
import { apiRequest, apiRequestVoid, getErrorMessage } from "../../lib/api.js";
import { Button } from "../../components/ui/button.js";
import { Input, Label } from "../../components/ui/input.js";
import { useToast } from "../../components/ui/toast.js";

const ROLES = WorkspaceMemberRoleSchema.options;

export function TeamPage({
  workspace,
  inviteToken,
  onInviteAccepted,
}: {
  readonly workspace: Workspace | null;
  readonly inviteToken: string | null;
  readonly onInviteAccepted: (workspaceId: string) => Promise<void>;
}) {
  const { notify } = useToast();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [invites, setInvites] = useState<WorkspaceInvite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceMemberRole>("member");
  const [inviteUrl, setInviteUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const loadVersion = useRef(0);

  const isAdmin = workspace?.role === "admin";
  const basePath = workspace ? `/workspaces/${workspace.id}` : null;

  const reload = useCallback(async () => {
    const version = ++loadVersion.current;
    setMembers([]);
    setInvites([]);
    setLoading(true);
    if (!basePath) {
      setLoading(false);
      return;
    }
    setError("");
    try {
      const currentMembers = await apiRequest(
        `${basePath}/members`,
        WorkspaceMemberListSchema,
      );
      if (version !== loadVersion.current) return;
      setMembers(currentMembers);
      if (isAdmin) {
        const currentInvites = await apiRequest(
          `${basePath}/invites`,
          WorkspaceInviteListSchema,
        );
        if (version !== loadVersion.current) return;
        setInvites(currentInvites);
      }
    } catch (requestError) {
      if (version !== loadVersion.current) return;
      setError(getErrorMessage(requestError));
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [basePath, isAdmin]);

  useEffect(() => {
    void reload();
    return () => {
      loadVersion.current += 1;
    };
  }, [reload]);

  async function createInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const invite = await apiRequest(
        `${basePath}/invites`,
        CreateWorkspaceInviteResponseSchema,
        { method: "POST", body: { email, role } },
      );
      setInviteUrl(
        `${window.location.origin}/dashboard#invite=${encodeURIComponent(invite.token)}`,
      );
      setEmail("");
      await reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      notify({ tone: "success", title: "Invite link copied" });
    } catch {
      setError("Could not copy the invite link. Select and copy it manually.");
    }
  }

  async function updateRole(member: WorkspaceMember, nextRole: WorkspaceMemberRole) {
    setSaving(true);
    setError("");
    try {
      await apiRequest(
        `${basePath}/members/${member.id}`,
        WorkspaceMemberListSchema.element,
        { method: "PATCH", body: { role: nextRole } },
      );
      await reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function removeMember(member: WorkspaceMember) {
    if (!window.confirm(`Remove ${member.email} from this workspace?`)) return;
    setSaving(true);
    setError("");
    try {
      await apiRequestVoid(`${basePath}/members/${member.id}`, {
        method: "DELETE",
      });
      await reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function revokeInvite(inviteId: string) {
    setSaving(true);
    setError("");
    try {
      await apiRequestVoid(`${basePath}/invites/${inviteId}`, {
        method: "DELETE",
      });
      await reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function acceptInvite() {
    if (!inviteToken) return;
    setSaving(true);
    setError("");
    try {
      const accepted = await apiRequest(
        "/workspaces/invites/accept",
        WorkspaceInviteAcceptanceSchema,
        { method: "POST", body: { token: inviteToken } },
      );
      await onInviteAccepted(accepted.workspaceId);
      notify({
        tone: "success",
        title: "Workspace joined",
        description: `You joined ${accepted.workspaceName} as ${accepted.role}.`,
      });
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h2 className="text-2xl font-semibold">Team</h2>
        <p className="mt-1 text-sm text-[#686876]">
          {workspace
            ? `People who can access ${workspace.name}.`
            : "Accept an invitation or select a workspace to manage its team."}
        </p>
      </header>

      {inviteToken ? (
        <section className="rounded-xl border border-violet-200 bg-violet-50 p-5">
          <h3 className="font-semibold">You have a workspace invitation</h3>
          <p className="mt-1 text-sm text-[#686876]">
            Accept it using the email address this invitation was sent to.
          </p>
          <Button className="mt-4" disabled={saving} onClick={() => void acceptInvite()}>
            {saving ? "Joining..." : "Accept invitation"}
          </Button>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      ) : null}

      {workspace ? <section className="rounded-2xl border border-[#e6e6ee] bg-white p-5 shadow-[0_1px_2px_rgb(20_18_32/0.04),0_8px_24px_rgb(20_18_32/0.03)] sm:p-6">
        <h3 className="font-semibold">Members</h3>
        {loading ? (
          <p className="mt-3 text-sm text-[#686876]" role="status">Loading team...</p>
        ) : members.length === 0 ? (
          <p className="mt-3 text-sm text-[#686876]">No members are listed.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#ecebf1]">
            {members.map((member) => (
              <li
                key={member.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{member.email}</p>
                  <p className="text-xs capitalize text-[#686876]">{member.role}</p>
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <Label className="sr-only" htmlFor={`role-${member.id}`}>
                      Role for {member.email}
                    </Label>
                    <select
                      id={`role-${member.id}`}
                      value={member.role}
                      disabled={saving}
                      onChange={(event) =>
                        void updateRole(
                          member,
                          WorkspaceMemberRoleSchema.parse(event.currentTarget.value),
                        )
                      }
                      className="h-11 max-w-full rounded-lg border border-[#dedde6] bg-white px-2 text-sm"
                    >
                      {ROLES.map((item) => (
                        <option key={item} value={item}>
                          {item[0]?.toUpperCase()}{item.slice(1)}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => void removeMember(member)}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section> : null}

      {workspace && isAdmin ? (
        <section className="space-y-5 rounded-2xl border border-[#e6e6ee] bg-white p-5 shadow-[0_1px_2px_rgb(20_18_32/0.04),0_8px_24px_rgb(20_18_32/0.03)] sm:p-6">
          <div>
            <h3 className="font-semibold">Invite someone</h3>
            <p className="mt-1 text-sm text-[#686876]">
              The link is single-use, expires in seven days, and only works for the
              email address you enter. No email is sent.
            </p>
          </div>
          <form onSubmit={(event) => void createInvite(event)} className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
            <div>
              <Label htmlFor="invite-email">Email address</Label>
              <Input
                id="invite-email"
                type="email"
                maxLength={254}
                required
                value={email}
                onChange={(event) => setEmail(event.currentTarget.value)}
              />
            </div>
            <div>
              <Label htmlFor="invite-role">Role</Label>
              <select
                id="invite-role"
                value={role}
                onChange={(event) =>
                  setRole(WorkspaceMemberRoleSchema.parse(event.currentTarget.value))
                }
                className="mt-1 h-11 w-full rounded-lg border border-[#dedde6] bg-white px-3 text-sm"
              >
                {ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item[0]?.toUpperCase()}{item.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" className="self-end" disabled={saving || !email.trim()}>
              {saving ? "Creating..." : "Create invite"}
            </Button>
          </form>

          {inviteUrl ? (
            <div className="space-y-2 rounded-lg bg-violet-50 p-3">
              <Label htmlFor="created-invite-link">Copy this invite link now</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="created-invite-link"
                  readOnly
                  value={inviteUrl}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" variant="outline" onClick={() => void copyInvite()}>
                  Copy link
                </Button>
              </div>
            </div>
          ) : null}

          <div>
            <h4 className="text-sm font-semibold">Invitations</h4>
            {invites.length === 0 ? (
              <p className="mt-2 text-sm text-[#686876]">No invitations yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[#ecebf1]">
                {invites.map((invite) => (
                  <li
                    key={invite.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{invite.email}</p>
                      <p className="text-xs capitalize text-[#686876]">
                        {invite.role} · expires {new Date(invite.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    {!invite.usedAt && !invite.revokedAt ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() => void revokeInvite(invite.id)}
                      >
                        Revoke
                      </Button>
                    ) : (
                      <span className="text-xs text-[#686876]">
                        {invite.usedAt ? "Used" : "Revoked"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
