import { after, NextResponse } from "next/server";
import { z } from "zod";
import { generateTicketCode } from "@/lib/domain/formatters";
import {
  checkSlidingWindowRateLimit,
  getClientIp,
} from "@/lib/server/auth/rate-limit";
import {
  dispatchPaymentHoldEmail,
  dispatchPendingApprovalEmail,
  dispatchRecoveryEmail,
  dispatchTicketIssuedEmail,
} from "@/lib/server/email/dispatch";
import {
  createTicketStatusToken,
  hasRecentRecoveryToken,
} from "@/lib/server/tickets/status-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { guestRegisterSchema } from "@/lib/validation/schemas";

const eventIdSchema = z.string().uuid();

const NEUTRAL_CONFIRMATION = {
  ok: true,
  message:
    "Check your email — we've sent your registration confirmation or ticket recovery link.",
} as const;

interface ReserveRpcResult {
  outcome:
    | "CREATED"
    | "DUPLICATE_EMAIL"
    | "SOLD_OUT"
    | "REGISTRATION_CLOSED"
    | "EVENT_NOT_FOUND"
    | "TIER_NOT_FOUND"
    | "GROUP_MEMBERS_ONLY"
    | "PAYOUT_NOT_CONFIGURED";
  ticket_id?: string;
  ticket_code?: string;
  status?: string;
  existing_ticket_id?: string;
  existing_status?: string;
}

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
    key: `register:${eventId}:${ip}`,
    limit: 15,
    windowMs: 60_000,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = guestRegisterSchema.safeParse(body);
  if (!parsed.success) {
    // Silent neutral response if honeypot tripped
    if (
      typeof body === "object" &&
      body !== null &&
      "website" in body &&
      typeof (body as { website?: unknown }).website === "string" &&
      (body as { website: string }).website.length > 0
    ) {
      return NextResponse.json(NEUTRAL_CONFIRMATION, { status: 200 });
    }

    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const admin = createAdminSupabaseClient();
  const { data: eventRow } = await admin
    .from("events")
    .select("id, visibility, group_id")
    .eq("id", eventId)
    .maybeSingle();

  const isGroupOnly = eventRow?.visibility === "GROUP_ONLY";
  if (isGroupOnly && (!user || !user.email)) {
    return NextResponse.json(
      { error: "Sign in with a group member account to register for this event." },
      { status: 401 },
    );
  }

  const effectiveEmail = isGroupOnly ? user!.email!.trim().toLowerCase() : input.attendeeEmail;
  const matchingUserId =
    isGroupOnly ||
    (user?.email && user.email.toLowerCase() === input.attendeeEmail.trim().toLowerCase())
      ? user?.id
      : undefined;

  const { data: rpcRaw, error: rpcErr } = await admin.rpc("reserve_ticket_seat", {
    p_event_id: eventId,
    p_tier_id: input.tierId,
    p_ticket_code: generateTicketCode(),
    p_attendee_name: input.attendeeName,
    p_attendee_email: effectiveEmail,
    p_attendee_org: input.attendeeOrg,
    p_attendee_phone: input.attendeePhone,
    p_ra10173_consent_at: new Date().toISOString(),
    p_user_id: matchingUserId,
  });

  if (rpcErr || !rpcRaw) {
    return NextResponse.json(
      { error: rpcErr?.message ?? "Failed to reserve ticket" },
      { status: 500 },
    );
  }

  const result = rpcRaw as unknown as ReserveRpcResult;

  if (result.outcome === "EVENT_NOT_FOUND" || result.outcome === "TIER_NOT_FOUND") {
    return NextResponse.json({ error: "Event or ticket tier not found" }, { status: 404 });
  }

  if (result.outcome === "GROUP_MEMBERS_ONLY") {
    return NextResponse.json(
      { error: "Only members of the hosting group can register for this event." },
      { status: 403 },
    );
  }

  if (result.outcome === "REGISTRATION_CLOSED") {
    return NextResponse.json(
      { error: "Registration is closed for this event." },
      { status: 409 },
    );
  }

  if (result.outcome === "SOLD_OUT") {
    return NextResponse.json(
      { error: "No seats remaining for this tier or event." },
      { status: 409 },
    );
  }

  if (result.outcome === "PAYOUT_NOT_CONFIGURED") {
    return NextResponse.json(
      { error: "Organizer has not configured a payout channel for this paid ticket yet." },
      { status: 400 },
    );
  }

  if (result.outcome === "CREATED" && result.ticket_id) {
    const ticketId = result.ticket_id;
    const status = result.status;
    after(async () => {
      if (status === "ISSUED") {
        await dispatchTicketIssuedEmail(ticketId);
      } else if (status === "PENDING_APPROVAL") {
        await dispatchPendingApprovalEmail(ticketId);
      } else if (status === "PENDING_PAYMENT") {
        await dispatchPaymentHoldEmail(ticketId);
      }
    });
    return NextResponse.json(NEUTRAL_CONFIRMATION, { status: 200 });
  }

  if (result.outcome === "DUPLICATE_EMAIL" && result.existing_ticket_id) {
    const existingTicketId = result.existing_ticket_id;
    after(async () => {
      if (matchingUserId) {
        try {
          await admin
            .from("tickets")
            .update({ user_id: matchingUserId })
            .eq("id", existingTicketId)
            .is("user_id", null);
        } catch {
          // Best-effort ticket link when verified user registers again.
        }
      }
      const cooledDown = await hasRecentRecoveryToken(existingTicketId);
      if (!cooledDown) {
        const rawToken = await createTicketStatusToken(existingTicketId, "RECOVERY");
        await dispatchRecoveryEmail(existingTicketId, rawToken);
      }
    });
    return NextResponse.json(NEUTRAL_CONFIRMATION, { status: 200 });
  }

  return NextResponse.json(NEUTRAL_CONFIRMATION, { status: 200 });
}
