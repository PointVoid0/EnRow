"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export type AuthDrawerMode = "login" | "signup";

export function AuthDrawer({
  open,
  mode,
  onModeChange,
  onClose,
}: {
  open: boolean;
  mode: AuthDrawerMode;
  onModeChange: (nextMode: AuthDrawerMode) => void;
  onClose: () => void;
}) {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleClose = useCallback(() => {
    setError(null);
    onClose();
  }, [onClose]);

  const handleModeSwitch = useCallback(
    (nextMode: AuthDrawerMode) => {
      setError(null);
      onModeChange(nextMode);
    },
    [onModeChange],
  );

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        handleClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(signInError.message);
        return;
      }
      try {
        await supabase.rpc("link_verified_guest_tickets");
      } catch {
        // Non-blocking best-effort retroactive ticket link
      }
      onClose();
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignupSubmit(e: React.FormEvent) {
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

      onClose();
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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#10233e]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="enrow-drawer-right flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-border bg-surface/95 p-6 shadow-2xl backdrop-blur-md sm:p-8">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="inline-flex rounded-lg border border-border bg-subtle p-1">
            <button
              type="button"
              onClick={() => handleModeSwitch("login")}
              className={`enrow-pressable rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === "login"
                  ? "bg-surface text-accent shadow-[1px_1px_0_rgba(42,77,136,0.12)]"
                  : "text-muted hover:text-ink"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch("signup")}
              className={`enrow-pressable rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === "signup"
                  ? "bg-surface text-accent shadow-[1px_1px_0_rgba(42,77,136,0.12)]"
                  : "text-muted hover:text-ink"
              }`}
            >
              Create account
            </button>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close authentication drawer"
            className="enrow-pressable rounded-lg border border-border p-2 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex-1">
          <h2 id="auth-drawer-title" className="text-2xl font-bold tracking-tight text-ink">
            {mode === "login" ? "Sign in to EnRow" : "Create EnRow account"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {mode === "login"
              ? "Access your Ticket Wallet, hosted events, and profile."
              : "Save tickets in your wallet or host events. One-off guest checkout needs no account."}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="drawer-login-email" className="block text-sm font-medium text-ink">
                  Email address
                </label>
                <input
                  id="drawer-login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="drawer-login-password"
                    className="block text-sm font-medium text-ink"
                  >
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    onClick={onClose}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <input
                  id="drawer-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="enrow-pressable w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
              >
                {loading ? "Signing in..." : "Sign in"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignupSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="drawer-signup-fullname" className="block text-sm font-medium text-ink">
                  Full name
                </label>
                <input
                  id="drawer-signup-fullname"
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
                <label htmlFor="drawer-signup-username" className="block text-sm font-medium text-ink">
                  Username
                </label>
                <div className="mt-1.5 flex items-center rounded-lg border border-border bg-surface px-3.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-blue-500/20">
                  <span className="text-sm font-medium text-muted">@</span>
                  <input
                    id="drawer-signup-username"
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
                <label htmlFor="drawer-signup-email" className="block text-sm font-medium text-ink">
                  Email address
                </label>
                <input
                  id="drawer-signup-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label htmlFor="drawer-signup-password" className="block text-sm font-medium text-ink">
                  Password (minimum 12 characters)
                </label>
                <input
                  id="drawer-signup-password"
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
                <label
                  htmlFor="drawer-signup-invite"
                  className="block text-sm font-medium text-ink"
                >
                  Have a Group Invite Code? <span className="text-muted">(optional)</span>
                </label>
                <input
                  id="drawer-signup-invite"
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
          )}
        </div>
      </div>
    </div>
  );
}
