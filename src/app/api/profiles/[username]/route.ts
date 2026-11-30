import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validation/schemas";

export async function GET(
  _request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const { username: rawUsername } = await context.params;
  let decodedUsername: string;
  try {
    decodedUsername = decodeURIComponent(rawUsername);
  } catch {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }
  const parsed = usernameSchema.safeParse(decodedUsername.replace(/^@/, ""));

  if (!parsed.success) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("get_public_profile", {
    p_username: parsed.data,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  const safeProfile = { ...(data as Record<string, unknown>) };
  delete safeProfile.email;

  return NextResponse.json(safeProfile, { status: 200 });
}
