import { after, NextResponse } from "next/server";
import { z } from "zod";

import { dispatchGroupInviteEmail } from "@/lib/server/email/dispatch";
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
      { error: "Only a group Owner or Admin can approve member referrals." },
      { status: 403 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: invite } = await admin
    .from("group_invites")
    .select(
      "id, group_id, target_user_id, target_email_normalized, invited_role, admin_approved_at, status, groups!group_invites_group_id_fkey(name)",
    )
    .eq("id", inviteId)
    .maybeSingle();

  if (!invite || invite.group_id !== groupId) {
    return NextResponse.json({ error: "Invite or referral not found." }, { status: 404 });
  }
  if (invite.status !== "PENDING") {
    return NextResponse.json({ error: "This referral has already been resolved." }, { status: 409 });
  }
  if (invite.admin_approved_at) {
    return NextResponse.json({ ok: true, alreadyApproved: true }, { status: 200 });
  }

  const { error: updateError } = await admin
    .from("group_invites")
    .update({
      admin_approved_at: new Date().toISOString(),
      admin_approved_by: user.id,
    })
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .select("id, status")
    .single();

  if (updateError) {
    return NextResponse.json({ error: "Failed to approve referral." }, { status: 500 });
  }

  if (invite.target_email_normalized) {
    const groupRelation = invite.groups as { name?: string } | null;
    const groupName = groupRelation?.name ?? "EnRow Group";
    after(async () => {
      await dispatchGroupInviteEmail({
        toEmail: invite.target_email_normalized!,
        groupName,
        invitedRole: invite.invited_role,
      });
    });
  }

  return NextResponse.json({ ok: true, outcome: "APPROVED" }, { status: 200 });
}
