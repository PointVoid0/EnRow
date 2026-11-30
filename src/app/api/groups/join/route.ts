import { NextResponse } from "next/server";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { joinByCodeSchema } from "@/lib/validation/schemas";

interface JoinGroupRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "GROUP_NOT_FOUND"
    | "GROUP_ARCHIVED"
    | "ALREADY_MEMBER"
    | "GROUP_FULL"
    | "JOINED"
    | "REQUESTED";
  group_id?: string;
  slug?: string;
  name?: string;
  role?: string;
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = joinByCodeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid join code." },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc("join_group_by_code", {
    p_join_code: parsed.data.joinCode,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to process join request." }, { status: 500 });
  }

  const result = (data ?? {}) as JoinGroupRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "GROUP_NOT_FOUND":
      return NextResponse.json({ error: "No group matches that join code." }, { status: 404 });
    case "GROUP_ARCHIVED":
      return NextResponse.json({ error: "This group has been archived and is no longer accepting members." }, { status: 409 });
    case "ALREADY_MEMBER":
      return NextResponse.json(
        {
          error: "You are already a member of this group.",
          groupId: result.group_id,
          slug: result.slug,
        },
        { status: 409 },
      );
    case "GROUP_FULL":
      return NextResponse.json({ error: "This group has reached its member capacity." }, { status: 409 });
    case "JOINED":
    case "REQUESTED":
      return NextResponse.json(
        {
          ok: true,
          outcome: result.outcome,
          groupId: result.group_id,
          slug: result.slug,
          name: result.name,
          role: result.role ?? "MEMBER",
        },
        { status: 200 },
      );
    default:
      return NextResponse.json({ error: "Unexpected join outcome." }, { status: 500 });
  }
}
