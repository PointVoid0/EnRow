import { after, NextResponse } from "next/server";
import { hasEventManagementAccess } from "@/lib/server/auth/host-auth";
import { hasActivePayoutChannel } from "@/lib/server/payouts/channels";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { z } from "zod";
import { dispatchBulkEventNotice } from "@/lib/server/email/dispatch";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateEventSchema } from "@/lib/validation/schemas";

const eventIdParamSchema = z.string().uuid();

function sameMinute(a: string, b: string): boolean {
  const ta = new Date(a).getTime();
  const tb = new Date(b).getTime();
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) {
    return a === b;
  }
  return Math.floor(ta / 60_000) === Math.floor(tb / 60_000);
}

export async function PATCH(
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

  const parsed = updateEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const { data: existing, error: existingErr } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (existingErr || !existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (!(await hasEventManagementAccess(supabase, user.id, existing))) {
    return NextResponse.json(
      { error: "Only the event host or a group Owner/Admin can update this event" },
      { status: 403 },
    );
  }

  const input = parsed.data;
  if (input.visibility === "GROUP_ONLY" && !existing.group_id) {
    return NextResponse.json(
      { error: "Group-only visibility requires a group-hosted event." },
      { status: 400 },
    );
  }

  if (
    input.bannerUrl &&
    input.bannerUrl !== existing.banner_url &&
    !isOwnedPublicMediaUrl(input.bannerUrl, "event-banners", user.id)
  ) {
    return NextResponse.json(
      { error: "Banner URL must point to an image uploaded by your account." },
      { status: 400 },
    );
  }

  const nextStartsAt = input.startsAt ?? existing.starts_at;
  const nextEndsAt = input.endsAt ?? existing.ends_at;
  if (new Date(nextEndsAt).getTime() <= new Date(nextStartsAt).getTime()) {
    return NextResponse.json(
      { error: "Event end time must be after start time" },
      { status: 400 },
    );
  }

  if (
    existing.status === "PUBLISHED" &&
    input.tiers?.some((tier) => tier.priceCentavos > 0) &&
    !(await hasActivePayoutChannel({
      hostId: existing.host_id,
      groupId: existing.group_id ?? null,
    }))
  ) {
    return NextResponse.json(
      {
        error:
          "Configure at least one active PH e-wallet payout channel before publishing paid ticket tiers.",
      },
      { status: 400 },
    );
  }

  const scheduleOrVenueChanged =
    (input.startsAt !== undefined && !sameMinute(input.startsAt, existing.starts_at)) ||
    (input.endsAt !== undefined && !sameMinute(input.endsAt, existing.ends_at)) ||
    (input.venueName !== undefined &&
      input.venueName.trim() !== existing.venue_name.trim());

  const { data: updated, error: updateErr } = await supabase
    .from("events")
    .update({
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      ...(input.bannerUrl !== undefined ? { banner_url: input.bannerUrl } : {}),
      ...(input.requiresApproval !== undefined
        ? { requires_approval: input.requiresApproval }
        : {}),
      ...(input.maxCapacity !== undefined ? { max_capacity: input.maxCapacity } : {}),
      ...(input.seatHoldMinutes !== undefined
        ? { seat_hold_minutes: input.seatHoldMinutes }
        : {}),
      ...(input.venueName !== undefined ? { venue_name: input.venueName } : {}),
      ...(input.venueAddress !== undefined ? { venue_address: input.venueAddress } : {}),
      ...(input.venueLat !== undefined ? { venue_lat: input.venueLat } : {}),
      ...(input.venueLng !== undefined ? { venue_lng: input.venueLng } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      ...(input.startsAt !== undefined ? { starts_at: input.startsAt } : {}),
      ...(input.endsAt !== undefined ? { ends_at: input.endsAt } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", eventId)
    .select()
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message ?? "Failed to update event" },
      { status: 400 },
    );
  }

  if (input.tiers) {
    for (let i = 0; i < input.tiers.length; i++) {
      const tier = input.tiers[i]!;
      if (tier.id) {
        const { error: tierUpdateErr } = await supabase
          .from("ticket_tiers")
          .update({
            name: tier.name,
            description: tier.description,
            price_centavos: tier.priceCentavos,
            max_capacity: tier.maxCapacity,
            sort_order: i,
          })
          .eq("id", tier.id)
          .eq("event_id", eventId);

        if (tierUpdateErr) {
          return NextResponse.json(
            { error: tierUpdateErr.message },
            { status: 400 },
          );
        }
      } else {
        const { error: tierInsertErr } = await supabase.from("ticket_tiers").insert({
          event_id: eventId,
          name: tier.name,
          description: tier.description,
          price_centavos: tier.priceCentavos,
          max_capacity: tier.maxCapacity,
          sort_order: i,
          is_active: true,
        });

        if (tierInsertErr) {
          return NextResponse.json(
            { error: tierInsertErr.message },
            { status: 400 },
          );
        }
      }
    }
  }

  const { data: tiers } = await supabase
    .from("ticket_tiers")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });

  if (
    scheduleOrVenueChanged &&
    (updated.status === "PUBLISHED" || updated.status === "REGISTRATION_CLOSED")
  ) {
    after(async () => {
      await dispatchBulkEventNotice(eventId, "RESCHEDULED");
    });
  }

  return NextResponse.json({ event: updated, tiers: tiers ?? [] }, { status: 200 });
}
