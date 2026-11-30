"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(searchParams.get("inviteCode") ?? "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    async function redirectIfSignedIn() {
      try {
        const supabase = createBrowserSupabaseClient();
        const { data } = await supabase.auth.getUser();
        if (active && data.user) {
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
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 12) {
      setError("Password must be at least 12 characters.");
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedUsername = username.trim().replace(/^@/, "").toLowerCase();

    setLoading(true);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: normalizedUsername,
          email: normalizedEmail,
          password,
          inviteCode: inviteCode.trim() || undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Unable to create account.");
        return;
      }

      const trimmedInvite = inviteCode.trim().toUpperCase();
      const otpQuery = new URLSearchParams({ email: normalizedEmail });
      if (trimmedInvite) {
        otpQuery.set("inviteCode", trimmedInvite);
      }
      router.replace(`/verify-otp?${otpQuery.toString()}`);
    } catch {
      setError("Network error while creating your account. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-xl border border-border bg-surface p-8 shadow-sm">
        <Link href="/" className="text-sm font-bold text-accent">
          EnRow — Verified Event Ticketing &amp; Fast Check-In
        </Link>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">
          Create EnRow account
        </h1>
        <p className="mt-1 text-sm text-muted">
          Save tickets in your Home Wallet or host events. One-off guest checkout still needs no
          account.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="fullName" className="block text-sm font-medium text-ink">
              Full name
            </label>
            <input
              id="fullName"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              placeholder="Maria Santos"
            />
          </div>

          <div>
            <label htmlFor="username" className="block text-sm font-medium text-ink">
              Username
            </label>
            <div className="mt-1.5 flex items-center rounded-lg border border-border bg-surface px-3.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-blue-500/20">
              <span className="text-sm font-medium text-muted">@</span>
              <input
                id="username"
                type="text"
                required
                minLength={3}
                maxLength={30}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-transparent py-2.5 pl-1 text-sm text-ink outline-none"
                placeholder="maria_santos"
              />
            </div>
            <p className="mt-1 text-xs text-muted">
              3–30 lowercase letters, numbers, or underscores.
            </p>
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-ink">
              Email address
            </label>
            <input
              id="email"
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
            <label htmlFor="password" className="block text-sm font-medium text-ink">
              Password (minimum 12 characters)
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="inviteCode" className="block text-sm font-medium text-ink">
              Have a Group Invite Code? <span className="text-muted">(optional)</span>
            </label>
            <input
              id="inviteCode"
              type="text"
              maxLength={120}
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              placeholder="Leave blank if joining later"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="enrow-pressable w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </div>
  );
}

export default function SignupPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Suspense fallback={<div className="text-sm text-muted">Loading signup form...</div>}>
        <SignupForm />
      </Suspense>
    </main>
  );
}
