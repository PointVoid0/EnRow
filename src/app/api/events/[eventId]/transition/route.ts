import { after, NextResponse } from "next/server";
import { z } from "zod";
import { canTransitionEventStatus } from "@/lib/domain/event-lifecycle";
import { hasEventManagementAccess } from "@/lib/server/auth/host-auth";
import { dispatchBulkEventNotice } from "@/lib/server/email/dispatch";
import { hasActivePayoutChannel } from "@/lib/server/payouts/channels";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { transitionEventSchema } from "@/lib/validation/schemas";

const eventIdParamSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  const { eventId: rawEventId } = await context.params;
  const eventIdParsed = eventIdParamSchema.safeParse(rawEventId);
  if (!eventIdParsed.success) {
    return NextResponse.json({ error: "Invalid event ID" }, { status: 400 });
  }
  const eventId = eventIdParsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = transitionEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("events")
    .select("id, status, host_id, group_id")
    .eq("id", eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (!(await hasEventManagementAccess(supabase, user.id, existing))) {
    return NextResponse.json(
      { error: "Only the event host or a group Owner/Admin can change event status" },
      { status: 403 },
    );
  }

  const { toStatus } = parsed.data;
  if (!canTransitionEventStatus(existing.status, toStatus)) {
    return NextResponse.json(
      { error: `Cannot transition event from ${existing.status} to ${toStatus}` },
      { status: 400 },
    );
  }

  if (toStatus === "PUBLISHED") {
    const { data: paidTiers } = await supabase
      .from("ticket_tiers")
      .select("id")
      .eq("event_id", eventId)
      .gt("price_centavos", 0)
      .eq("is_active", true)
      .limit(1);

    if (
      paidTiers &&
      paidTiers.length > 0 &&
      !(await hasActivePayoutChannel({
        hostId: existing.host_id,
        groupId: existing.group_id ?? null,
      }))
    ) {
      return NextResponse.json(
        {
          error:
            "Configure at least one active PH e-wallet payout channel before publishing a paid event.",
        },
        { status: 400 },
      );
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from("events")
    .update({ status: toStatus, updated_at: new Date().toISOString() })
    .eq("id", eventId)
    .select()
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message ?? "Failed to update event status" },
      { status: 400 },
    );
  }

  if (
    toStatus === "CANCELLED" &&
    (existing.status === "PUBLISHED" || existing.status === "REGISTRATION_CLOSED")
  ) {
    after(async () => {
      await dispatchBulkEventNotice(eventId, "CANCELLED");
    });
  }

  return NextResponse.json({ event: updated }, { status: 200 });
}
