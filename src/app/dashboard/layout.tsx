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

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="flex items-center gap-2 font-bold text-ink">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
                <QrCode className="h-4 w-4" />
              </span>
              EnRow Organizer
            </Link>
            <nav className="flex flex-wrap items-center gap-3 text-xs font-medium sm:gap-4 sm:text-sm">
              <Link href="/wallet" className="text-muted hover:text-ink">
                Ticket Wallet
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
            <span className="hidden text-xs text-muted sm:inline">{user.email}</span>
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
