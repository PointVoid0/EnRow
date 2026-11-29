import { NextResponse } from "next/server";
import { z } from "zod";
import { maskTicketCode } from "@/lib/domain/formatters";
import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const eventIdSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  const { eventId: rawEventId } = await context.params;
  const eventIdParsed = eventIdSchema.safeParse(rawEventId);
  if (!eventIdParsed.success) {
    return NextResponse.json({ error: "Invalid event ID" }, { status: 400 });
  }
  const eventId = eventIdParsed.data;

  const auth = await authorizeScannerForEvent(eventId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.reason }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get("q") ?? "").trim();
  const safeQuery = rawQuery.replace(/[,()%*\\]/g, "").slice(0, 80);

  if (safeQuery.length < 2) {
    return NextResponse.json({ results: [] }, { status: 200 });
  }

  const admin = createAdminSupabaseClient();
  const pattern = `%${safeQuery}%`;
  const { data, error } = await admin
    .from("tickets")
    .select(
      `
      id,
      ticket_code,
      attendee_name,
      attendee_org,
      status,
      checked_in_at,
      ticket_tiers!inner ( name )
    `,
    )
    .eq("event_id", eventId)
    .or(`attendee_name.ilike.${pattern},attendee_org.ilike.${pattern},ticket_code.ilike.${pattern}`)
    .order("attendee_name", { ascending: true })
    .limit(25);

  if (error) {
    return NextResponse.json({ error: "Lookup failed" }, { status: 500 });
  }

  const results = (data ?? []).map((row) => {
    const tier = Array.isArray(row.ticket_tiers) ? row.ticket_tiers[0] : row.ticket_tiers;
    return {
      id: row.id,
      maskedTicketCode: maskTicketCode(row.ticket_code),
      attendeeName: row.attendee_name,
      attendeeOrg: row.attendee_org,
      tierName: tier?.name ?? "",
      status: row.status,
      checkedInAt: row.checked_in_at,
    };
  });

  return NextResponse.json({ results }, { status: 200 });
}
