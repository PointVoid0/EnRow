"use client";

import { Calendar, Plus, QrCode, Ticket, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { TicketWalletClient } from "@/components/wallet/TicketWalletClient";
import { formatEventTimeRange } from "@/lib/domain/formatters";
import type { WalletTicketItem } from "@/lib/server/tickets/wallet";

export interface DashboardEventItem {
  id: string;
  slug: string;
  title: string;
  status: string;
  visibility: string;
  groupName: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venueName: string;
}

export function DashboardTabsClient({
  initialTab,
  events,
  upcomingTickets,
  pastTickets,
}: {
  initialTab: "events" | "wallet";
  events: DashboardEventItem[];
  upcomingTickets: WalletTicketItem[];
  pastTickets: WalletTicketItem[];
}) {
  const [activeTab, setActiveTab] = useState<"events" | "wallet">(initialTab);

  function handleSelectTab(nextTab: "events" | "wallet") {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const targetUrl = nextTab === "wallet" ? "/dashboard?tab=wallet" : "/dashboard";
      window.history.replaceState(null, "", targetUrl);
    }
  }

  const totalTickets = upcomingTickets.length + pastTickets.length;

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="inline-flex w-full rounded-xl border border-border bg-surface p-1 shadow-xs sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "events"}
          onClick={() => handleSelectTab("events")}
          className={`enrow-pressable inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold sm:flex-initial ${
            activeTab === "events"
              ? "bg-accent text-white shadow-[1px_1px_0_rgba(16,35,62,0.18)]"
              : "text-muted hover:text-ink"
          }`}
        >
          <Calendar className="h-4 w-4" aria-hidden="true" />
          <span>Your Events</span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-xs tabular-nums ${
              activeTab === "events"
                ? "bg-white/20 text-white"
                : "bg-subtle text-ink"
            }`}
          >
            {events.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "wallet"}
          onClick={() => handleSelectTab("wallet")}
          className={`enrow-pressable inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold sm:flex-initial ${
            activeTab === "wallet"
              ? "bg-accent text-white shadow-[1px_1px_0_rgba(16,35,62,0.18)]"
              : "text-muted hover:text-ink"
          }`}
        >
          <Ticket className="h-4 w-4" aria-hidden="true" />
          <span>Ticket Wallet</span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-xs tabular-nums ${
              activeTab === "wallet"
                ? "bg-white/20 text-white"
                : "bg-subtle text-ink"
            }`}
          >
            {totalTickets}
          </span>
        </button>
      </div>

      {activeTab === "events" ? (
        <section role="tabpanel" aria-label="Your Events" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-ink">Your events</h1>
              <p className="mt-1 text-sm text-muted">
                Create events, manage attendee approvals, and launch gate scanners.
              </p>
            </div>

            <Link
              href="/dashboard/events/new"
              className="enrow-pressable inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              <Plus className="h-4 w-4" />
              Create event
            </Link>
          </div>

          {events.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
              <p className="text-base font-bold text-ink">No events yet</p>
              <p className="mt-1 text-sm text-muted">
                Create your first event to open guest registration and issue cryptographic QR tickets.
              </p>
              <Link
                href="/dashboard/events/new"
                className="enrow-pressable mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                <Plus className="h-4 w-4" />
                Create your first event
              </Link>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="enrow-frost-card flex flex-col justify-between rounded-2xl p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        tone={
                          ev.status === "PUBLISHED"
                            ? "green"
                            : ev.status === "CANCELLED"
                              ? "red"
                              : ev.status === "DRAFT"
                                ? "neutral"
                                : "amber"
                        }
                      >
                        {ev.status.replace("_", " ")}
                      </Badge>
                      <div className="flex flex-wrap items-center gap-2">
                        {ev.groupName && <Badge tone="blue">{ev.groupName}</Badge>}
                        <span className="font-mono text-xs text-muted">{ev.visibility}</span>
                      </div>
                    </div>

                    <h2 className="mt-3 text-lg font-bold text-ink">{ev.title}</h2>
                    <p className="mt-1 text-xs text-muted">{ev.venueName}</p>
                    <p className="mt-2 flex items-center gap-1.5 font-mono text-xs text-muted tabular-nums">
                      <Calendar className="h-3.5 w-3.5 text-accent" />
                      {formatEventTimeRange(ev.startsAt, ev.endsAt, ev.timezone)}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <Link
                      href={`/dashboard/events/${ev.id}`}
                      className="enrow-pressable rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                    >
                      Edit event
                    </Link>
                    <Link
                      href={`/dashboard/events/${ev.id}/attendees`}
                      className="enrow-pressable inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Attendees
                    </Link>
                    <Link
                      href={`/dashboard/events/${ev.id}/gate-passes`}
                      className="enrow-pressable rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                    >
                      Gate passes
                    </Link>
                    <Link
                      href={`/scanner/${ev.id}`}
                      className="enrow-pressable inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Open scanner
                    </Link>
                    <Link
                      href={`/e/${ev.slug}`}
                      target="_blank"
                      className="ml-auto text-xs font-semibold text-accent hover:underline"
                    >
                      Public page
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section role="tabpanel" aria-label="Ticket Wallet" className="space-y-6">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">Ticket Wallet</h1>
            <p className="mt-1 text-sm text-muted">
              Your upcoming passes, pending seat holds, and past event check-ins.
            </p>
          </div>

          <TicketWalletClient upcoming={upcomingTickets} past={pastTickets} />
        </section>
      )}
    </div>
  );
}
