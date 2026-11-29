import Link from "next/link";
import { notFound } from "next/navigation";
import { GatePassManager } from "@/components/scanner/GatePassManager";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function EventGatePassesPage({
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
    .select("id, title, starts_at, ends_at")
    .eq("id", eventId)
    .eq("host_id", user!.id)
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

  const { data: passes } = await supabase
    .from("gate_passes")
    .select("id, label, valid_from, valid_until, revoked_at, created_at")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });

  const defaultFrom = new Date(
    new Date(eventRow.starts_at).getTime() - 2 * 3_600_000,
  ).toISOString();
  const defaultUntil = new Date(
    new Date(eventRow.ends_at).getTime() + 2 * 3_600_000,
  ).toISOString();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {eventRow.title} — Gate Passes
          </h1>
          <p className="mt-1 text-sm text-muted">
            Temporary PIN-protected scanner links for event volunteers.
          </p>
        </div>
        <Link
          href={`/dashboard/events/${eventId}`}
          className="text-sm font-semibold text-accent hover:underline"
        >
          Back to event
        </Link>
      </div>

      <GatePassManager
        eventId={eventId}
        defaultValidFrom={defaultFrom}
        defaultValidUntil={defaultUntil}
        initialPasses={passes ?? []}
      />
    </div>
  );
}
