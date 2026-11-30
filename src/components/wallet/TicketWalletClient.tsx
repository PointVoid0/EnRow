"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { formatEventTimeRange, formatSingleTimestamp } from "@/lib/domain/formatters";
import type { WalletTicketItem } from "@/lib/server/tickets/wallet";

function formatPeso(centavos: number): string {
  if (centavos <= 0) return "Free";
  return `₱${(centavos / 100).toLocaleString("en-PH", {
    minimumFractionDigits: centavos % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTicketStatusBadge(item: WalletTicketItem): {
  tone: "neutral" | "blue" | "green" | "amber" | "red";
  label: string;
} {
  if (item.event.status === "CANCELLED") {
    return { tone: "red", label: "Event Cancelled" };
  }
  switch (item.status) {
    case "ISSUED":
      return { tone: "green", label: "Issued" };
    case "PENDING_PAYMENT":
      return { tone: "amber", label: "Pending Payment" };
    case "PENDING_VERIFICATION":
      return { tone: "amber", label: "Pending Verification" };
    case "PENDING_APPROVAL":
      return { tone: "amber", label: "Pending Approval" };
    case "CHECKED_IN":
      return { tone: "blue", label: "Checked In" };
    case "REVOKED":
      return { tone: "red", label: "Revoked" };
    case "REJECTED":
      return { tone: "red", label: "Rejected" };
    case "EXPIRED":
      return { tone: "neutral", label: "Expired" };
  }
}

export function TicketWalletClient({
  upcoming,
  past,
}: {
  upcoming: WalletTicketItem[];
  past: WalletTicketItem[];
}) {
  const [activeTab, setActiveTab] = useState<"upcoming" | "past">("upcoming");
  const visibleTickets = activeTab === "upcoming" ? upcoming : past;

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Wallet ticket views"
        className="inline-flex w-full rounded-xl border border-border bg-surface p-1 sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "upcoming"}
          onClick={() => setActiveTab("upcoming")}
          className={`enrow-pressable flex-1 rounded-lg px-4 py-2 text-sm font-semibold sm:flex-initial ${
            activeTab === "upcoming"
              ? "bg-accent text-white"
              : "text-muted hover:text-ink"
          }`}
        >
          Upcoming Tickets ({upcoming.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "past"}
          onClick={() => setActiveTab("past")}
          className={`enrow-pressable flex-1 rounded-lg px-4 py-2 text-sm font-semibold sm:flex-initial ${
            activeTab === "past" ? "bg-accent text-white" : "text-muted hover:text-ink"
          }`}
        >
          Past Events ({past.length})
        </button>
      </div>

      {visibleTickets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center">
          <p className="text-sm font-semibold text-ink">
            {activeTab === "upcoming"
              ? "No upcoming tickets in your wallet yet."
              : "No past event tickets recorded yet."}
          </p>
          <p className="mt-1 text-xs text-muted">
            {activeTab === "upcoming"
              ? "Explore public events to reserve a pass — verified guest tickets registered with your email link automatically."
              : "Completed, checked-in, cancelled, or expired tickets appear here."}
          </p>
          <div className="mt-4">
            <Link
              href="/events"
              className="enrow-pressable inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Browse public events
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {visibleTickets.map((ticket) => {
            const badge = getTicketStatusBadge(ticket);
            return (
              <article
                key={ticket.id}
                className="enrow-frost-card flex flex-col justify-between rounded-2xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-ink">{ticket.event.title}</h2>
                      <p className="mt-0.5 text-xs text-muted">{ticket.event.venueName}</p>
                    </div>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>

                  <p className="text-xs text-muted">
                    {formatEventTimeRange(
                      ticket.event.startsAt,
                      ticket.event.endsAt,
                      ticket.event.timezone,
                    )}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-subtle px-3 py-2 text-xs">
                    <span className="font-medium text-ink">
                      {ticket.tierName} · {formatPeso(ticket.expectedAmountCentavos ?? ticket.priceCentavos)}
                    </span>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {ticket.ticketCode}
                    </span>
                  </div>

                  {ticket.status === "PENDING_PAYMENT" && ticket.holdExpiresAt && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      Seat hold expires:{" "}
                      <span className="font-semibold">
                        {formatSingleTimestamp(ticket.holdExpiresAt, ticket.event.timezone)}
                      </span>
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
                  <Link
                    href={`/e/${ticket.event.slug}`}
                    className="text-xs font-medium text-muted hover:text-ink"
                  >
                    Event page
                  </Link>
                  <Link
                    href={`/wallet/tickets/${ticket.id}`}
                    className="enrow-pressable rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                  >
                    View Pass
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
