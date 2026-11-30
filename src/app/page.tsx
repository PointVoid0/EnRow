import {
  HomeLandingClient,
  type HomeSignedInUser,
} from "@/components/auth/HomeLandingClient";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let signedInUser: HomeSignedInUser | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("username, full_name")
      .eq("id", user.id)
      .maybeSingle();

    signedInUser = {
      id: user.id,
      username: profile?.username ?? null,
      fullName: profile?.full_name ?? null,
      email: user.email ?? "",
    };
  }

  return <HomeLandingClient signedInUser={signedInUser} />;
}
