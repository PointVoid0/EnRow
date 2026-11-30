import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PaymentProofPanel } from "@/components/tickets/PaymentProofPanel";
import { QrTicketCard } from "@/components/tickets/QrTicketCard";
import { Badge } from "@/components/ui/Badge";
import {
  buildOsmMapUrl,
  formatEventTimeRange,
  formatSingleTimestamp,
} from "@/lib/domain/formatters";
import { getUserWalletTicketById, type WalletTicketItem } from "@/lib/server/tickets/wallet";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid();

function getNonQrBanner(ticket: WalletTicketItem): {
  title: string;
  description: string;
  tone: "amber" | "blue" | "red" | "neutral";
} {
  if (ticket.event.status === "CANCELLED") {
    return {
      title: "Event cancelled",
      description: "This event was cancelled by the event host, so entry passes are disabled.",
      tone: "red",
    };
  }
  if (ticket.event.status === "COMPLETED") {
    return {
      title: "Event completed",
      description: "This event has already concluded.",
      tone: "neutral",
    };
  }
  switch (ticket.status) {
    case "PENDING_PAYMENT":
      return {
        title: "Pending payment",
        description: ticket.holdExpiresAt
          ? `Your seat hold expires at ${formatSingleTimestamp(ticket.holdExpiresAt, ticket.event.timezone)}. Upload payment proof before the hold ends to mint your QR pass.`
          : "Complete payment verification before your QR pass is issued.",
        tone: "amber",
      };
    case "PENDING_VERIFICATION":
      return {
        title: "Pending verification",
        description:
          "Your payment proof is in the host's review queue. Your signed QR pass will appear once approved.",
        tone: "amber",
      };
    case "PENDING_APPROVAL":
      return {
        title: "Pending approval",
        description:
          "Your registration is awaiting host approval. Your signed QR pass will unlock once approved.",
        tone: "amber",
      };
    case "CHECKED_IN":
      return {
        title: "Already checked in",
        description: ticket.checkedInAt
          ? `Checked in at ${formatSingleTimestamp(ticket.checkedInAt, ticket.event.timezone)}.`
          : "This ticket has already been scanned at the gate.",
        tone: "blue",
      };
    case "REVOKED":
      return {
        title: "Ticket revoked",
        description: ticket.revocationReason || "This ticket was revoked by the event host.",
        tone: "red",
      };
    case "REJECTED":
      return {
        title: "Registration rejected",
        description:
          ticket.rejectionReason || "This registration could not be approved by the event host.",
        tone: "red",
      };
    case "EXPIRED":
      return {
        title: "Seat hold expired",
        description: "The payment hold expired before confirmation.",
        tone: "neutral",
      };
    default:
      return {
        title: "QR unavailable",
        description: "A gate QR pass is not active for this ticket state.",
        tone: "neutral",
      };
  }
}

export default async function WalletTicketDetailPage({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=%2Fdashboard%3Ftab%3Dwallet");
  }

  const { ticketId } = await params;
  const parsedId = uuidSchema.safeParse(ticketId);
  if (!parsedId.success) {
    notFound();
  }

  const ticket = await getUserWalletTicketById(user.id, parsedId.data);
  if (!ticket) {
    notFound();
  }

  const banner = getNonQrBanner(ticket);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Link href="/dashboard?tab=wallet" className="text-sm font-semibold text-accent hover:underline">
            &larr; Back to Ticket Wallet
          </Link>
          <Link href="/search" className="text-sm font-medium text-ink hover:text-accent">
            Search
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
        <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink">{ticket.event.title}</h1>
              <p className="mt-1 text-sm text-muted">
                {formatEventTimeRange(
                  ticket.event.startsAt,
                  ticket.event.endsAt,
                  ticket.event.timezone,
                )}
              </p>
            </div>
            <Badge tone={ticket.qrPayload ? "green" : banner.tone}>
              {ticket.event.status === "CANCELLED"
                ? "Cancelled"
                : ticket.status.replace(/_/g, " ")}
            </Badge>
          </div>

          <div className="mt-4 space-y-1 text-sm text-ink">
            <p className="font-semibold">{ticket.event.venueName}</p>
            <p className="text-muted">{ticket.event.venueAddress}</p>
            {ticket.event.venueLat !== null && ticket.event.venueLng !== null && (
              <p className="pt-1">
                <a
                  href={buildOsmMapUrl(ticket.event.venueLat, ticket.event.venueLng)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Open venue on OpenStreetMap &rarr;
                </a>
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted">
            <span>
              Attendee: <strong className="text-ink">{ticket.attendeeName}</strong>
              {ticket.attendeeOrg ? ` (${ticket.attendeeOrg})` : ""}
            </span>
            <Link
              href={`/e/${ticket.event.slug}`}
              className="font-semibold text-accent hover:underline"
            >
              View public event page
            </Link>
          </div>
        </div>

        {ticket.qrPayload ? (
          <QrTicketCard
            qrPayload={ticket.qrPayload}
            ticketCode={ticket.ticketCode}
            attendeeName={ticket.attendeeName}
            tierName={ticket.tierName}
          />
        ) : ticket.status === "PENDING_PAYMENT" || ticket.status === "PENDING_VERIFICATION" ? (
          <PaymentProofPanel
            ticketId={ticket.id}
            status={ticket.status}
            expectedAmountCentavos={ticket.expectedAmountCentavos ?? ticket.priceCentavos}
            holdExpiresAt={ticket.holdExpiresAt}
            paymentRefNormalized={ticket.paymentRefNormalized ?? null}
            paymentProofUploadedAt={ticket.paymentProofUploadedAt ?? null}
            payoutChannels={ticket.payoutChannels ?? []}
            timezone={ticket.event.timezone}
            isEventClosedOrCancelled={
              ticket.event.status === "CANCELLED" || ticket.event.status === "COMPLETED"
            }
          />
        ) : (
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
            <p className="text-base font-bold text-ink">{banner.title}</p>
            <p className="mt-2 text-sm text-muted">{banner.description}</p>
            <p className="mt-4 font-mono text-sm font-semibold text-ink tabular-nums">
              Reference code: {ticket.ticketCode}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
