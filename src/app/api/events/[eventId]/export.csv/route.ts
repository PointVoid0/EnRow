import { NextResponse } from "next/server";
import { z } from "zod";
import { formatAttendeesCsv } from "@/lib/domain/formatters";
import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const eventIdSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  const { eventId: rawEventId } = await context.params;
  const parsedId = eventIdSchema.safeParse(rawEventId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid event ID" }, { status: 400 });
  }

  const auth = await requireEventHost(parsedId.data);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("tickets")
    .select(
      `
      ticket_code,
      attendee_name,
      attendee_email,
      attendee_org,
      attendee_phone,
      status,
      checked_in_at,
      checked_in_by_label,
      created_at,
      ticket_tiers!inner ( name )
    `,
    )
    .eq("event_id", parsedId.data)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Failed to export CSV" }, { status: 500 });
  }

  const csv = formatAttendeesCsv(
    (data ?? []).map((row) => {
      const tier = Array.isArray(row.ticket_tiers)
        ? row.ticket_tiers[0]
        : row.ticket_tiers;
      return {
        ticketCode: row.ticket_code,
        attendeeName: row.attendee_name,
        attendeeEmail: row.attendee_email,
        attendeeOrg: row.attendee_org,
        attendeePhone: row.attendee_phone,
        tierName: tier?.name ?? "",
        status: row.status,
        checkedInAt: row.checked_in_at,
        checkedInByLabel: row.checked_in_by_label,
        createdAt: row.created_at,
      };
    }),
  );

  const safeSlug = auth.event.slug.replace(/[^a-z0-9-]/gi, "-");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="enrow-${safeSlug}-attendees.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
