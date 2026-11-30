"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

function VerifyOtpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [inviteCode] = useState(searchParams.get("inviteCode") ?? "");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifiedLinkedTickets, setVerifiedLinkedTickets] = useState<number | null>(null);
  const [verifiedLinkedInvites, setVerifiedLinkedInvites] = useState<number>(0);
  const [groupJoinResult, setGroupJoinResult] = useState<{
    outcome: string;
    groupId?: string;
    slug?: string;
    name?: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function redirectIfSignedIn() {
      if (verifiedLinkedTickets !== null) return;
      try {
        const supabase = createBrowserSupabaseClient();
        const { data } = await supabase.auth.getUser();
        if (active && data.user && verifiedLinkedTickets === null) {
          router.replace("/dashboard");
        }
      } catch {
        // Ignore when browser auth client is unconfigured
      }
    }

    void redirectIfSignedIn();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void redirectIfSignedIn();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router, verifiedLinkedTickets]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          token: token.trim(),
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        linkedTickets?: number;
        linkedInvites?: number;
        groupJoinResult?: {
          outcome: string;
          groupId?: string;
          slug?: string;
          name?: string;
        } | null;
        error?: string;
      };
      if (!response.ok) {
        setError(payload.error ?? "Invalid or expired verification code.");
        return;
      }

      setVerifiedLinkedTickets(typeof payload.linkedTickets === "number" ? payload.linkedTickets : 0);
      setVerifiedLinkedInvites(typeof payload.linkedInvites === "number" ? payload.linkedInvites : 0);
      setGroupJoinResult(payload.groupJoinResult ?? null);
    } catch {
      setError("Network error while verifying code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const response = await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Unable to resend verification code right now.");
        return;
      }
      setNotice("If an unverified account exists for that email, a fresh 6-digit code was sent.");
    } catch {
      setError("Network error while requesting a new code.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="enrow-frost-card w-full max-w-md rounded-2xl p-8">
      <Link href="/" className="text-sm font-bold text-accent">
        EnRow — Verified Event Ticketing &amp; Fast Check-In
      </Link>
      <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">
        Verify your email
      </h1>
      <p className="mt-1 text-sm text-muted">
        Enter the 6-digit verification code sent to your inbox. Codes expire in 10 minutes.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
        >
          {notice}
        </div>
      )}

      {verifiedLinkedTickets !== null ? (
        <div className="mt-6 space-y-4">
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-950"
          >
            <p className="font-semibold">Account verified!</p>
            <p className="mt-1">
              {verifiedLinkedTickets > 0
                ? `${verifiedLinkedTickets} prior guest ${verifiedLinkedTickets === 1 ? "ticket was" : "tickets were"} automatically linked to your Ticket Wallet.`
                : "Your EnRow account and Home Ticket Wallet are ready."}
            </p>
            {verifiedLinkedInvites > 0 && (
              <p className="mt-2 font-medium text-emerald-900">
                {verifiedLinkedInvites} pending group{" "}
                {verifiedLinkedInvites === 1 ? "invite is" : "invites are"} ready in your Groups workspace.
              </p>
            )}
            {groupJoinResult && (
              <p className="mt-2 font-medium text-emerald-900">
                {groupJoinResult.outcome === "JOINED" &&
                  `Joined ${groupJoinResult.name ?? "the group"}!`}
                {groupJoinResult.outcome === "REQUESTED" &&
                  `Join request sent to ${groupJoinResult.name ?? "the group"} for Owner/Admin review.`}
                {groupJoinResult.outcome === "ALREADY_MEMBER" &&
                  `You are already a member of ${groupJoinResult.name ?? "this group"}.`}
                {groupJoinResult.outcome !== "JOINED" &&
                  groupJoinResult.outcome !== "REQUESTED" &&
                  groupJoinResult.outcome !== "ALREADY_MEMBER" &&
                  "Your account is verified. Check the invite code again in Groups if you still need to join."}
              </p>
            )}
          </div>
          {groupJoinResult?.outcome === "JOINED" && (groupJoinResult.slug || groupJoinResult.groupId) && (
            <button
              type="button"
              onClick={() => {
                router.replace(`/dashboard/groups/${groupJoinResult.slug ?? groupJoinResult.groupId}`);
                router.refresh();
              }}
              className="enrow-pressable inline-flex w-full items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              Open {groupJoinResult.name ?? "Group"} Workspace
            </button>
          )}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                router.replace("/dashboard?tab=wallet");
                router.refresh();
              }}
              className="enrow-pressable inline-flex w-full items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              Open Ticket Wallet
            </button>
            <button
              type="button"
              onClick={() => {
                router.replace("/settings/profile");
                router.refresh();
              }}
              className="enrow-pressable inline-flex w-full items-center justify-center rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Finish profile settings
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleVerify} className="mt-6 space-y-4">
          <div>
            <label htmlFor="otpEmail" className="block text-sm font-medium text-ink">
              Email address
            </label>
            <input
              id="otpEmail"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              placeholder="attendee@example.com"
            />
          </div>

          <div>
            <label htmlFor="otpToken" className="block text-sm font-medium text-ink">
              6-digit verification code
            </label>
            <input
              id="otpToken"
              type="text"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={token}
              onChange={(e) => setToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-3 text-center font-mono text-2xl font-bold tracking-[0.35em] text-ink tabular-nums outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              placeholder="123456"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="enrow-pressable w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? "Verifying..." : "Verify account"}
          </button>

          <button
            type="button"
            disabled={resending || !email.trim()}
            onClick={handleResend}
            className="enrow-pressable w-full rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle disabled:opacity-55"
          >
            {resending ? "Sending new code..." : "Resend code"}
          </button>
        </form>
      )}
    </div>
  );
}

export default function VerifyOtpPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Suspense fallback={<div className="text-sm text-muted">Loading verification...</div>}>
        <VerifyOtpForm />
      </Suspense>
    </main>
  );
}
