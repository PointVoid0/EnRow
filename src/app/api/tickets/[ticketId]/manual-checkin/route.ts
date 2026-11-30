import { NextResponse } from "next/server";
import { z } from "zod";
import { requireEventHostForTicket } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { adminTicketActionSchema } from "@/lib/validation/schemas";

const ticketIdSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ ticketId: string }> },
) {
  const { ticketId: rawTicketId } = await context.params;
  const parsedId = ticketIdSchema.safeParse(rawTicketId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid ticket ID" }, { status: 400 });
  }
  const ticketId = parsedId.data;

  const auth = await requireEventHostForTicket(ticketId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = adminTicketActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Audit reason is required", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: rpcResult, error } = await admin.rpc("admin_manual_checkin", {
    p_ticket_id: ticketId,
    p_actor_user_id: auth.userId,
    p_actor_label: auth.actorLabel,
    p_reason: parsed.data.reason,
  });

  if (error || !rpcResult) {
    return NextResponse.json(
      { error: error?.message ?? "Manual check-in failed" },
      { status: 500 },
    );
  }

  const result = rpcResult as { ok: boolean; error?: string };
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "Cannot check in ticket" }, { status: 409 });
  }

  return NextResponse.json(result, { status: 200 });
}
