import { NextResponse } from "next/server";
import { z } from "zod";
import {
  GATE_SESSION_COOKIE_NAME,
  hashOpaqueToken,
  signGateSessionCookie,
  verifyGatePin,
} from "@/lib/server/crypto/gate-pass";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { unlockGatePassSchema } from "@/lib/validation/schemas";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = unlockGatePassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const { passToken, volunteerLabel, pin } = parsed.data;
  const passTokenHash = hashOpaqueToken(passToken);
  const admin = createAdminSupabaseClient();

  const { data: passRow, error: fetchErr } = await admin
    .from("gate_passes")
    .select("id, event_id, pin_hash, valid_from, valid_until, revoked_at, failed_attempts, locked_until")
    .eq("pass_token_hash", passTokenHash)
    .maybeSingle();

  if (fetchErr || !passRow) {
    return NextResponse.json({ error: "Invalid gate pass link or PIN." }, { status: 401 });
  }

  const nowMs = Date.now();
  if (
    passRow.revoked_at !== null ||
    nowMs < new Date(passRow.valid_from).getTime() ||
    nowMs > new Date(passRow.valid_until).getTime()
  ) {
    return NextResponse.json(
      { error: "This gate pass has expired or been revoked." },
      { status: 403 },
    );
  }

  if (passRow.locked_until && new Date(passRow.locked_until).getTime() > nowMs) {
    return NextResponse.json(
      { error: "Too many incorrect PIN attempts. Try again in 15 minutes." },
      { status: 429 },
    );
  }

  const pinValid = verifyGatePin(pin, passRow.pin_hash);
  if (!pinValid) {
    const nextAttempts = (passRow.failed_attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= MAX_FAILED_ATTEMPTS
        ? new Date(nowMs + LOCKOUT_MS).toISOString()
        : null;

    await admin
      .from("gate_passes")
      .update({
        failed_attempts: nextAttempts,
        ...(lockedUntil ? { locked_until: lockedUntil } : {}),
      })
      .eq("id", passRow.id);

    if (lockedUntil) {
      return NextResponse.json(
        { error: "Too many incorrect PIN attempts. Gate pass locked for 15 minutes." },
        { status: 429 },
      );
    }

    return NextResponse.json({ error: "Incorrect Gate PIN." }, { status: 401 });
  }

  await admin
    .from("gate_passes")
    .update({ failed_attempts: 0, locked_until: null })
    .eq("id", passRow.id);

  const expSec = Math.floor(new Date(passRow.valid_until).getTime() / 1000);
  const signedCookie = signGateSessionCookie({
    gatePassId: passRow.id,
    eventId: passRow.event_id,
    volunteerLabel,
    exp: expSec,
  });

  const response = NextResponse.json(
    {
      ok: true,
      eventId: passRow.event_id,
      volunteerLabel,
    },
    { status: 200 },
  );

  response.cookies.set(GATE_SESSION_COOKIE_NAME, signedCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(passRow.valid_until),
  });

  return response;
}
