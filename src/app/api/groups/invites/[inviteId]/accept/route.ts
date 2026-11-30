import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ inviteId: string }>;
}

interface AcceptInviteRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "INVITE_NOT_FOUND"
    | "FORBIDDEN"
    | "INVITE_NOT_APPROVED"
    | "ALREADY_RESOLVED"
    | "INVITE_EXPIRED"
    | "GROUP_NOT_FOUND"
    | "GROUP_ARCHIVED"
    | "ALREADY_MEMBER"
    | "GROUP_FULL"
    | "ACCEPTED";
  group_id?: string;
  slug?: string;
  name?: string;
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

  const { data, error } = await supabase.rpc("accept_group_invite", {
    p_invite_id: inviteId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to accept invite." }, { status: 500 });
  }

  const result = (data ?? {}) as AcceptInviteRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
    case "INVITE_NOT_APPROVED":
      return NextResponse.json({ error: "This invitation is not available for your account." }, { status: 403 });
    case "INVITE_NOT_FOUND":
    case "GROUP_NOT_FOUND":
      return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
    case "ALREADY_RESOLVED":
    case "INVITE_EXPIRED":
    case "GROUP_ARCHIVED":
    case "GROUP_FULL":
    case "ALREADY_MEMBER":
      return NextResponse.json(
        { error: `Cannot accept invitation (${result.outcome.toLowerCase().replaceAll("_", " ")}).` },
        { status: 409 },
      );
    case "ACCEPTED":
      return NextResponse.json(
        {
          ok: true,
          outcome: "ACCEPTED",
          groupId: result.group_id,
          slug: result.slug,
          name: result.name,
        },
        { status: 200 },
      );
    default:
      return NextResponse.json({ error: "Unexpected invite outcome." }, { status: 500 });
  }
}
