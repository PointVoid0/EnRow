import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string; inviteId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const { groupId, inviteId } = await context.params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(inviteId).success) {
    return NextResponse.json({ error: "Invalid group or invite ID." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || (membership.role !== "OWNER" && membership.role !== "ADMIN")) {
    return NextResponse.json(
      { error: "Only a group Owner or Admin can reject invites or referrals." },
      { status: 403 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("group_invites")
    .select("id, group_id, status")
    .eq("id", inviteId)
    .maybeSingle();

  if (!invite || invite.group_id !== groupId) {
    return NextResponse.json({ error: "Invite or referral not found." }, { status: 404 });
  }
  if (invite.status !== "PENDING") {
    return NextResponse.json({ error: "This invite has already been resolved." }, { status: 409 });
  }

  const { error: updateError } = await admin
    .from("group_invites")
    .update({ status: "REJECTED" })
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .select("id, status")
    .single();

  if (updateError) {
    return NextResponse.json({ error: "Failed to reject invite." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, outcome: "REJECTED" }, { status: 200 });
}
