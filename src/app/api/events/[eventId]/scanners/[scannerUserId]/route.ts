import { NextResponse } from "next/server";
import { z } from "zod";

import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ eventId: string; scannerUserId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { eventId, scannerUserId } = await context.params;
  if (!uuidSchema.safeParse(eventId).success || !uuidSchema.safeParse(scannerUserId).success) {
    return NextResponse.json({ error: "Invalid event or scanner user ID." }, { status: 400 });
  }

  const auth = await requireEventHost(eventId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminSupabaseClient();
  const { error } = await admin
    .from("event_scanners")
    .update({ revoked_at: new Date().toISOString() })
    .eq("event_id", eventId)
    .eq("user_id", scannerUserId)
    .is("revoked_at", null);

  if (error) {
    return NextResponse.json({ error: "Failed to revoke scanner assignment." }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
