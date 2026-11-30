import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requireEventHostForTicket } from "@/lib/server/auth/host-auth";
import { dispatchTicketIssuedEmail } from "@/lib/server/email/dispatch";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const ticketIdSchema = z.string().uuid();

export async function POST(
  _request: Request,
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

  if (auth.eventStatus === "CANCELLED" || auth.eventStatus === "COMPLETED") {
    return NextResponse.json(
      { error: `Cannot approve tickets for a ${auth.eventStatus.toLowerCase()} event` },
      { status: 409 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: updated, error } = await admin
    .from("tickets")
    .update({
      status: "ISSUED",
      qr_version: 1,
      approved_by: auth.userId,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .in("status", ["PENDING_APPROVAL", "PENDING_VERIFICATION"])
    .select("id, status, qr_version")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Ticket is not awaiting approval or could not be approved" },
      { status: 409 },
    );
  }

  await admin.from("ticket_audit_logs").insert({
    ticket_id: ticketId,
    event_id: auth.eventId,
    action: "APPROVED",
    actor_user_id: auth.userId,
    actor_label: auth.actorLabel,
  });

  after(async () => {
    await dispatchTicketIssuedEmail(ticketId);
  });

  return NextResponse.json({ ticket: updated }, { status: 200 });
}
