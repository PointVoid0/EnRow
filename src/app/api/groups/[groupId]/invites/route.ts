import { after, NextResponse } from "next/server";
import { z } from "zod";

import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/server/auth/rate-limit";
import { dispatchGroupInviteEmail } from "@/lib/server/email/dispatch";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createGroupInviteSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

function inviteExpiryIso(days = 14): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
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

  const parsed = createGroupInviteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid invite request." },
      { status: 400 },
    );
  }

  const ip = getClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `group:invite:${groupId}:${user.id}:${ip}`,
    limit: 20,
    windowMs: 60 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many invites sent recently. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || membership.role === "STAFF") {
    return NextResponse.json(
      { error: "You do not have permission to invite or refer people to this group." },
      { status: 403 },
    );
  }

  const actorRole = membership.role;
  const requestedRole = parsed.data.invitedRole;
  const isMemberReferral = actorRole === "MEMBER";

  if (actorRole === "ADMIN" && requestedRole === "ADMIN") {
    return NextResponse.json(
      { error: "Only the group Owner can invite or promote Admins." },
      { status: 403 },
    );
  }
  if (actorRole === "MEMBER" && requestedRole !== "MEMBER") {
    return NextResponse.json(
      { error: "Members can only refer peers for the Member role." },
      { status: 403 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: group } = await admin
    .from("groups")
    .select("id, name, archived_at")
    .eq("id", groupId)
    .maybeSingle();

  if (!group) {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }
  if (group.archived_at) {
    return NextResponse.json(
      { error: "Archived groups cannot send new invitations." },
      { status: 409 },
    );
  }

  const nowIso = new Date().toISOString();
  const expiresAt = inviteExpiryIso();

  if (parsed.data.mode === "username") {
    const escapedUsername = parsed.data.username.replace(/[\\%_]/g, "\\$&");
    const { data: targetProfile } = await admin
      .from("profiles")
      .select("id, username")
      .ilike("username", escapedUsername)
      .maybeSingle();

    if (!targetProfile) {
      return NextResponse.json(
        { error: `No account found for @${parsed.data.username}.` },
        { status: 404 },
      );
    }

    const { data: existingMember } = await admin
      .from("group_members")
      .select("id")
      .eq("group_id", groupId)
      .eq("user_id", targetProfile.id)
      .maybeSingle();

    if (existingMember) {
      return NextResponse.json(
        { error: `@${targetProfile.username} is already a member of this group.` },
        { status: 409 },
      );
    }

    const { data: existingInvite } = await admin
      .from("group_invites")
      .select("id")
      .eq("group_id", groupId)
      .eq("target_user_id", targetProfile.id)
      .eq("status", "PENDING")
      .gt("expires_at", nowIso)
      .maybeSingle();

    if (existingInvite) {
      return NextResponse.json(
        { error: `A pending invite or referral already exists for @${targetProfile.username}.` },
        { status: 409 },
      );
    }

    const { data: inserted, error: insertError } = await admin
      .from("group_invites")
      .insert({
        group_id: groupId,
        target_user_id: targetProfile.id,
        invited_by: user.id,
        invited_role: isMemberReferral ? "MEMBER" : requestedRole,
        is_member_referral: isMemberReferral,
        admin_approved_at: isMemberReferral ? null : nowIso,
        admin_approved_by: isMemberReferral ? null : user.id,
        status: "PENDING",
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (insertError) {
      return NextResponse.json({ error: "Failed to record group invite." }, { status: 500 });
    }

    return NextResponse.json(
      {
        ok: true,
        inviteId: inserted.id,
        pendingAdminApproval: isMemberReferral,
      },
      { status: 201 },
    );
  }

  // Email invites / referrals always return a neutral response to prevent account enumeration.
  const targetEmail = parsed.data.email;
  const { data: existingEmailInvite } = await admin
    .from("group_invites")
    .select("id")
    .eq("group_id", groupId)
    .eq("target_email_normalized", targetEmail)
    .eq("status", "PENDING")
    .gt("expires_at", nowIso)
    .maybeSingle();

  if (!existingEmailInvite) {
    const invitedRole = isMemberReferral ? "MEMBER" : requestedRole;
    const { error: insertError } = await admin
      .from("group_invites")
      .insert({
        group_id: groupId,
        target_email_normalized: targetEmail,
        invited_by: user.id,
        invited_role: invitedRole,
        is_member_referral: isMemberReferral,
        admin_approved_at: isMemberReferral ? null : nowIso,
        admin_approved_by: isMemberReferral ? null : user.id,
        status: "PENDING",
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (!insertError && !isMemberReferral) {
      after(async () => {
        await dispatchGroupInviteEmail({
          toEmail: targetEmail,
          groupName: group.name,
          invitedRole,
        });
      });
    }
  }

  return NextResponse.json(
    {
      ok: true,
      pendingAdminApproval: isMemberReferral,
      message: isMemberReferral
        ? "Referral submitted for Owner or Admin approval."
        : "Invitation processed. Eligible recipients can accept it from their dashboard or email.",
    },
    { status: 200 },
  );
}
