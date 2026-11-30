import { NextResponse } from "next/server";
import { z } from "zod";
import { hasEventManagementAccess } from "@/lib/server/auth/host-auth";
import { generateGatePassCredentials } from "@/lib/server/crypto/gate-pass";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createGatePassSchema } from "@/lib/validation/schemas";

const eventIdSchema = z.string().uuid();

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

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: eventRow } = await supabase
    .from("events")
    .select("id, host_id, group_id")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (!(await hasEventManagementAccess(supabase, user.id, eventRow))) {
    return NextResponse.json(
      { error: "Only the event host or a group Owner/Admin can issue gate passes" },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createGatePassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const creds = generateGatePassCredentials();
  const { data: created, error: insertErr } = await supabase
    .from("gate_passes")
    .insert({
      event_id: eventId,
      created_by: user.id,
      label: parsed.data.label,
      pass_token_hash: creds.passTokenHash,
      pin_hash: creds.pinHash,
      valid_from: parsed.data.validFrom,
      valid_until: parsed.data.validUntil,
    })
    .select("id, label, valid_from, valid_until, created_at")
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: insertErr?.message ?? "Failed to create gate pass" },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      id: created.id,
      label: created.label,
      scanPath: `/scan/${creds.passToken}`,
      pin: creds.pin,
      validFrom: created.valid_from,
      validUntil: created.valid_until,
    },
    { status: 201 },
  );
}
