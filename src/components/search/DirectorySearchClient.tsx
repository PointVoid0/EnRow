"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatEventTimeRange } from "@/lib/domain/formatters";

export interface PublicSearchEvent {
  id: string;
  slug: string;
  title: string;
  status: string;
  venue_name: string;
  timezone: string;
  starts_at: string;
  ends_at: string;
}

export interface PublicSearchOrganizer {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
}

export interface PublicSearchGroup {
  id: string;
  slug: string;
  name: string;
  description: string;
  avatar_url: string | null;
}

export interface DirectorySearchResults {
  events: PublicSearchEvent[];
  organizers: PublicSearchOrganizer[];
  groups: PublicSearchGroup[];
}

export function DirectorySearchClient({
  initialQuery,
  initialResults,
}: {
  initialQuery: string;
  initialResults: DirectorySearchResults;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [results, setResults] = useState<DirectorySearchResults>(initialResults);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function executeSearch(rawQuery: string, signal?: AbortSignal) {
    const trimmed = rawQuery.trim().slice(0, 80);
    setSubmittedQuery(trimmed);

    if (trimmed.length < 2) {
      setResults({ events: [], organizers: [], groups: [] });
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        signal,
      });
      if (!response.ok) {
        setError("Unable to search right now.");
        return;
      }
      const data = (await response.json()) as DirectorySearchResults;
      setResults({
        events: Array.isArray(data.events) ? data.events : [],
        organizers: Array.isArray(data.organizers) ? data.organizers : [],
        groups: Array.isArray(data.groups) ? data.groups : [],
      });
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setError("Network error while searching.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === submittedQuery) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void executeSearch(trimmed, controller.signal);
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, submittedQuery]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await executeSearch(query);
  }

  const hasMatches =
    results.events.length > 0 || results.organizers.length > 0 || results.groups.length > 0;

  return (
    <div className="space-y-8">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          aria-label="Search events or profiles"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search public events, venues, or @username..."
          className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
        />
        <Button type="submit" disabled={loading} className="shrink-0">
          {loading ? "Searching..." : "Search"}
        </Button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {submittedQuery.trim().length < 2 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center text-sm text-muted">
          Type at least 2 characters to search public events and user profiles.
        </div>
      ) : !hasMatches && !loading ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center text-sm text-muted">
          No matching public events or profiles found for &ldquo;{submittedQuery}&rdquo;.
        </div>
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-ink">Public Events</h2>
              <Badge tone="neutral">{results.events.length}</Badge>
            </div>
            {results.events.length === 0 ? (
              <p className="text-sm text-muted">No matching public events.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {results.events.map((evt) => (
                  <Link
                    key={evt.id}
                    href={`/e/${evt.slug}`}
                    className="enrow-pressable block rounded-xl border border-border bg-surface p-5 shadow-sm hover:border-accent"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{evt.title}</span>
                      <Badge tone={evt.status === "PUBLISHED" ? "green" : "neutral"}>
                        {evt.status.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      {formatEventTimeRange(evt.starts_at, evt.ends_at, evt.timezone)}
                    </p>
                    <p className="mt-1 text-xs text-muted">{evt.venue_name}</p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-ink">Profiles</h2>
              <Badge tone="neutral">{results.organizers.length}</Badge>
            </div>
            {results.organizers.length === 0 ? (
              <p className="text-sm text-muted">No matching profiles.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {results.organizers.map((org) => (
                  <Link
                    key={org.id}
                    href={`/u/${org.username}`}
                    className="enrow-pressable flex items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-accent"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-subtle text-sm font-bold text-ink">
                      {(org.full_name || org.username).slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">
                        {org.full_name || `@${org.username}`}
                      </p>
                      <p className="font-mono text-xs text-muted">@{org.username}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-ink">Groups</h2>
              <Badge tone="neutral">{results.groups.length}</Badge>
            </div>
            {results.groups.length === 0 ? (
              <p className="text-sm text-muted">No matching groups.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {results.groups.map((grp) => (
                  <Link
                    key={grp.id}
                    href={`/groups/${grp.slug}`}
                    className="enrow-pressable flex items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm hover:border-accent"
                  >
                    {grp.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={grp.avatar_url}
                        alt={grp.name}
                        className="h-11 w-11 shrink-0 rounded-xl border border-border object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-subtle text-sm font-bold text-ink">
                        {grp.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{grp.name}</p>
                      <p className="font-mono text-xs text-muted">/groups/{grp.slug}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
