import { Calendar, Plus, QrCode, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { formatEventTimeRange } from "@/lib/domain/formatters";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardHomePage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: managedMemberships } = await supabase
    .from("group_members")
    .select("group_id, role")
    .eq("user_id", user.id);

  const managedGroupIds = (managedMemberships ?? [])
    .filter((m) => m.role === "OWNER" || m.role === "ADMIN")
    .map((m) => m.group_id);

  let eventsQuery = supabase
    .from("events")
    .select(
      "id, slug, title, status, visibility, group_id, starts_at, ends_at, timezone, venue_name, max_capacity, groups(name)",
    )
    .order("starts_at", { ascending: false });

  eventsQuery =
    managedGroupIds.length > 0
      ? eventsQuery.or(
          `and(host_id.eq.${user.id},group_id.is.null),group_id.in.(${managedGroupIds.join(",")})`,
        )
      : eventsQuery.eq("host_id", user.id).is("group_id", null);

  const { data: events } = await eventsQuery;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Your events</h1>
          <p className="mt-1 text-sm text-muted">
            Create events, manage attendee approvals, and launch gate scanners.
          </p>
        </div>

        <Link
          href="/dashboard/events/new"
          className="enrow-pressable inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
        >
          <Plus className="h-4 w-4" />
          Create event
        </Link>
      </div>

      {!events || events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <p className="text-base font-bold text-ink">No events yet</p>
          <p className="mt-1 text-sm text-muted">
            Create your first event to open guest registration and issue cryptographic QR tickets.
          </p>
          <Link
            href="/dashboard/events/new"
            className="enrow-pressable mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" />
            Create your first event
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    tone={
                      ev.status === "PUBLISHED"
                        ? "green"
                        : ev.status === "CANCELLED"
                          ? "red"
                          : ev.status === "DRAFT"
                            ? "neutral"
                            : "amber"
                    }
                  >
                    {ev.status.replace("_", " ")}
                  </Badge>
                  <div className="flex flex-wrap items-center gap-2">
                    {(ev as { groups?: { name: string } | null }).groups?.name && (
                      <Badge tone="blue">
                        {(ev as { groups?: { name: string } | null }).groups!.name}
                      </Badge>
                    )}
                    <span className="font-mono text-xs text-muted">{ev.visibility}</span>
                  </div>
                </div>

                <h2 className="mt-3 text-lg font-bold text-ink">{ev.title}</h2>
                <p className="mt-1 text-xs text-muted">{ev.venue_name}</p>
                <p className="mt-2 flex items-center gap-1.5 font-mono text-xs text-muted tabular-nums">
                  <Calendar className="h-3.5 w-3.5 text-accent" />
                  {formatEventTimeRange(ev.starts_at, ev.ends_at, ev.timezone)}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <Link
                  href={`/dashboard/events/${ev.id}`}
                  className="enrow-pressable rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Edit event
                </Link>
                <Link
                  href={`/dashboard/events/${ev.id}/attendees`}
                  className="enrow-pressable inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  <Users className="h-3.5 w-3.5" />
                  Attendees
                </Link>
                <Link
                  href={`/dashboard/events/${ev.id}/gate-passes`}
                  className="enrow-pressable rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Gate passes
                </Link>
                <Link
                  href={`/scanner/${ev.id}`}
                  className="enrow-pressable inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Open scanner
                </Link>
                <Link
                  href={`/e/${ev.slug}`}
                  target="_blank"
                  className="ml-auto text-xs font-semibold text-accent hover:underline"
                >
                  Public page
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
