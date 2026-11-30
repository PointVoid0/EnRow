import Link from "next/link";
import { notFound } from "next/navigation";
import { AttendeeCommandCenter } from "@/components/attendees/AttendeeCommandCenter";
import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function EventAttendeesPage({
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
    .select("id, title")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

  const { data: ticketRows } = await supabase
    .from("tickets")
    .select(
      `
      id,
      ticket_code,
      attendee_name,
      attendee_email,
      attendee_org,
      attendee_phone,
      status,
      email_status,
      checked_in_at,
      expected_amount_centavos,
      payment_ref_normalized,
      payment_proof_uploaded_at,
      payment_proof_purged_at,
      ticket_tiers!inner ( name )
    `,
    )
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });

  const attendees = (ticketRows ?? []).map((row) => {
    const tier = Array.isArray(row.ticket_tiers)
      ? row.ticket_tiers[0]
      : row.ticket_tiers;
    return {
      id: row.id,
      ticketCode: row.ticket_code,
      attendeeName: row.attendee_name,
      attendeeEmail: row.attendee_email,
      attendeeOrg: row.attendee_org,
      attendeePhone: row.attendee_phone,
      tierName: tier?.name ?? "",
      status: row.status,
      emailStatus: row.email_status,
      checkedInAt: row.checked_in_at,
      expectedAmountCentavos: row.expected_amount_centavos ?? 0,
      paymentRefNormalized: row.payment_ref_normalized ?? null,
      paymentProofUploadedAt: row.payment_proof_uploaded_at ?? null,
      paymentProofPurgedAt: row.payment_proof_purged_at ?? null,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {eventRow.title} — Attendees
          </h1>
          <p className="mt-1 text-sm text-muted">
            Approve registrations, resend emails, or run audited gate-day recovery.
          </p>
        </div>
        <Link
          href={`/dashboard/events/${eventId}`}
          className="text-sm font-semibold text-accent hover:underline"
        >
          Back to event
        </Link>
      </div>

      <AttendeeCommandCenter eventId={eventId} attendees={attendees} />
    </div>
  );
}
