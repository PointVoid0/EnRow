import { Calendar, MapPin, QrCode } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { formatEventTimeRange } from "@/lib/domain/formatters";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function UpcomingEventsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let accountLabel: string | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("username, full_name")
      .eq("id", user.id)
      .maybeSingle();
    accountLabel = profile?.username
      ? `@${profile.username}`
      : profile?.full_name?.trim() || "Dashboard";
  }

  const { data: publicEvents } = await supabase
    .from("events")
    .select("id, slug, title, venue_name, venue_address, starts_at, ends_at, timezone, status")
    .eq("visibility", "PUBLIC")
    .eq("status", "PUBLISHED")
    .order("starts_at", { ascending: true })
    .limit(50);

  return (
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href={user ? "/dashboard" : "/"}
            aria-label="EnRow"
            className="enrow-pressable flex items-center gap-2.5"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent bg-accent text-white shadow-[1px_1px_0_rgba(16,35,62,0.2)]">
              <QrCode className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight">EnRow</span>
          </Link>

          <nav className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Link
              href="/search"
              className="enrow-pressable rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Search
            </Link>
            {user ? (
              <>
                <Link
                  href="/dashboard?tab=wallet"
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
                  Create account
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-ink">
              Upcoming public events
            </h1>
            <p className="mt-1 text-sm text-muted">
              Browse verified events open for registration across EnRow.
            </p>
          </div>
          <Link
            href="/search"
            className="text-sm font-semibold text-accent hover:underline"
          >
            Search by title, venue, or @username &rarr;
          </Link>
        </div>

        {!publicEvents || publicEvents.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
            <p className="text-base font-bold text-ink">No upcoming public events right now</p>
            <p className="mt-1 text-sm text-muted">
              Check back soon or create your own event from the dashboard.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {publicEvents.map((ev) => (
              <Link
                key={ev.id}
                href={`/e/${ev.slug}`}
                className="enrow-frost-card enrow-hover-lift enrow-pressable flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="green">Open</Badge>
                  </div>
                  <h2 className="mt-3 text-base font-bold text-ink">{ev.title}</h2>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-muted">
                    <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{formatEventTimeRange(ev.starts_at, ev.ends_at, ev.timezone)}</span>
                  </p>
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{ev.venue_name}</span>
                  </p>
                </div>

                <p className="mt-4 font-mono text-xs font-semibold text-accent">
                  View event &amp; register &rarr;
                </p>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
