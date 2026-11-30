"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, KeyRound, Plus, Shield, Users, X } from "lucide-react";

export interface HubGroupItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  avatarUrl: string | null;
  maxMembers: number | null;
  joinMode: "INSTANT" | "APPROVAL_REQUIRED";
  joinCode: string | null;
  archivedAt: string | null;
  myRole: "OWNER" | "ADMIN" | "STAFF" | "MEMBER";
}

export interface HubInviteItem {
  id: string;
  invitedRole: string;
  isMemberReferral: boolean;
  expiresAt: string;
  group: {
    id: string;
    name: string;
    slug: string;
    avatarUrl: string | null;
  };
  invitedBy: {
    username: string;
    fullName: string;
  } | null;
}

export function GroupsHubClient({
  initialGroups,
  initialInvites,
}: {
  initialGroups: HubGroupItem[];
  initialInvites: HubInviteItem[];
}) {
  const router = useRouter();
  const [invites, setInvites] = useState<HubInviteItem[]>(initialInvites);
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) return;
    setJoining(true);
    try {
      const response = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinCode: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        outcome?: string;
        name?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to join group with that code." });
        return;
      }

      setJoinCode("");
      setFeedback({
        kind: "ok",
        text:
          payload.outcome === "REQUESTED"
            ? `Join request sent to ${payload.name ?? "the group"} for Owner/Admin review.`
            : `Joined ${payload.name ?? "group"}!`,
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: "Network error while joining group." });
    } finally {
      setJoining(false);
    }
  }

  async function handleInviteAction(inviteId: string, action: "accept" | "decline") {
    setFeedback(null);
    setBusyInviteId(inviteId);
    try {
      const response = await fetch(`/api/groups/invites/${inviteId}/${action}`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        name?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setFeedback({ kind: "err", text: payload.error ?? `Unable to ${action} invite.` });
        return;
      }

      setInvites((prev) => prev.filter((item) => item.id !== inviteId));
      setFeedback({
        kind: "ok",
        text:
          action === "accept"
            ? `Joined ${payload.name ?? "group"}!`
            : "Invitation declined.",
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: `Network error while trying to ${action} invite.` });
    } finally {
      setBusyInviteId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Teams &amp; Chapters</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Groups Workspace
          </h1>
          <p className="mt-1 text-sm text-muted">
            Co-manage group events, invite officers and gate staff, or join chapters with a code.
          </p>
        </div>
        <Link
          href="/dashboard/groups/new"
          className="enrow-pressable enrow-hover-lift inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Group
        </Link>
      </div>

      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Join by code bar */}
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-lg">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
              Join with a Group Code
            </h2>
            <p className="mt-1 text-sm text-muted">
              Enter a 12-character code like <span className="font-mono text-ink">GRP-DEMO-2026</span> to join immediately or queue for approval.
            </p>
          </div>
          <form onSubmit={handleJoinByCode} className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <label htmlFor="hub-join-code" className="sr-only">
              Group Join Code
            </label>
            <input
              id="hub-join-code"
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="GRP-XXXX-XXXX"
              className="min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2 font-mono text-sm uppercase tracking-wider text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20 sm:w-52"
            />
            <button
              type="submit"
              disabled={joining}
              className="enrow-pressable inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {joining ? "Joining..." : "Join Group"}
            </button>
          </form>
        </div>
      </section>

      {/* Pending consented invites */}
      {invites.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
            Pending Invitations ({invites.length})
          </h2>
          <div className="grid gap-3">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="font-semibold text-ink">{invite.group.name}</p>
                  <p className="mt-0.5 text-sm text-muted">
                    Role: <span className="font-medium text-ink">{invite.invitedRole}</span>
                    {invite.invitedBy ? ` · Invited by @${invite.invitedBy.username}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyInviteId === invite.id}
                    onClick={() => handleInviteAction(invite.id, "accept")}
                    className="enrow-pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Accept Invite
                  </button>
                  <button
                    type="button"
                    disabled={busyInviteId === invite.id}
                    onClick={() => handleInviteAction(invite.id, "decline")}
                    className="enrow-pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-60"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Groups List */}
      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
          Your Groups ({initialGroups.length})
        </h2>

        {initialGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
            <Users className="mx-auto h-8 w-8 text-muted" aria-hidden="true" />
            <p className="mt-3 font-semibold text-ink">No groups joined yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">
              Start a group for your chapter or organization, or enter a join code above to team up on events.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {initialGroups.map((group) => (
              <article
                key={group.id}
                className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {group.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={group.avatarUrl}
                          alt={group.name}
                          className="h-11 w-11 rounded-xl border border-border object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-subtle text-sm font-bold text-ink">
                          {group.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <h3 className="font-semibold text-ink">{group.name}</h3>
                        <p className="font-mono text-xs text-muted">/groups/{group.slug}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-ink">
                      <Shield className="h-3 w-3 text-accent" aria-hidden="true" />
                      {group.myRole}
                    </span>
                  </div>

                  {group.description && (
                    <p className="mt-3 line-clamp-2 text-sm text-muted">{group.description}</p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
                    {group.joinCode && (
                      <span className="rounded-md border border-border bg-canvas px-2 py-1 font-mono font-semibold text-ink">
                        {group.joinCode}
                      </span>
                    )}
                    {group.archivedAt && (
                      <span className="rounded-md bg-amber-100 px-2 py-1 font-medium text-amber-900">
                        Archived
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-border pt-4">
                  <Link
                    href={`/groups/${group.slug}`}
                    className="text-xs font-medium text-muted hover:text-ink hover:underline"
                  >
                    Public Showcase
                  </Link>
                  <Link
                    href={`/dashboard/groups/${group.id}`}
                    className="enrow-pressable inline-flex min-h-[38px] items-center rounded-lg bg-subtle px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-slate-200"
                  >
                    Open Workspace
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
