import { NextResponse } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateProfileSchema } from "@/lib/validation/schemas";

interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
  avatar_url: string | null;
  show_events_attended: boolean;
  show_groups_joined: boolean;
}

function serializeProfile(row: ProfileRow, fallbackEmail: string) {
  return {
    id: row.id,
    fullName: row.full_name ?? "",
    email: row.email ?? fallbackEmail,
    username: row.username,
    avatarUrl: row.avatar_url,
    showEventsAttended: row.show_events_attended,
    showGroupsJoined: row.show_groups_joined,
  };
}

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, username, avatar_url, show_events_attended, show_groups_joined")
    .eq("id", user.id)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  return NextResponse.json(serializeProfile(data, user.email ?? ""), { status: 200 });
}

export async function PATCH(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid profile data" },
      { status: 400 },
    );
  }

  if (parsed.data.avatarUrl !== null) {
    let validAvatarUrl = false;
    try {
      const expectedOrigin = new URL(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).origin;
      const parsedUrl = new URL(parsed.data.avatarUrl);
      validAvatarUrl =
        parsedUrl.origin === expectedOrigin &&
        !parsedUrl.pathname.includes("..") &&
        parsedUrl.pathname.startsWith(`/storage/v1/object/public/public-media/avatars/${user.id}/`);
    } catch {
      validAvatarUrl = false;
    }
    if (!validAvatarUrl) {
      return NextResponse.json(
        { error: "Avatar URL must reference your EnRow public-media avatar upload." },
        { status: 400 },
      );
    }
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({
      full_name: parsed.data.fullName,
      username: parsed.data.username,
      avatar_url: parsed.data.avatarUrl,
      show_events_attended: parsed.data.showEventsAttended,
      show_groups_joined: parsed.data.showGroupsJoined,
    })
    .eq("id", user.id)
    .select("id, full_name, email, username, avatar_url, show_events_attended, show_groups_joined")
    .single();

  if (error?.code === "23505") {
    return NextResponse.json({ error: "That username is already taken." }, { status: 409 });
  }

  if (error || !data) {
    return NextResponse.json({ error: "Unable to update profile" }, { status: 500 });
  }

  return NextResponse.json(serializeProfile(data, user.email ?? ""), { status: 200 });
}
