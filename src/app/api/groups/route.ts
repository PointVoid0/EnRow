import { NextResponse } from "next/server";

import { generateGroupJoinCode } from "@/lib/server/groups/join-code";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createGroupSchema } from "@/lib/validation/schemas";

interface CreateGroupRpcResult {
  ok?: boolean;
  group_id?: string;
  slug?: string;
  join_code?: string;
}

interface JoinedGroupRow {
  role: "OWNER" | "ADMIN" | "STAFF" | "MEMBER";
  joined_at: string;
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
    created_at: string;
  } | null;
}

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("group_members")
    .select(
      "role, joined_at, groups(id, name, slug, description, avatar_url, max_members, join_mode, join_code, archived_at, created_at)",
    )
    .eq("user_id", user.id)
    .order("joined_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Failed to load groups." }, { status: 500 });
  }

  const rows = ((data ?? []) as unknown as JoinedGroupRow[])
    .filter((row) => row.groups !== null)
    .map((row) => {
      const group = row.groups!;
      const canSeeCode = row.role === "OWNER" || row.role === "ADMIN";
      return {
        id: group.id,
        name: group.name,
        slug: group.slug,
        description: group.description,
        avatarUrl: group.avatar_url,
        maxMembers: group.max_members,
        joinMode: group.join_mode,
        joinCode: canSeeCode ? group.join_code : null,
        archivedAt: group.archived_at,
        createdAt: group.created_at,
        myRole: row.role,
        joinedAt: row.joined_at,
      };
    });

  return NextResponse.json({ groups: rows }, { status: 200 });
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

  const parsed = createGroupSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid group details." },
      { status: 400 },
    );
  }

  if (
    parsed.data.avatarUrl &&
    !isOwnedPublicMediaUrl(parsed.data.avatarUrl, "group-avatars", user.id)
  ) {
    return NextResponse.json(
      { error: "Group avatar URL must point to an image uploaded by your account." },
      { status: 400 },
    );
  }

  const joinCode = generateGroupJoinCode();
  const { data, error } = await supabase.rpc("create_group_with_owner", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_description: parsed.data.description,
    p_avatar_url: (parsed.data.avatarUrl ?? null) as unknown as string,
    p_max_members: (parsed.data.maxMembers ?? null) as unknown as number,
    p_join_mode: parsed.data.joinMode,
    p_join_code: joinCode,
  });

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "That group handle is already taken. Try another slug." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Failed to create group." }, { status: 500 });
  }

  const result = (data ?? {}) as CreateGroupRpcResult;
  return NextResponse.json(
    {
      ok: true,
      groupId: result.group_id,
      slug: result.slug ?? parsed.data.slug,
      joinCode: result.join_code ?? joinCode,
    },
    { status: 201 },
  );
}
