import Link from "next/link";
import { redirect } from "next/navigation";
import { TicketWalletClient } from "@/components/wallet/TicketWalletClient";
import { getUserWalletTickets } from "@/lib/server/tickets/wallet";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WalletPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/wallet");
  }

  const { upcoming, past } = await getUserWalletTickets(user.id);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight text-accent">
            EnRow
          </Link>
          <nav className="flex flex-wrap items-center gap-3 text-sm font-medium">
            <Link href="/search" className="text-ink hover:text-accent">
              Search
            </Link>
            <Link href="/settings/profile" className="text-ink hover:text-accent">
              Profile
            </Link>
            <Link
              href="/dashboard"
              className="enrow-pressable rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              Organizer Dashboard
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-ink">Home Ticket Wallet</h1>
          <p className="mt-1 text-sm text-muted">
            Your upcoming passes, pending seat holds, and past event check-ins.
          </p>
        </div>

        <TicketWalletClient upcoming={upcoming} past={past} />
      </main>
    </div>
  );
}
