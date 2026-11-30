import { NextResponse } from "next/server";
import { z } from "zod";
import { hasEventManagementAccess } from "@/lib/server/auth/host-auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ eventId: string; passId: string }> },
) {
  const { eventId: rawEventId, passId: rawPassId } = await context.params;
  const eventParsed = uuidSchema.safeParse(rawEventId);
  const passParsed = uuidSchema.safeParse(rawPassId);
  if (!eventParsed.success || !passParsed.success) {
    return NextResponse.json({ error: "Invalid identifier" }, { status: 400 });
  }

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
    .eq("id", eventParsed.data)
    .maybeSingle();

  if (!eventRow) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (!(await hasEventManagementAccess(supabase, user.id, eventRow))) {
    return NextResponse.json(
      { error: "Only the event host or a group Owner/Admin can revoke gate passes" },
      { status: 403 },
    );
  }

  const { data: updated, error } = await supabase
    .from("gate_passes")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", passParsed.data)
    .eq("event_id", eventParsed.data)
    .select("id, revoked_at")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json({ error: "Gate pass not found" }, { status: 404 });
  }

  return NextResponse.json({ revoked: true, revokedAt: updated.revoked_at }, { status: 200 });
}
