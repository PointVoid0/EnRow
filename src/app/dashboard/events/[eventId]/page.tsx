import Link from "next/link";
import { notFound } from "next/navigation";
import { EventEditorForm } from "@/components/events/EventEditorForm";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: eventRow } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .eq("host_id", user!.id)
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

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
        initialEvent={{
          id: eventRow.id,
          title: eventRow.title,
          slug: eventRow.slug,
          description: eventRow.description,
          status: eventRow.status,
          visibility: eventRow.visibility === "UNLISTED" ? "UNLISTED" : "PUBLIC",
          requiresApproval: eventRow.requires_approval,
          maxCapacity: eventRow.max_capacity ? String(eventRow.max_capacity) : "",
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
          })),
        }}
      />
    </div>
  );
}
