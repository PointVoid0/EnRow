import { ArrowRight, QrCode, ShieldCheck, Zap } from "lucide-react";
import Link from "next/link";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: publicEvents } = await supabase
    .from("events")
    .select("id, slug, title, venue_name, starts_at, timezone, status")
    .eq("visibility", "PUBLIC")
    .eq("status", "PUBLISHED")
    .order("starts_at", { ascending: true })
    .limit(6);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
              <QrCode className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight">EnRow</span>
          </div>
          <nav className="flex flex-wrap items-center gap-3">
            <Link
              href="/search"
              className="enrow-pressable rounded-lg px-3.5 py-2 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Search
            </Link>
            {user ? (
              <>
                <Link
                  href="/wallet"
                  className="enrow-pressable rounded-lg px-3.5 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Ticket Wallet
                </Link>
                <Link
                  href="/settings/profile"
                  className="enrow-pressable rounded-lg px-3.5 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Profile
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Open dashboard
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="enrow-pressable rounded-lg px-3.5 py-2 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="enrow-pressable rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Host an event
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="text-sm font-semibold text-accent">
              EnRow — Verified Event Ticketing &amp; Fast Check-In
            </p>
            <h1 className="mt-3 max-w-xl text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
              Ticketing built for real gates, not forged screenshots.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">
              Frictionless guest registration for Philippine student orgs, clubs, and local event hosts. Every issued ticket carries a server-signed HMAC QR verified atomically in under 500 ms.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href={user ? "/dashboard/events/new" : "/signup"}
                className="enrow-pressable inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                Create your event
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/e/campus-tech-summit-2026"
                className="enrow-pressable rounded-lg border border-border bg-surface px-5 py-3 text-sm font-semibold text-ink hover:bg-subtle"
              >
                View sample event
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-dashed border-border pb-4">
              <div>
                <p className="text-xs font-semibold text-muted">Credential Preview</p>
                <p className="mt-0.5 text-base font-bold text-ink">Verified Entry Pass</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                ISSUED
              </span>
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center gap-2.5 text-ink">
                <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
                <span>Event-bound HMAC-SHA256 QR token</span>
              </div>
              <div className="flex items-center gap-2.5 text-ink">
                <Zap className="h-4 w-4 shrink-0 text-accent" />
                <span>Atomic single-use check-in against cloned QRs</span>
              </div>
            </div>
            <div className="mt-5 rounded-lg bg-subtle px-3.5 py-2.5 font-mono text-xs text-muted tabular-nums">
              v1.22222222.44444444.hmac_sig
            </div>
          </div>
        </div>

        {publicEvents && publicEvents.length > 0 && (
          <section className="mt-16 border-t border-border pt-10">
            <h2 className="text-xl font-bold text-ink">Upcoming public events</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {publicEvents.map((ev) => (
                <Link
                  key={ev.id}
                  href={`/e/${ev.slug}`}
                  className="enrow-hover-lift enrow-pressable rounded-xl border border-border bg-surface p-5 shadow-xs"
                >
                  <p className="text-base font-bold text-ink">{ev.title}</p>
                  <p className="mt-1 text-sm text-muted">{ev.venue_name}</p>
                  <p className="mt-3 font-mono text-xs text-accent tabular-nums">
                    Open registration
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
