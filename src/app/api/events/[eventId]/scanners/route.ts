import { NextResponse } from "next/server";
import { z } from "zod";

import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { addEventScannerSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ eventId: string }>;
}

interface ScannerListRow {
  id: string;
  event_id: string;
  user_id: string;
  created_at: string;
  profiles: {
    username: string;
    full_name: string;
    avatar_url: string | null;
  } | null;
}

export async function GET(_request: Request, context: RouteContext) {
  const { eventId } = await context.params;
  if (!uuidSchema.safeParse(eventId).success) {
    return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
  }

  const auth = await requireEventHost(eventId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("event_scanners")
    .select(
      "id, event_id, user_id, created_at, profiles!event_scanners_user_id_fkey(username, full_name, avatar_url)",
    )
    .eq("event_id", eventId)
    .is("revoked_at", null)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Failed to load scanners." }, { status: 500 });
  }

  const scanners = ((data ?? []) as unknown as ScannerListRow[]).map((row) => ({
    id: row.id,
    scannerUserId: row.user_id,
    createdAt: row.created_at,
    username: row.profiles?.username ?? "user",
    fullName: row.profiles?.full_name ?? "Scanner",
    avatarUrl: row.profiles?.avatar_url ?? null,
  }));

  return NextResponse.json({ scanners }, { status: 200 });
}

export async function POST(request: Request, context: RouteContext) {
  const { eventId } = await context.params;
  if (!uuidSchema.safeParse(eventId).success) {
    return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
  }

  const auth = await requireEventHost(eventId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = addEventScannerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid scanner username." },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const escapedUsername = parsed.data.username.replace(/[\\%_]/g, "\\$&");
  const { data: profile } = await admin
    .from("profiles")
    .select("id, username, full_name, avatar_url")
    .ilike("username", escapedUsername)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json(
      { error: `No verified account found for @${parsed.data.username}.` },
      { status: 404 },
    );
  }

  const { data: existingGrant } = await admin
    .from("event_scanners")
    .select("id, revoked_at")
    .eq("event_id", eventId)
    .eq("user_id", profile.id)
    .maybeSingle();

  if (existingGrant && existingGrant.revoked_at === null) {
    return NextResponse.json(
      { error: `@${profile.username} is already assigned as a scanner for this event.` },
      { status: 409 },
    );
  }

  if (existingGrant) {
    const { data: restored, error: restoreError } = await admin
      .from("event_scanners")
      .update({
        revoked_at: null,
        granted_by: auth.userId,
      })
      .eq("id", existingGrant.id)
      .select("id, event_id, user_id, created_at")
      .single();

    if (restoreError) {
      return NextResponse.json({ error: "Failed to restore scanner assignment." }, { status: 500 });
    }

    return NextResponse.json(
      {
        ok: true,
        scanner: {
          id: restored.id,
          scannerUserId: restored.user_id,
          createdAt: restored.created_at,
          username: profile.username,
          fullName: profile.full_name,
          avatarUrl: profile.avatar_url ?? null,
        },
      },
      { status: 201 },
    );
  }

  const { data: inserted, error } = await admin
    .from("event_scanners")
    .insert({
      event_id: eventId,
      user_id: profile.id,
      granted_by: auth.userId,
    })
    .select("id, event_id, user_id, created_at")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: `@${profile.username} is already assigned as a scanner for this event.` },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Failed to assign scanner." }, { status: 500 });
  }

  return NextResponse.json(
    {
      ok: true,
      scanner: {
        id: inserted.id,
        scannerUserId: inserted.user_id,
        createdAt: inserted.created_at,
        username: profile.username,
        fullName: profile.full_name,
        avatarUrl: profile.avatar_url ?? null,
      },
    },
    { status: 201 },
  );
}
