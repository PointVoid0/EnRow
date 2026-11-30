import { Calendar, CheckCircle2, Clock, MapPin, XCircle } from "lucide-react";
import Link from "next/link";
import { PaymentProofPanel } from "@/components/tickets/PaymentProofPanel";
import { QrTicketCard } from "@/components/tickets/QrTicketCard";
import { Badge } from "@/components/ui/Badge";
import { buildOsmMapUrl, formatEventTimeRange } from "@/lib/domain/formatters";
import { resolveTicketStatusToken } from "@/lib/server/tickets/status-token";

export const dynamic = "force-dynamic";

export default async function TicketStatusPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveTicketStatusToken(token);

  if (!resolved) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16 text-center">
        <div className="rounded-2xl border border-border bg-surface p-8 shadow-sm">
          <XCircle className="mx-auto h-10 w-10 text-red-700" />
          <h1 className="mt-4 text-xl font-bold text-ink">
            Ticket link expired or invalid
          </h1>
          <p className="mt-2 text-sm text-muted">
            For security, recovery links expire after 30 minutes. Return to the event page and request a fresh ticket link.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block text-sm font-semibold text-accent hover:underline"
          >
            Back to EnRow
          </Link>
        </div>
      </main>
    );
  }

  const schedule = formatEventTimeRange(
    resolved.event.startsAt,
    resolved.event.endsAt,
    resolved.event.timezone,
  );
  const osmUrl =
    resolved.event.venueLat !== null && resolved.event.venueLng !== null
      ? buildOsmMapUrl(resolved.event.venueLat, resolved.event.venueLng)
      : null;

  const isEventCancelled = resolved.event.status === "CANCELLED";

  return (
    <main className="mx-auto min-h-screen max-w-lg px-4 py-10 sm:px-6">
      <div className="mb-6 flex items-center justify-between">
        <Link href={`/e/${resolved.event.slug}`} className="text-sm font-bold text-accent">
          {resolved.event.title}
        </Link>
        <Badge
          tone={
            isEventCancelled || resolved.status === "REJECTED" || resolved.status === "REVOKED" || resolved.status === "EXPIRED"
              ? "red"
              : resolved.status === "ISSUED" || resolved.status === "CHECKED_IN"
                ? "green"
                : "amber"
          }
        >
          {isEventCancelled ? "EVENT CANCELLED" : resolved.status.replace(/_/g, " ")}
        </Badge>
      </div>

      {isEventCancelled ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
          <h1 className="text-lg font-bold">This event has been cancelled</h1>
          <p className="mt-2 text-sm">
            The event host cancelled {resolved.event.title}. Tickets are no longer valid for entry.
          </p>
        </div>
      ) : resolved.status === "ISSUED" && resolved.qrPayload ? (
        <QrTicketCard
          qrPayload={resolved.qrPayload}
          ticketCode={resolved.ticketCode}
          attendeeName={resolved.attendeeName}
          tierName={resolved.tierName}
        />
      ) : resolved.status === "PENDING_PAYMENT" || resolved.status === "PENDING_VERIFICATION" ? (
        <PaymentProofPanel
          ticketId={resolved.ticketId}
          status={resolved.status}
          expectedAmountCentavos={resolved.expectedAmountCentavos}
          holdExpiresAt={resolved.holdExpiresAt}
          paymentRefNormalized={resolved.paymentRefNormalized}
          paymentProofUploadedAt={resolved.paymentProofUploadedAt}
          payoutChannels={resolved.payoutChannels}
          statusToken={token}
          timezone={resolved.event.timezone}
          isEventClosedOrCancelled={
            resolved.event.status === "CANCELLED" || resolved.event.status === "COMPLETED"
          }
        />
      ) : resolved.status === "PENDING_APPROVAL" ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h1 className="text-lg font-bold">
                Registration received — awaiting host approval
              </h1>
              <p className="mt-1.5 text-sm">
                Your seat in <strong>{resolved.tierName}</strong> is reserved. Once approved, your scannable QR ticket will be emailed to you and displayed here.
              </p>
            </div>
          </div>
        </div>
      ) : resolved.status === "CHECKED_IN" ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <div>
              <h1 className="text-lg font-bold">Already checked in</h1>
              <p className="mt-1 text-sm">
                {resolved.attendeeName} ({resolved.tierName}) has already entered the venue.
              </p>
              <p className="mt-2 font-mono text-xs font-bold tabular-nums">
                {resolved.ticketCode}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
          <h1 className="text-lg font-bold">
            Ticket status: {resolved.status.replace("_", " ")}
          </h1>
          {(resolved.rejectionReason || resolved.revocationReason) && (
            <p className="mt-2 text-sm">
              Note: {resolved.rejectionReason ?? resolved.revocationReason}
            </p>
          )}
        </div>
      )}

      <div className="mt-6 space-y-3 rounded-xl border border-border bg-surface p-5 text-sm">
        <div className="flex items-start gap-2.5">
          <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="font-mono text-xs text-muted tabular-nums">{schedule}</p>
        </div>
        <div className="flex items-start gap-2.5">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <div>
            <p className="font-semibold text-ink">{resolved.event.venueName}</p>
            {osmUrl && (
              <a
                href={osmUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-accent hover:underline"
              >
                View on OpenStreetMap
              </a>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
