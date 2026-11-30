import { after, NextResponse } from "next/server";
import { z } from "zod";
import { requireEventHostForTicket } from "@/lib/server/auth/host-auth";
import { dispatchRejectionEmail } from "@/lib/server/email/dispatch";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { adminRejectSchema } from "@/lib/validation/schemas";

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

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim().length > 0) {
      body = JSON.parse(raw);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = adminRejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const { data: updated, error } = await admin
    .from("tickets")
    .update({
      status: "REJECTED",
      rejection_reason: parsed.data.reason ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .in("status", ["PENDING_APPROVAL", "PENDING_VERIFICATION", "PENDING_PAYMENT"])
    .select("id, status")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Ticket cannot be rejected in its current status" },
      { status: 409 },
    );
  }

  await admin.from("ticket_audit_logs").insert({
    ticket_id: ticketId,
    event_id: auth.eventId,
    action: "REJECTED",
    actor_user_id: auth.userId,
    actor_label: auth.actorLabel,
    reason: parsed.data.reason ?? null,
  });

  after(async () => {
    await dispatchRejectionEmail(ticketId);
  });

  return NextResponse.json({ ticket: updated }, { status: 200 });
}
