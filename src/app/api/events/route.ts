import { after, NextResponse } from "next/server";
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
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const { data: event, error: eventErr } = await supabase
    .from("events")
    .insert({
      host_id: user.id,
      slug: input.slug,
      title: input.title,
      description: input.description,
      status: "DRAFT",
      visibility: input.visibility,
      requires_approval: input.requiresApproval,
      max_capacity: input.maxCapacity,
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
    price_centavos: 0,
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
