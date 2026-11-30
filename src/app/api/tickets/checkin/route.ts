import { NextResponse } from "next/server";
import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";
import { verifySignedQrPayload } from "@/lib/server/crypto/ticket-qr";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { checkinRequestSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = checkinRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        state: "RED",
        code: "MALFORMED",
        error: "Invalid check-in request",
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const auth = await authorizeScannerForEvent(input.activeEventId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.reason }, { status: auth.status });
  }

  const admin = createAdminSupabaseClient();
  let targetTicketId: string | null = null;
  let method: "qr_scan" | "ticket_code_fallback" = "qr_scan";

  if (input.mode === "qr") {
    const verified = verifySignedQrPayload({
      qrPayload: input.qrPayload,
      activeEventId: input.activeEventId,
    });

    if (!verified.ok) {
      return NextResponse.json(
        {
          state: "RED",
          code: verified.reason,
        },
        { status: 200 },
      );
    }
    targetTicketId = verified.ticketId;
    method = "qr_scan";
  } else {
    method = "ticket_code_fallback";
    const { data: ticketRow } = await admin
      .from("tickets")
      .select("id")
      .eq("event_id", input.activeEventId)
      .eq("ticket_code", input.ticketCode)
      .maybeSingle();

    if (!ticketRow) {
      return NextResponse.json(
        {
          state: "RED",
          code: "INVALID_OR_WRONG_EVENT",
        },
        { status: 200 },
      );
    }
    targetTicketId = ticketRow.id;
  }

  const { data: rpcResult, error: rpcErr } = await admin.rpc(
    "checkin_ticket_atomic",
    {
      p_event_id: input.activeEventId,
      p_ticket_id: targetTicketId,
      p_actor_user_id: auth.actorUserId as unknown as string,
      p_actor_label: auth.actorLabel,
      p_method: method,
    },
  );

  if (rpcErr || !rpcResult) {
    return NextResponse.json(
      { error: rpcErr?.message ?? "Check-in failed" },
      { status: 500 },
    );
  }

  return NextResponse.json(rpcResult, { status: 200 });
}
