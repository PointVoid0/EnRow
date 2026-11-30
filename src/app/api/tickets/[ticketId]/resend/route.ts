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
      { error: `Cannot resend QR tickets for a ${auth.eventStatus.toLowerCase()} event` },
      { status: 409 },
    );
  }

  if (auth.ticket.status !== "ISSUED") {
    return NextResponse.json(
      { error: "Only ISSUED tickets can have their QR email resent" },
      { status: 409 },
    );
  }

  const admin = createAdminSupabaseClient();
  await admin.from("ticket_audit_logs").insert({
    ticket_id: ticketId,
    event_id: auth.eventId,
    action: "EMAIL_RESENT",
    actor_user_id: auth.userId,
    actor_label: auth.actorLabel,
  });

  after(async () => {
    await dispatchTicketIssuedEmail(ticketId);
  });

  return NextResponse.json({ queued: true }, { status: 200 });
}
