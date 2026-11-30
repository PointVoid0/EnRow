import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ inviteId: string }>;
}

interface DeclineInviteRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "INVITE_NOT_FOUND"
    | "FORBIDDEN"
    | "INVITE_NOT_APPROVED"
    | "ALREADY_RESOLVED"
    | "DECLINED";
}

export async function POST(_request: Request, context: RouteContext) {
  const { inviteId } = await context.params;
  if (!uuidSchema.safeParse(inviteId).success) {
    return NextResponse.json({ error: "Invalid invite ID." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase.rpc("decline_group_invite", {
    p_invite_id: inviteId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to decline invite." }, { status: 500 });
  }

  const result = (data ?? {}) as DeclineInviteRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
    case "INVITE_NOT_APPROVED":
      return NextResponse.json({ error: "This invitation is not available for your account." }, { status: 403 });
    case "INVITE_NOT_FOUND":
      return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
    case "ALREADY_RESOLVED":
      return NextResponse.json({ error: "Invitation has already been resolved." }, { status: 409 });
    case "DECLINED":
      return NextResponse.json({ ok: true, outcome: "DECLINED" }, { status: 200 });
    default:
      return NextResponse.json({ error: "Unexpected decline outcome." }, { status: 500 });
  }
}
