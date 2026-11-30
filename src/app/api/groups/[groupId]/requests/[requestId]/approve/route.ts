import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string; requestId: string }>;
}

interface ApproveRequestRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "REQUEST_NOT_FOUND"
    | "GROUP_NOT_FOUND"
    | "FORBIDDEN"
    | "GROUP_ARCHIVED"
    | "ALREADY_RESOLVED"
    | "GROUP_FULL"
    | "APPROVED";
  group_id?: string;
  user_id?: string;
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

  const { data, error } = await supabase.rpc("approve_group_join_request", {
    p_request_id: requestId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to approve join request." }, { status: 500 });
  }

  const result = (data ?? {}) as ApproveRequestRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
      return NextResponse.json({ error: "Only an Owner or Admin can approve join requests." }, { status: 403 });
    case "REQUEST_NOT_FOUND":
    case "GROUP_NOT_FOUND":
      return NextResponse.json({ error: "Join request not found." }, { status: 404 });
    case "GROUP_ARCHIVED":
    case "ALREADY_RESOLVED":
    case "GROUP_FULL":
      return NextResponse.json(
        { error: `Cannot approve join request (${result.outcome.toLowerCase().replaceAll("_", " ")}).` },
        { status: 409 },
      );
    case "APPROVED":
      return NextResponse.json(
        { ok: true, outcome: "APPROVED", groupId: result.group_id ?? groupId },
        { status: 200 },
      );
    default:
      return NextResponse.json({ error: "Unexpected approval outcome." }, { status: 500 });
  }
}
