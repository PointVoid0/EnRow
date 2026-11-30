import { redirect } from "next/navigation";

import {
  GroupsHubClient,
  type HubGroupItem,
  type HubInviteItem,
} from "@/components/groups/GroupsHubClient";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface JoinedGroupDbRow {
  role: "OWNER" | "ADMIN" | "STAFF" | "MEMBER";
  groups: {
    id: string;
    name: string;
    slug: string;
    description: string;
    avatar_url: string | null;
    max_members: number | null;
    join_mode: "INSTANT" | "APPROVAL_REQUIRED";
    join_code: string;
    archived_at: string | null;
  } | null;
}

interface PendingInviteDbRow {
  id: string;
  invited_role: string;
  is_member_referral: boolean;
  expires_at: string;
  groups: {
    id: string;
    name: string;
    slug: string;
    avatar_url: string | null;
    archived_at: string | null;
  } | null;
  inviter_profile: {
    username: string;
    full_name: string;
  } | null;
}

export default async function DashboardGroupsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/groups");
  }

  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();
  const safeNormalizedEmail =
    user.email && user.email_confirmed_at
      ? user.email.trim().toLowerCase().replace(/["\\,()]/g, "")
      : null;
  const orFilter = safeNormalizedEmail
    ? `target_user_id.eq.${user.id},target_email_normalized.eq."${safeNormalizedEmail}"`
    : `target_user_id.eq.${user.id}`;

  const [groupsRes, invitesRes] = await Promise.all([
    supabase
      .from("group_members")
      .select(
        "role, groups(id, name, slug, description, avatar_url, max_members, join_mode, join_code, archived_at)",
      )
      .eq("user_id", user.id)
      .order("joined_at", { ascending: false }),
    admin
      .from("group_invites")
      .select(
        "id, invited_role, is_member_referral, expires_at, groups!group_invites_group_id_fkey(id, name, slug, avatar_url, archived_at), inviter_profile:profiles!group_invites_invited_by_fkey(username, full_name)",
      )
      .or(orFilter)
      .eq("status", "PENDING")
      .not("admin_approved_at", "is", null)
      .gt("expires_at", nowIso),
  ]);

  const initialGroups: HubGroupItem[] = ((groupsRes.data ?? []) as unknown as JoinedGroupDbRow[])
    .filter((row) => row.groups !== null)
    .map((row) => {
      const g = row.groups!;
      const canSeeCode = row.role === "OWNER" || row.role === "ADMIN";
      return {
        id: g.id,
        name: g.name,
        slug: g.slug,
        description: g.description,
        avatarUrl: g.avatar_url,
        maxMembers: g.max_members,
        joinMode: g.join_mode,
        joinCode: canSeeCode ? g.join_code : null,
        archivedAt: g.archived_at,
        myRole: row.role,
      };
    });

  const initialInvites: HubInviteItem[] = ((invitesRes.data ?? []) as unknown as PendingInviteDbRow[])
    .filter((row) => row.groups && !row.groups.archived_at)
    .map((row) => ({
      id: row.id,
      invitedRole: row.invited_role,
      isMemberReferral: row.is_member_referral,
      expiresAt: row.expires_at,
      group: {
        id: row.groups!.id,
        name: row.groups!.name,
        slug: row.groups!.slug,
        avatarUrl: row.groups!.avatar_url,
      },
      invitedBy: row.inviter_profile
        ? {
            username: row.inviter_profile.username,
            fullName: row.inviter_profile.full_name,
          }
        : null,
    }));

  return <GroupsHubClient initialGroups={initialGroups} initialInvites={initialInvites} />;
}
