import { after, NextResponse } from "next/server";
import { z } from "zod";
import {
  checkSlidingWindowRateLimit,
  getClientIp,
} from "@/lib/server/auth/rate-limit";
import { dispatchRecoveryEmail } from "@/lib/server/email/dispatch";
import {
  createTicketStatusToken,
  hasRecentRecoveryToken,
} from "@/lib/server/tickets/status-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { recoverTicketSchema } from "@/lib/validation/schemas";

const eventIdSchema = z.string().uuid();

const NEUTRAL_RECOVERY_RESPONSE = {
  ok: true,
  message:
    "If an active registration matches that email, a recovery link is on its way.",
} as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  const { eventId: rawEventId } = await context.params;
  const eventIdParsed = eventIdSchema.safeParse(rawEventId);
  if (!eventIdParsed.success) {
    return NextResponse.json({ error: "Invalid event ID" }, { status: 400 });
  }
  const eventId = eventIdParsed.data;

  const ip = getClientIp(request);
  const limit = checkSlidingWindowRateLimit({
    key: `recover:${eventId}:${ip}`,
    limit: 10,
    windowMs: 60_000,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many recovery requests. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = recoverTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: eventRow } = await admin
    .from("events")
    .select("id, status")
    .eq("id", eventId)
    .maybeSingle();

  if (
    !eventRow ||
    (eventRow.status !== "PUBLISHED" && eventRow.status !== "REGISTRATION_CLOSED")
  ) {
    return NextResponse.json(NEUTRAL_RECOVERY_RESPONSE, { status: 200 });
  }

  const emailNorm = parsed.data.attendeeEmail.trim().toLowerCase();
  const { data: ticketRow } = await admin
    .from("tickets")
    .select("id")
    .eq("event_id", eventId)
    .eq("attendee_email_normalized", emailNorm)
    .not("status", "in", "(EXPIRED,REJECTED,REVOKED)")
    .limit(1)
    .maybeSingle();

  if (ticketRow) {
    const ticketId = ticketRow.id;
    after(async () => {
      const cooledDown = await hasRecentRecoveryToken(ticketId);
      if (!cooledDown) {
        const rawToken = await createTicketStatusToken(ticketId, "RECOVERY");
        await dispatchRecoveryEmail(ticketId, rawToken);
      }
    });
  }

  return NextResponse.json(NEUTRAL_RECOVERY_RESPONSE, { status: 200 });
}
