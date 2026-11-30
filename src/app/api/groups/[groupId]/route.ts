import { NextResponse } from "next/server";
import { z } from "zod";

import { generateGroupJoinCode } from "@/lib/server/groups/join-code";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateGroupSchema } from "@/lib/validation/schemas";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

interface CloseArchiveResult {
  outcome?: "GROUP_NOT_FOUND" | "FORBIDDEN" | "OK";
  mode?: "ARCHIVED" | "DELETED";
}

export async function GET(_request: Request, context: RouteContext) {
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

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: "You are not a member of this group." }, { status: 403 });
  }

  const admin = createAdminSupabaseClient();
  const { data: group, error: groupError } = await admin
    .from("groups")
    .select(
      "id, name, slug, description, avatar_url, max_members, join_mode, join_code, archived_at, created_at",
    )
    .eq("id", groupId)
    .maybeSingle();

  if (groupError) {
    return NextResponse.json({ error: "Failed to load group workspace." }, { status: 500 });
  }
  if (!group) {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }

  const canManage = membership.role === "OWNER" || membership.role === "ADMIN";

  const [membersRes, eventsRes] = await Promise.all([
    admin
      .from("group_members")
      .select("user_id, role, joined_at, profiles!group_members_user_id_fkey(username, full_name, avatar_url)")
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true }),
    admin
      .from("events")
      .select("id, slug, title, status, visibility, starts_at, ends_at, venue_name, banner_url, max_capacity")
      .eq("group_id", groupId)
      .order("starts_at", { ascending: false }),
  ]);

  let invites: unknown[] = [];
  let joinRequests: unknown[] = [];

  if (canManage) {
    const [invitesRes, requestsRes] = await Promise.all([
      admin
        .from("group_invites")
        .select(
          "id, target_user_id, target_email_normalized, invited_by, invited_role, is_member_referral, admin_approved_at, status, expires_at, created_at, target_profile:profiles!group_invites_target_user_id_fkey(username, full_name), inviter_profile:profiles!group_invites_invited_by_fkey(username, full_name)",
        )
        .eq("group_id", groupId)
        .eq("status", "PENDING")
        .order("created_at", { ascending: false }),
      admin
        .from("group_join_requests")
        .select("id, user_id, status, created_at, profiles!group_join_requests_user_id_fkey(username, full_name, avatar_url)")
        .eq("group_id", groupId)
        .eq("status", "PENDING")
        .order("created_at", { ascending: false }),
    ]);
    invites = invitesRes.data ?? [];
    joinRequests = requestsRes.data ?? [];
  }

  return NextResponse.json(
    {
      group: {
        id: group.id,
        name: group.name,
        slug: group.slug,
        description: group.description,
        avatarUrl: group.avatar_url,
        maxMembers: group.max_members,
        joinMode: group.join_mode,
        joinCode: canManage ? group.join_code : null,
        archivedAt: group.archived_at,
        myRole: membership.role,
      },
      members: membersRes.data ?? [],
      events: (eventsRes.data ?? []).filter((ev) => canManage || ev.status !== "DRAFT"),
      invites,
      joinRequests,
    },
    { status: 200 },
  );
}

export async function PATCH(request: Request, context: RouteContext) {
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

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || membership.role !== "OWNER") {
    return NextResponse.json(
      { error: "Only the group Owner can edit group settings." },
      { status: 403 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateGroupSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: existingGroup } = await admin
    .from("groups")
    .select("id, avatar_url, archived_at")
    .eq("id", groupId)
    .maybeSingle();

  if (!existingGroup) {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }
  if (existingGroup.archived_at) {
    return NextResponse.json({ error: "Archived groups cannot be modified." }, { status: 409 });
  }

  if (
    parsed.data.avatarUrl &&
    parsed.data.avatarUrl !== existingGroup.avatar_url &&
    !isOwnedPublicMediaUrl(parsed.data.avatarUrl, "group-avatars", user.id)
  ) {
    return NextResponse.json(
      { error: "Group avatar URL must point to an image uploaded by your account." },
      { status: 400 },
    );
  }

  const updates: {
    name?: string;
    description?: string;
    avatar_url?: string | null;
    max_members?: number | null;
    join_mode?: "INSTANT" | "APPROVAL_REQUIRED";
    join_code?: string;
  } = {};

  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.avatarUrl !== undefined) updates.avatar_url = parsed.data.avatarUrl;
  if (parsed.data.maxMembers !== undefined) updates.max_members = parsed.data.maxMembers;
  if (parsed.data.joinMode !== undefined) updates.join_mode = parsed.data.joinMode;
  if (parsed.data.rotateJoinCode) updates.join_code = generateGroupJoinCode();

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No changes provided." }, { status: 400 });
  }

  const { data: updated, error } = await admin
    .from("groups")
    .update(updates)
    .eq("id", groupId)
    .select(
      "id, name, slug, description, avatar_url, max_members, join_mode, join_code, archived_at",
    )
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "Group value conflicts with an existing record." }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to update group settings." }, { status: 500 });
  }

  return NextResponse.json(
    {
      ok: true,
      group: {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        avatarUrl: updated.avatar_url,
        maxMembers: updated.max_members,
        joinMode: updated.join_mode,
        joinCode: updated.join_code,
        archivedAt: updated.archived_at,
      },
    },
    { status: 200 },
  );
}

export async function DELETE(_request: Request, context: RouteContext) {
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

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || membership.role !== "OWNER") {
    return NextResponse.json(
      { error: "Only the group Owner can close or archive this group." },
      { status: 403 },
    );
  }

  const { data, error } = await supabase.rpc("close_or_archive_group", {
    p_group_id: groupId,
  });

  if (error) {
    return NextResponse.json({ error: "Failed to close or archive group." }, { status: 500 });
  }

  const result = (data ?? {}) as CloseArchiveResult;
  if (result.outcome === "GROUP_NOT_FOUND") {
    return NextResponse.json({ error: "Group not found." }, { status: 404 });
  }
  if (result.outcome === "FORBIDDEN") {
    return NextResponse.json({ error: "Only the group Owner can perform this action." }, { status: 403 });
  }

  return NextResponse.json(
    { ok: true, mode: result.mode ?? "ARCHIVED" },
    { status: 200 },
  );
}
