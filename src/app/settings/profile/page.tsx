import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileSettingsForm } from "@/components/profile/ProfileSettingsForm";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ProfileSettingsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/settings/profile");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, username, avatar_url, show_events_attended, show_groups_joined")
    .eq("id", user.id)
    .single();

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <Link href="/dashboard" className="text-lg font-bold tracking-tight text-accent">
            EnRow
          </Link>
          <nav className="flex items-center gap-3 text-sm font-medium">
            <Link href="/events" className="text-ink hover:text-accent">
              Events
            </Link>
            <Link href="/dashboard?tab=wallet" className="text-ink hover:text-accent">
              Ticket Wallet
            </Link>
            <Link href="/search" className="text-ink hover:text-accent">
              Search
            </Link>
            <Link href="/dashboard" className="text-ink hover:text-accent">
              Dashboard
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Profile &amp; Privacy</h1>
        <p className="mt-1 text-sm text-muted">
          Manage your @username, avatar, and RA 10173 public visibility defaults.
        </p>

        <div className="mt-6">
          <ProfileSettingsForm
            initialProfile={{
              id: profile?.id ?? user.id,
              fullName: profile?.full_name ?? "",
              email: profile?.email ?? user.email ?? "",
              username: profile?.username ?? null,
              avatarUrl: profile?.avatar_url ?? null,
              showEventsAttended: profile?.show_events_attended ?? false,
              showGroupsJoined: profile?.show_groups_joined ?? false,
            }}
          />
        </div>
      </main>
    </div>
  );
}
