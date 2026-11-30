"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldCheck, Users } from "lucide-react";

export interface PublicGroupPreview {
  id: string;
  name: string;
  slug: string;
  description: string;
  avatarUrl: string | null;
  joinMode: "INSTANT" | "APPROVAL_REQUIRED";
  memberCount: number;
  maxMembers: number | null;
}

export function GroupJoinClient({
  joinCode,
  signedIn,
  group,
}: {
  joinCode: string;
  signedIn: boolean;
  group: PublicGroupPreview | null;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  if (!group) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-surface p-8 text-center shadow-xs">
        <h1 className="text-xl font-bold text-ink">Invalid or Expired Join Link</h1>
        <p className="mt-2 text-sm text-muted">
          No active group matches code <span className="font-mono font-semibold text-ink">{joinCode}</span>. Ask your group Owner or Admin for an updated invite link.
        </p>
        <Link
          href="/"
          className="enrow-pressable mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Return Home
        </Link>
      </div>
    );
  }

  async function handleJoin() {
    setStatusMessage(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinCode }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        outcome?: string;
        groupId?: string;
        slug?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setStatusMessage({ kind: "err", text: payload.error ?? "Unable to process join request." });
        return;
      }
      if (payload.outcome === "JOINED" && (payload.slug || payload.groupId)) {
        setStatusMessage({ kind: "ok", text: `You joined ${group!.name}! Redirecting...` });
        router.push(`/dashboard/groups/${payload.slug ?? group!.slug}`);
        router.refresh();
        return;
      }
      setStatusMessage({
        kind: "ok",
        text: `Request sent to ${group!.name}. A group Owner or Admin will review it shortly.`,
      });
    } catch {
      setStatusMessage({ kind: "err", text: "Network error while joining group." });
    } finally {
      setSubmitting(false);
    }
  }

  const nextPath = `/groups/join/${encodeURIComponent(joinCode)}`;

  return (
    <div className="enrow-frost-card mx-auto max-w-lg rounded-2xl p-6 sm:p-8">
      <div className="flex items-center gap-4">
        {group.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={group.avatarUrl}
            alt={group.name}
            className="h-14 w-14 rounded-2xl border border-border object-cover"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-subtle text-lg font-bold text-ink">
            {group.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div>
          <p className="font-mono text-xs font-semibold text-accent">{joinCode}</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">{group.name}</h1>
        </div>
      </div>

      {group.description && <p className="mt-4 text-sm leading-relaxed text-muted">{group.description}</p>}

      <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-3 py-1 font-medium text-ink tabular-nums">
          <Users className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          {group.memberCount}
          {group.maxMembers ? ` / ${group.maxMembers}` : ""} members
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-3 py-1 font-medium text-ink">
          <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          {group.joinMode === "INSTANT" ? "Instant Join" : "Approval Required"}
        </span>
      </div>

      {statusMessage && (
        <div
          role={statusMessage.kind === "err" ? "alert" : "status"}
          className={`mt-5 rounded-xl border px-4 py-3 text-sm ${
            statusMessage.kind === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      <div className="mt-6 space-y-3">
        {signedIn ? (
          <button
            type="button"
            disabled={submitting}
            onClick={handleJoin}
            className="enrow-pressable enrow-hover-lift inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {submitting
              ? "Submitting..."
              : group.joinMode === "INSTANT"
                ? "Join Group"
                : "Request to Join"}
          </button>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href={`/signup?inviteCode=${encodeURIComponent(joinCode)}`}
              className="enrow-pressable inline-flex min-h-[46px] items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              Sign up to Join
            </Link>
            <Link
              href={`/login?next=${encodeURIComponent(nextPath)}`}
              className="enrow-pressable inline-flex min-h-[46px] items-center justify-center rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Sign in to Join
            </Link>
          </div>
        )}

        <div className="pt-1 text-center">
          <Link href={`/groups/${group.slug}`} className="text-xs font-medium text-muted hover:text-ink hover:underline">
            View public group showcase
          </Link>
        </div>
      </div>
    </div>
  );
}
