import { NextResponse } from "next/server";
import { z } from "zod";
import { requireEventHostForTicket } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { adminTicketActionSchema } from "@/lib/validation/schemas";

const ticketIdSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ ticketId: string }> },
) {
  const { ticketId: rawTicketId } = await context.params;
  const parsedId = ticketIdSchema.safeParse(rawTicketId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid ticket ID" }, { status: 400 });
  }
  const ticketId = parsedId.data;

  const auth = await requireEventHostForTicket(ticketId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = adminTicketActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Audit reason is required", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: updated, error } = await admin
    .from("tickets")
    .update({
      status: "REVOKED",
      revocation_reason: parsed.data.reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .in("status", ["ISSUED", "CHECKED_IN"])
    .select("id, status")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Only issued or checked-in tickets can be revoked" },
      { status: 409 },
    );
  }

  await admin.from("ticket_audit_logs").insert({
    ticket_id: ticketId,
    event_id: auth.eventId,
    action: "REVOKED",
    actor_user_id: auth.userId,
    actor_label: auth.actorLabel,
    reason: parsed.data.reason,
  });

  return NextResponse.json({ ticket: updated }, { status: 200 });
}
