import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env.server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function handlePurge(request: Request) {
  const { CRON_SECRET, PAYMENT_PROOF_RETENTION_DAYS } = getServerEnv();
  if (!CRON_SECRET) {
    return NextResponse.json(
      { error: "Retention cron secret is not configured" },
      { status: 503 },
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim() ?? "";

  if (!bearerToken || !constantTimeTokenMatch(bearerToken, CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const retentionDays = PAYMENT_PROOF_RETENTION_DAYS ?? 45;
  const cutoffIso = new Date(
    Date.now() - retentionDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const admin = createAdminSupabaseClient();
  const { data: oldEvents, error: eventsErr } = await admin
    .from("events")
    .select("id")
    .neq("status", "DRAFT")
    .lt("ends_at", cutoffIso);

  if (eventsErr) {
    return NextResponse.json({ error: eventsErr.message }, { status: 500 });
  }

  if (!oldEvents || oldEvents.length === 0) {
    return NextResponse.json({ purgedCount: 0, checkedCount: 0 });
  }

  const eventIds = oldEvents.map((e) => e.id);
  const batchSize = 200;
  const maxBatches = 20;
  let purgedCount = 0;
  let checkedCount = 0;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const { data: candidates, error: ticketsErr } = await admin
      .from("tickets")
      .select("id, payment_proof_path")
      .in("event_id", eventIds)
      .not("payment_proof_path", "is", null)
      .is("payment_proof_purged_at", null)
      .limit(batchSize);

    if (ticketsErr) {
      return NextResponse.json({ error: ticketsErr.message }, { status: 500 });
    }

    if (!candidates || candidates.length === 0) {
      break;
    }

    checkedCount += candidates.length;

    const pathsToDelete = candidates
      .map((c) => c.payment_proof_path)
      .filter((p): p is string => typeof p === "string" && p.length > 0);

    if (pathsToDelete.length > 0) {
      const { error: removeErr } = await admin.storage
        .from("payment-proofs")
        .remove(pathsToDelete);

      if (removeErr) {
        return NextResponse.json(
          { error: `Failed to remove payment proofs from storage: ${removeErr.message}` },
          { status: 500 },
        );
      }
    }

    const ticketIds = candidates.map((c) => c.id);
    const { error: updateErr } = await admin
      .from("tickets")
      .update({
        payment_proof_path: null,
        payment_proof_purged_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .in("id", ticketIds);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    purgedCount += ticketIds.length;
    if (candidates.length < batchSize) {
      break;
    }
  }

  return NextResponse.json({
    purgedCount,
    checkedCount,
  });
}

export async function GET(request: Request) {
  return handlePurge(request);
}

export async function POST(request: Request) {
  return handlePurge(request);
}
