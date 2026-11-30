import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { transferOwnershipSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

interface TransferRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "FORBIDDEN"
    | "ALREADY_OWNER"
    | "MEMBER_NOT_FOUND"
    | "TRANSFERRED";
  new_owner_id?: string;
}

export async function POST(request: Request, context: RouteContext) {
  const { groupId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success) {
    return NextResponse.json({ error: "Invalid group ID." }, { status: 400 });
  }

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

  const parsed = transferOwnershipSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid member ID." },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc("transfer_group_ownership", {
    p_group_id: groupId,
    p_new_owner_id: parsed.data.newOwnerId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to transfer ownership." }, { status: 500 });
  }

  const result = (data ?? {}) as TransferRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
      return NextResponse.json({ error: "Only the current group Owner can transfer ownership." }, { status: 403 });
    case "MEMBER_NOT_FOUND":
      return NextResponse.json({ error: "The selected user is not a member of this group." }, { status: 404 });
    case "ALREADY_OWNER":
      return NextResponse.json({ error: "You are already the Owner of this group." }, { status: 409 });
    case "TRANSFERRED":
      return NextResponse.json(
        { ok: true, newOwnerId: result.new_owner_id ?? parsed.data.newOwnerId },
        { status: 200 },
      );
    default:
      return NextResponse.json({ error: "Unexpected ownership transfer result." }, { status: 500 });
  }
}
