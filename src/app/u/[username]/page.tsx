import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { formatEventTimeRange } from "@/lib/domain/formatters";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

interface PublicEventSummary {
  id: string;
  slug: string;
  title: string;
  status: string;
  venue_name: string;
  timezone: string;
  starts_at: string;
  ends_at: string;
}

interface PublicGroupMembershipSummary {
  id: string;
  slug: string;
  name: string;
  avatar_url: string | null;
  role: string;
}

interface PublicProfilePayload {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  show_events_attended: boolean;
  show_groups_joined: boolean;
  hosted_events: PublicEventSummary[];
  attended_events: PublicEventSummary[];
  groups: PublicGroupMembershipSummary[];
}

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username: rawUsername } = await params;
  let decodedUsername: string;
  try {
    decodedUsername = decodeURIComponent(rawUsername);
  } catch {
    notFound();
  }
  const parsed = usernameSchema.safeParse(decodedUsername.replace(/^@/, ""));

  if (!parsed.success) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const [{ data: authData }, { data, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("get_public_profile", {
      p_username: parsed.data,
    }),
  ]);
  const currentUser = authData.user;

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    notFound();
  }

  const profile = data as unknown as PublicProfilePayload;
  const displayName = profile.full_name?.trim() || `@${profile.username}`;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const hostedEvents = Array.isArray(profile.hosted_events) ? profile.hosted_events : [];
  const attendedEvents = Array.isArray(profile.attended_events) ? profile.attended_events : [];

  return (
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <Link
            href={currentUser ? "/dashboard" : "/"}
            className="text-lg font-bold tracking-tight text-accent"
          >
            EnRow
          </Link>
          <div className="flex flex-wrap items-center gap-3 text-sm font-medium">
            <Link href="/events" className="text-ink hover:text-accent">
              Events
            </Link>
            <Link href="/search" className="text-ink hover:text-accent">
              Search
            </Link>
            {currentUser ? (
              <>
                <Link href="/dashboard?tab=wallet" className="text-ink hover:text-accent">
                  Ticket Wallet
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(`/u/${profile.username}`)}`}
                className="enrow-pressable rounded-lg border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-8 px-4 py-10">
        <section className="flex flex-wrap items-center gap-5 rounded-xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-subtle text-xl font-bold text-ink">
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt={`${displayName} avatar`}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold tracking-tight text-ink">{displayName}</h1>
            <p className="mt-0.5 font-mono text-sm text-muted">@{profile.username}</p>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-ink">Public Events Hosted</h2>
            <Badge tone="neutral">{hostedEvents.length}</Badge>
          </div>
          {hostedEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
              No public solo events hosted yet.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {hostedEvents.map((evt) => (
                <Link
                  key={evt.id}
                  href={`/e/${evt.slug}`}
                  className="enrow-pressable block rounded-xl border border-border bg-surface p-5 shadow-sm hover:border-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{evt.title}</span>
                    <Badge tone={evt.status === "PUBLISHED" ? "green" : "neutral"}>
                      {evt.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    {formatEventTimeRange(evt.starts_at, evt.ends_at, evt.timezone)}
                  </p>
                  <p className="mt-1 text-xs text-muted">{evt.venue_name}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {profile.show_events_attended && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-ink">Events Attended</h2>
              <Badge tone="neutral">{attendedEvents.length}</Badge>
            </div>
            {attendedEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
                No public attended events recorded yet.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {attendedEvents.map((evt) => (
                  <Link
                    key={evt.id}
                    href={`/e/${evt.slug}`}
                    className="enrow-pressable block rounded-xl border border-border bg-surface p-5 shadow-sm hover:border-accent"
                  >
                    <span className="font-semibold text-ink">{evt.title}</span>
                    <p className="mt-2 text-xs text-muted">
                      {formatEventTimeRange(evt.starts_at, evt.ends_at, evt.timezone)}
                    </p>
                    <p className="mt-1 text-xs text-muted">{evt.venue_name}</p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {profile.show_groups_joined && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-ink">Groups Joined</h2>
              <Badge tone="neutral">{Array.isArray(profile.groups) ? profile.groups.length : 0}</Badge>
            </div>
            {!Array.isArray(profile.groups) || profile.groups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
                No public groups joined yet.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.groups.map((grp) => (
                  <Link
                    key={grp.id}
                    href={`/groups/${grp.slug}`}
                    className="enrow-pressable flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-accent"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {grp.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={grp.avatar_url}
                          alt={grp.name}
                          className="h-10 w-10 shrink-0 rounded-xl border border-border object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-subtle text-xs font-bold text-ink">
                          {grp.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{grp.name}</p>
                        <p className="font-mono text-xs text-muted">/groups/{grp.slug}</p>
                      </div>
                    </div>
                    <Badge tone="neutral">{grp.role}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
