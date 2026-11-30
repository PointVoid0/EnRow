import Link from "next/link";
import {
  DirectorySearchClient,
  type DirectorySearchResults,
} from "@/components/search/DirectorySearchClient";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q: rawQ } = await searchParams;
  const initialQuery = (rawQ ?? "").trim().slice(0, 80);

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let initialResults: DirectorySearchResults = {
    events: [],
    organizers: [],
    groups: [],
  };

  if (initialQuery.length >= 2) {
    const { data } = await supabase.rpc("search_public_directory", {
      p_query: initialQuery,
      p_limit: 12,
    });
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const record = data as Record<string, unknown>;
      initialResults = {
        events: Array.isArray(record.events)
          ? (record.events as DirectorySearchResults["events"])
          : [],
        organizers: Array.isArray(record.organizers)
          ? (record.organizers as DirectorySearchResults["organizers"])
          : [],
        groups: Array.isArray(record.groups)
          ? (record.groups as DirectorySearchResults["groups"])
          : [],
      };
    }
  }

  return (
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <Link
            href={user ? "/dashboard" : "/"}
            className="text-lg font-bold tracking-tight text-accent"
          >
            EnRow
          </Link>
          <div className="flex flex-wrap items-center gap-3 text-sm font-medium">
            <Link href="/events" className="text-ink hover:text-accent">
              Events
            </Link>
            {user ? (
              <>
                <Link href="/dashboard?tab=wallet" className="text-ink hover:text-accent">
                  Ticket Wallet
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <Link
                href={
                  initialQuery
                    ? `/login?next=${encodeURIComponent(`/search?q=${initialQuery}`)}`
                    : "/login?next=%2Fsearch"
                }
                className="enrow-pressable rounded-lg border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Search Events, Groups &amp; Profiles
          </h1>
          <p className="mt-1 text-sm text-muted">
            Find public EnRow events, organizing groups, and verified profiles by title, venue, or @username.
          </p>
        </div>

        <DirectorySearchClient
          initialQuery={initialQuery}
          initialResults={initialResults}
        />
      </main>
    </div>
  );
}
