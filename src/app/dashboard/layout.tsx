import { LogOut, QrCode } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("username, full_name")
    .eq("id", user.id)
    .maybeSingle();

  const accountLabel = profile?.username
    ? `@${profile.username}`
    : profile?.full_name?.trim() || user.email;

  return (
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <Link href="/dashboard" className="enrow-pressable flex items-center gap-2 font-bold text-ink">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent bg-accent text-white shadow-[1px_1px_0_rgba(16,35,62,0.2)]">
                <QrCode className="h-4 w-4" />
              </span>
              EnRow
            </Link>
            <nav className="flex flex-wrap items-center gap-3 text-xs font-medium sm:gap-4 sm:text-sm">
              <Link href="/dashboard" className="text-muted hover:text-ink">
                Dashboard
              </Link>
              <Link href="/events" className="text-muted hover:text-ink">
                Events
              </Link>
              <Link href="/dashboard/groups" className="text-muted hover:text-ink">
                Groups
              </Link>
              <Link href="/dashboard/payouts" className="text-muted hover:text-ink">
                Payouts
              </Link>
              <Link href="/search" className="text-muted hover:text-ink">
                Search
              </Link>
              <Link href="/settings/profile" className="text-muted hover:text-ink">
                Profile
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden font-mono text-xs text-muted sm:inline">{accountLabel}</span>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="enrow-pressable inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
