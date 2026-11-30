import Link from "next/link";
import { notFound } from "next/navigation";
import {
  EventEditorForm,
  type ManagedGroupOption,
} from "@/components/events/EventEditorForm";
import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const hostAuth = await requireEventHost(eventId);
  if (!hostAuth.ok) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const { data: eventRow } = await supabase
    .from("events")
    .select("*, groups(id, name, slug)")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

  const groupRel = (eventRow as { groups?: { id: string; name: string; slug: string } | null })
    .groups;
  const managedGroups: ManagedGroupOption[] = groupRel ? [groupRel] : [];

  const { data: tierRows } = await supabase
    .from("ticket_tiers")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {eventRow.title}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Public URL: <span className="font-mono">/e/{eventRow.slug}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/dashboard/events/${eventId}/attendees`}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
          >
            Attendees
          </Link>
          <Link
            href={`/dashboard/events/${eventId}/gate-passes`}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
          >
            Gate passes
          </Link>
          <Link
            href={`/scanner/${eventId}`}
            className="rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            Open scanner
          </Link>
        </div>
      </div>

      <EventEditorForm
        managedGroups={managedGroups}
        initialEvent={{
          id: eventRow.id,
          title: eventRow.title,
          slug: eventRow.slug,
          description: eventRow.description,
          status: eventRow.status,
          visibility:
            eventRow.visibility === "GROUP_ONLY"
              ? "GROUP_ONLY"
              : eventRow.visibility === "UNLISTED"
                ? "UNLISTED"
                : "PUBLIC",
          groupId: eventRow.group_id,
          bannerUrl: eventRow.banner_url,
          requiresApproval: eventRow.requires_approval,
          maxCapacity: eventRow.max_capacity ? String(eventRow.max_capacity) : "",
          seatHoldMinutes: eventRow.seat_hold_minutes ?? 20,
          venueName: eventRow.venue_name,
          venueAddress: eventRow.venue_address,
          venueLat: eventRow.venue_lat,
          venueLng: eventRow.venue_lng,
          startsAt: eventRow.starts_at,
          endsAt: eventRow.ends_at,
          tiers: (tierRows ?? []).map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description,
            maxCapacity: t.max_capacity ? String(t.max_capacity) : "",
            priceCentavos: t.price_centavos ?? 0,
          })),
        }}
      />
    </div>
  );
}
