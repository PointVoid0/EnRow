"use client";

import { ArrowRight, QrCode, ShieldCheck, Snowflake, Zap } from "lucide-react";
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
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href={signedInUser ? "/dashboard" : "/"}
            aria-label="EnRow"
            className="enrow-pressable flex items-center gap-2.5"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent bg-accent text-white shadow-[2px_2px_0_rgba(16,35,62,0.2)]">
              <QrCode className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight">EnRow</span>
          </Link>

          <nav className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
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
                  href="/dashboard?tab=wallet"
                  className="enrow-pressable rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Ticket Wallet
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg border border-accent bg-accent px-4 py-2 text-sm font-semibold text-white shadow-[2px_2px_0_rgba(16,35,62,0.18)] hover:bg-accent-hover"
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
                  className="enrow-pressable rounded-lg border border-accent bg-accent px-4 py-2 text-sm font-semibold text-white shadow-[2px_2px_0_rgba(16,35,62,0.18)] hover:bg-accent-hover"
                >
                  Create account
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-20">
        <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-md border border-glacier bg-ice px-3 py-1 text-xs font-semibold tracking-tight text-accent">
              <Snowflake className="h-3.5 w-3.5 text-turquoise" aria-hidden="true" />
              EnRow — Verified Event Ticketing &amp; Fast Check-In
            </p>
            <h1 className="mt-4 max-w-xl text-3xl font-bold tracking-tight text-ink sm:text-5xl sm:leading-[1.08]">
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
                  className="enrow-pressable enrow-hover-lift inline-flex items-center gap-2 rounded-lg border border-accent bg-accent px-5 py-3 text-sm font-semibold text-white shadow-[2px_2px_0_rgba(16,35,62,0.2)] hover:bg-accent-hover"
                >
                  Go to dashboard
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => openDrawer("signup")}
                  className="enrow-pressable enrow-hover-lift inline-flex items-center gap-2 rounded-lg border border-accent bg-accent px-5 py-3 text-sm font-semibold text-white shadow-[2px_2px_0_rgba(16,35,62,0.2)] hover:bg-accent-hover"
                >
                  Host or join an event
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <Link
                href="/events"
                className="enrow-pressable enrow-hover-lift rounded-lg border border-border bg-surface px-5 py-3 text-sm font-semibold text-ink shadow-[2px_2px_0_rgba(42,77,136,0.08)] hover:bg-subtle"
              >
                Browse upcoming events
              </Link>
            </div>
          </div>

          <aside
            aria-label="Ticket specimen card"
            className="enrow-ticket-stub enrow-frost-enter overflow-hidden rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-accent/20 bg-accent px-5 py-3 text-white">
              <div className="flex items-center gap-2">
                <Snowflake className="h-4 w-4 text-ice" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  Arctic Gate Pass
                </span>
              </div>
              <span className="rounded-md bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                CONFIRMED
              </span>
            </div>

            <div className="p-6">
              <div className="border-b border-dashed border-[var(--border-strong)] pb-4">
                <p className="text-xs font-semibold text-turquoise">Digital Ticket Preview</p>
                <p className="mt-1 text-lg font-bold tracking-tight text-ink">Your Event Pass</p>
              </div>

              <div className="mt-4 space-y-3 text-sm">
                <div className="flex items-center gap-2.5 text-ink">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span>Unique QR code locked to this event</span>
                </div>
                <div className="flex items-center gap-2.5 text-ink">
                  <Zap className="h-4 w-4 shrink-0 text-turquoise" aria-hidden="true" />
                  <span>One-time scan stops duplicate screenshots</span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between rounded-lg border border-glacier bg-ice px-3.5 py-2.5 font-mono text-xs font-medium text-ink tabular-nums">
                <span>Pass code: ENR-4821-9034</span>
                <span className="text-turquoise">GATE READY</span>
              </div>
            </div>
          </aside>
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
