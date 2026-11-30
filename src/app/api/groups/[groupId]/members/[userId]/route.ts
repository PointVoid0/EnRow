import { NextResponse } from "next/server";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateGroupMemberRoleSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string; userId: string }>;
}

interface RoleRpcResult {
  outcome?:
    | "UNAUTHENTICATED"
    | "USE_TRANSFER_OWNERSHIP"
    | "FORBIDDEN"
    | "MEMBER_NOT_FOUND"
    | "SOLE_OWNER_CANNOT_LEAVE"
    | "UPDATED"
    | "REMOVED";
  role?: string;
}

export async function PATCH(request: Request, context: RouteContext) {
  const { groupId, userId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(userId).success) {
    return NextResponse.json({ error: "Invalid group or user ID." }, { status: 400 });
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

  const parsed = updateGroupMemberRoleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid member role." },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc("update_group_member_role", {
    p_group_id: groupId,
    p_target_user_id: userId,
    p_new_role: parsed.data.role,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to update member role." }, { status: 500 });
  }

  const result = (data ?? {}) as RoleRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
      return NextResponse.json({ error: "You do not have permission to change that member's role." }, { status: 403 });
    case "MEMBER_NOT_FOUND":
      return NextResponse.json({ error: "Group member not found." }, { status: 404 });
    case "SOLE_OWNER_CANNOT_LEAVE":
      return NextResponse.json(
        { error: "Transfer group ownership to another member before stepping down as Owner." },
        { status: 409 },
      );
    case "USE_TRANSFER_OWNERSHIP":
      return NextResponse.json(
        { error: "Use the transfer ownership flow to appoint a new Owner." },
        { status: 409 },
      );
    case "UPDATED":
      return NextResponse.json({ ok: true, role: result.role ?? parsed.data.role }, { status: 200 });
    default:
      return NextResponse.json({ error: "Unexpected role update result." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { groupId, userId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(userId).success) {
    return NextResponse.json({ error: "Invalid group or user ID." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase.rpc("leave_or_remove_group_member", {
    p_group_id: groupId,
    p_target_user_id: userId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to update group membership." }, { status: 500 });
  }

  const result = (data ?? {}) as RoleRpcResult;
  switch (result.outcome) {
    case "UNAUTHENTICATED":
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    case "FORBIDDEN":
      return NextResponse.json({ error: "You do not have permission to remove this member." }, { status: 403 });
    case "MEMBER_NOT_FOUND":
      return NextResponse.json({ error: "Group member not found." }, { status: 404 });
    case "SOLE_OWNER_CANNOT_LEAVE":
      return NextResponse.json(
        { error: "Transfer ownership to another member before leaving the group." },
        { status: 409 },
      );
    case "REMOVED":
      return NextResponse.json({ ok: true, outcome: "REMOVED" }, { status: 200 });
    default:
      return NextResponse.json({ error: "Unexpected membership removal result." }, { status: 500 });
  }
}
