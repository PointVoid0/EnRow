import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string; requestId: string }>;
}

interface RejectRequestRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "REQUEST_NOT_FOUND"
    | "FORBIDDEN"
    | "ALREADY_RESOLVED"
    | "REJECTED";
}

export async function POST(_request: Request, context: RouteContext) {
  const { groupId, requestId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(requestId).success) {
    return NextResponse.json({ error: "Invalid group or request ID." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase.rpc("reject_group_join_request", {
    p_request_id: requestId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to reject join request." }, { status: 500 });
  }

  const result = (data ?? {}) as RejectRequestRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
      return NextResponse.json({ error: "Only an Owner or Admin can reject join requests." }, { status: 403 });
    case "REQUEST_NOT_FOUND":
      return NextResponse.json({ error: "Join request not found." }, { status: 404 });
    case "ALREADY_RESOLVED":
      return NextResponse.json({ error: "Join request has already been resolved." }, { status: 409 });
    case "REJECTED":
      return NextResponse.json({ ok: true, outcome: "REJECTED" }, { status: 200 });
    default:
      return NextResponse.json({ error: "Unexpected rejection outcome." }, { status: 500 });
  }
}
