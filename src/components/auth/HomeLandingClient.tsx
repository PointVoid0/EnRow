"use client";

import { ArrowRight, QrCode, ShieldCheck, Zap } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AuthDrawer, type AuthDrawerMode } from "@/components/auth/AuthDrawer";

export interface HomeSignedInUser {
  id: string;
  username: string | null;
  fullName: string | null;
  email: string;
}

export function HomeLandingClient({
  signedInUser,
}: {
  signedInUser: HomeSignedInUser | null;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<AuthDrawerMode>("login");

  function openDrawer(mode: AuthDrawerMode) {
    setDrawerMode(mode);
    setDrawerOpen(true);
  }

  const accountLabel = signedInUser?.username
    ? `@${signedInUser.username}`
    : signedInUser?.fullName?.trim() || "Dashboard";

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link
            href={signedInUser ? "/dashboard" : "/"}
            aria-label="EnRow"
            className="flex items-center gap-2.5"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
              <QrCode className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight">EnRow</span>
          </Link>

          <nav className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Link
              href="/events"
              className="enrow-pressable rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Events
            </Link>
            <Link
              href="/search"
              className="enrow-pressable rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Search
            </Link>
            {signedInUser ? (
              <>
                <Link
                  href="/wallet"
                  className="enrow-pressable rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Ticket Wallet
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  {accountLabel}
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openDrawer("login")}
                  className="enrow-pressable rounded-lg px-3.5 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => openDrawer("signup")}
                  className="enrow-pressable rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Create account
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="text-sm font-semibold text-accent">
              EnRow — Verified Event Ticketing &amp; Fast Check-In
            </p>
            <h1 className="mt-3 max-w-xl text-3xl font-extrabold tracking-tight text-ink sm:text-5xl">
              Ticketing built for real gates, not fake screenshots.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">
              Fast registration for Philippine student orgs, clubs, and community events. Guests
              can check out without an account, and every issued QR pass scans once at the door.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {signedInUser ? (
                <Link
                  href="/dashboard"
                  className="enrow-pressable inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Go to dashboard
                  <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => openDrawer("signup")}
                  className="enrow-pressable inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Host or join an event
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
              <Link
                href="/events"
                className="enrow-pressable rounded-lg border border-border bg-surface px-5 py-3 text-sm font-semibold text-ink hover:bg-subtle"
              >
                Browse upcoming events
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-dashed border-border pb-4">
              <div>
                <p className="text-xs font-semibold text-muted">Digital Ticket Preview</p>
                <p className="mt-0.5 text-base font-bold text-ink">Your Event Pass</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                CONFIRMED
              </span>
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center gap-2.5 text-ink">
                <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
                <span>Unique QR code locked to this event</span>
              </div>
              <div className="flex items-center gap-2.5 text-ink">
                <Zap className="h-4 w-4 shrink-0 text-accent" />
                <span>One-time scan stops duplicate screenshots</span>
              </div>
            </div>
            <div className="mt-5 rounded-lg bg-subtle px-3.5 py-2.5 font-mono text-xs text-muted tabular-nums">
              Pass code: ENR-4821-9034
            </div>
          </div>
        </div>
      </main>

      <AuthDrawer
        open={drawerOpen}
        mode={drawerMode}
        onModeChange={setDrawerMode}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
