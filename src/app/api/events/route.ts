import { after, NextResponse } from "next/server";
import { z } from "zod";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createEventSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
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

  const parsed = createEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const input = parsed.data;
  if (input.visibility === "GROUP_ONLY" && !input.groupId) {
    return NextResponse.json(
      { error: "Group-only events must be hosted by a Group." },
      { status: 400 },
    );
  }

  if (
    input.bannerUrl &&
    !isOwnedPublicMediaUrl(input.bannerUrl, "event-banners", user.id)
  ) {
    return NextResponse.json(
      { error: "Banner URL must point to an image uploaded by your account." },
      { status: 400 },
    );
  }

  if (input.groupId) {
    const { data: membership } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", input.groupId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership || (membership.role !== "OWNER" && membership.role !== "ADMIN")) {
      return NextResponse.json(
        { error: "Only a group Owner or Admin can create events for this group." },
        { status: 403 },
      );
    }

    const { data: group } = await supabase
      .from("groups")
      .select("id, archived_at")
      .eq("id", input.groupId)
      .maybeSingle();

    if (!group) {
      return NextResponse.json({ error: "Hosting group not found." }, { status: 404 });
    }
    if (group.archived_at) {
      return NextResponse.json(
        { error: "Archived groups cannot create new events." },
        { status: 409 },
      );
    }
  }

  const { data: event, error: eventErr } = await supabase
    .from("events")
    .insert({
      host_id: user.id,
      group_id: input.groupId ?? null,
      banner_url: input.bannerUrl ?? null,
      slug: input.slug,
      title: input.title,
      description: input.description,
      status: "DRAFT",
      visibility: input.visibility,
      requires_approval: input.requiresApproval,
      max_capacity: input.maxCapacity,
      seat_hold_minutes: input.seatHoldMinutes,
      venue_name: input.venueName,
      venue_address: input.venueAddress,
      venue_lat: input.venueLat ?? null,
      venue_lng: input.venueLng ?? null,
      timezone: input.timezone,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
    })
    .select()
    .single();

  if (eventErr || !event) {
    const status = eventErr?.code === "23505" ? 409 : 400;
    return NextResponse.json(
      { error: eventErr?.message ?? "Failed to create event" },
      { status },
    );
  }

  const tierInserts = input.tiers.map((tier, index) => ({
    event_id: event.id,
    name: tier.name,
    description: tier.description,
    price_centavos: tier.priceCentavos,
    max_capacity: tier.maxCapacity,
    sort_order: index,
    is_active: true,
  }));

  const { data: tiers, error: tierErr } = await supabase
    .from("ticket_tiers")
    .insert(tierInserts)
    .select();

  if (tierErr || !tiers) {
    after(async () => {
      await supabase.from("events").delete().eq("id", event.id).eq("host_id", user.id);
    });
    return NextResponse.json(
      { error: tierErr?.message ?? "Failed to create ticket tiers" },
      { status: 400 },
    );
  }

  return NextResponse.json({ event, tiers }, { status: 201 });
}
