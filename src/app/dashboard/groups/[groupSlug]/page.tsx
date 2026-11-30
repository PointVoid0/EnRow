import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import {
  GroupWorkspaceClient,
  type GroupRoleType,
  type WorkspaceEvent,
  type WorkspaceInvite,
  type WorkspaceJoinRequest,
  type WorkspaceMember,
} from "@/components/groups/GroupWorkspaceClient";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { groupSlugSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface MemberDbRow {
  user_id: string;
  role: GroupRoleType;
  joined_at: string;
  profiles: {
    username: string;
    full_name: string;
    avatar_url: string | null;
  } | null;
}

interface InviteDbRow {
  id: string;
  target_email_normalized: string | null;
  invited_role: string;
  is_member_referral: boolean;
  admin_approved_at: string | null;
  expires_at: string;
  target_profile: { username: string; full_name: string } | null;
  inviter_profile: { username: string; full_name: string } | null;
}

interface JoinReqDbRow {
  id: string;
  user_id: string;
  created_at: string;
  profiles: { username: string; full_name: string; avatar_url: string | null } | null;
}

export default async function GroupWorkspacePage({
  params,
}: {
  params: Promise<{ groupSlug: string }>;
}) {
  const { groupSlug: rawKey } = await params;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/dashboard/groups/${rawKey}`)}`);
  }

  const admin = createAdminSupabaseClient();

  if (uuidSchema.safeParse(rawKey).success) {
    const { data: legacyGroup } = await admin
      .from("groups")
      .select("id, slug")
      .eq("id", rawKey)
      .maybeSingle();

    if (!legacyGroup) {
      notFound();
    }

    const { data: legacyMembership } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", legacyGroup.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!legacyMembership) {
      redirect("/dashboard/groups");
    }

    redirect(`/dashboard/groups/${legacyGroup.slug}`);
  }

  const slugParsed = groupSlugSchema.safeParse(rawKey.toLowerCase());
  if (!slugParsed.success) {
    notFound();
  }

  const { data: group } = await admin
    .from("groups")
    .select(
      "id, name, slug, description, avatar_url, max_members, join_mode, join_code, archived_at",
    )
    .eq("slug", slugParsed.data)
    .maybeSingle();

  if (!group) {
    notFound();
  }

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", group.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership) {
    redirect("/dashboard/groups");
  }

  const myRole = membership.role as GroupRoleType;
  const canManage = myRole === "OWNER" || myRole === "ADMIN";

  const [membersRes, eventsRes] = await Promise.all([
    admin
      .from("group_members")
      .select(
        "user_id, role, joined_at, profiles!group_members_user_id_fkey(username, full_name, avatar_url)",
      )
      .eq("group_id", group.id)
      .order("joined_at", { ascending: true }),
    admin
      .from("events")
      .select("id, slug, title, status, visibility, starts_at, venue_name")
      .eq("group_id", group.id)
      .order("starts_at", { ascending: false }),
  ]);

  let invites: WorkspaceInvite[] = [];
  let joinRequests: WorkspaceJoinRequest[] = [];

  if (canManage) {
    const [invitesRes, reqsRes] = await Promise.all([
      admin
        .from("group_invites")
        .select(
          "id, target_email_normalized, invited_role, is_member_referral, admin_approved_at, expires_at, target_profile:profiles!group_invites_target_user_id_fkey(username, full_name), inviter_profile:profiles!group_invites_invited_by_fkey(username, full_name)",
        )
        .eq("group_id", group.id)
        .eq("status", "PENDING")
        .order("created_at", { ascending: false }),
      admin
        .from("group_join_requests")
        .select(
          "id, user_id, created_at, profiles!group_join_requests_user_id_fkey(username, full_name, avatar_url)",
        )
        .eq("group_id", group.id)
        .eq("status", "PENDING")
        .order("created_at", { ascending: false }),
    ]);

    invites = ((invitesRes.data ?? []) as unknown as InviteDbRow[]).map((row) => ({
      id: row.id,
      targetEmail: row.target_email_normalized,
      targetUsername: row.target_profile?.username ?? null,
      targetFullName: row.target_profile?.full_name ?? null,
      invitedRole: row.invited_role,
      isMemberReferral: row.is_member_referral,
      adminApprovedAt: row.admin_approved_at,
      inviterUsername: row.inviter_profile?.username ?? null,
      expiresAt: row.expires_at,
    }));

    joinRequests = ((reqsRes.data ?? []) as unknown as JoinReqDbRow[]).map((row) => ({
      id: row.id,
      userId: row.user_id,
      username: row.profiles?.username ?? "user",
      fullName: row.profiles?.full_name ?? "Member",
      avatarUrl: row.profiles?.avatar_url ?? null,
      createdAt: row.created_at,
    }));
  }

  const members: WorkspaceMember[] = ((membersRes.data ?? []) as unknown as MemberDbRow[]).map(
    (row) => ({
      userId: row.user_id,
      role: row.role,
      joinedAt: row.joined_at,
      username: row.profiles?.username ?? "user",
      fullName: row.profiles?.full_name ?? "Member",
      avatarUrl: row.profiles?.avatar_url ?? null,
    }),
  );

  const events: WorkspaceEvent[] = (eventsRes.data ?? [])
    .filter((ev) => canManage || ev.status !== "DRAFT")
    .map((ev) => ({
      id: ev.id,
      slug: ev.slug,
      title: ev.title,
      status: ev.status,
      visibility: ev.visibility,
      startsAt: ev.starts_at,
      venueName: ev.venue_name,
    }));

  return (
    <GroupWorkspaceClient
      currentUserId={user.id}
      initialGroup={{
        id: group.id,
        name: group.name,
        slug: group.slug,
        description: group.description,
        avatarUrl: group.avatar_url,
        maxMembers: group.max_members,
        joinMode: group.join_mode,
        joinCode: canManage ? group.join_code : null,
        archivedAt: group.archived_at,
        myRole,
      }}
      initialMembers={members}
      initialEvents={events}
      initialInvites={invites}
      initialJoinRequests={joinRequests}
    />
  );
}
