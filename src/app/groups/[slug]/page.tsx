import Link from "next/link";
import { notFound } from "next/navigation";
import { Calendar, MapPin, ShieldCheck, Users } from "lucide-react";

import { formatEventTimeRange } from "@/lib/domain/formatters";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface PublicGroupShowcase {
  id: string;
  slug: string;
  name: string;
  description: string;
  avatar_url: string | null;
  join_mode: "INSTANT" | "APPROVAL_REQUIRED";
  member_count: number;
  max_members: number | null;
  events: Array<{
    id: string;
    slug: string;
    title: string;
    starts_at: string;
    ends_at: string;
    timezone: string;
    venue_name: string;
    banner_url: string | null;
    status: string;
  }>;
}

export default async function PublicGroupShowcasePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createServerSupabaseClient();
  const [{ data: rpcData }, { data: authData }] = await Promise.all([
    supabase.rpc("get_public_group", { p_slug: slug }),
    supabase.auth.getUser(),
  ]);

  if (!rpcData || typeof rpcData !== "object") {
    notFound();
  }

  const group = rpcData as unknown as PublicGroupShowcase;
  const signedIn = Boolean(authData.user);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link
            href={signedIn ? "/dashboard" : "/"}
            className="text-base font-bold tracking-tight text-accent"
          >
            EnRow
          </Link>
          <div className="flex items-center gap-3 text-sm font-medium">
            <Link href="/search" className="text-muted hover:text-ink">
              Explore
            </Link>
            <Link
              href={signedIn ? "/dashboard/groups" : "/login"}
              className="enrow-pressable rounded-lg bg-ink px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {signedIn ? "Groups Workspace" : "Sign In"}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-xs sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              {group.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={group.avatar_url}
                  alt={group.name}
                  className="h-16 w-16 rounded-2xl border border-border object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-subtle text-xl font-bold text-ink">
                  {group.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="font-mono text-xs text-muted">/groups/{group.slug}</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  {group.name}
                </h1>
                {group.description && (
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                    {group.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-3 py-1.5 font-semibold text-ink tabular-nums">
                <Users className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                {group.member_count}
                {group.max_members ? ` / ${group.max_members}` : ""} members
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-3 py-1.5 font-semibold text-ink">
                <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                {group.join_mode === "INSTANT" ? "Instant Join" : "Approval Required"}
              </span>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-bold tracking-tight text-ink">Public Events</h2>
          {group.events.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-10 text-center text-sm text-muted">
              No public events listed yet. Check back soon!
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {group.events.map((ev) => (
                <Link
                  key={ev.id}
                  href={`/e/${ev.slug}`}
                  className="enrow-pressable enrow-hover-lift overflow-hidden rounded-2xl border border-border bg-surface shadow-xs"
                >
                  {ev.banner_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={ev.banner_url}
                      alt={ev.title}
                      className="h-40 w-full object-cover"
                    />
                  )}
                  <div className="p-5">
                    <h3 className="font-semibold text-ink">{ev.title}</h3>
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                      <Calendar className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      {formatEventTimeRange(ev.starts_at, ev.ends_at, ev.timezone)}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                      <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      {ev.venue_name}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
