"use client";

import { CheckCircle2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { formatPesoFromCentavos } from "@/lib/domain/formatters";

export interface PublicTierOption {
  tier_id: string;
  name: string;
  description: string;
  remaining_seats: number | null;
  price_centavos?: number;
}

export function GuestCheckoutForm({
  eventId,
  tiers,
  requiresApproval,
  seatHoldMinutes = 20,
  lockedEmail,
  initialFullName,
  initialEmail,
  isSignedIn = false,
}: {
  eventId: string;
  tiers: PublicTierOption[];
  requiresApproval: boolean;
  seatHoldMinutes?: number;
  lockedEmail?: string | null;
  initialFullName?: string | null;
  initialEmail?: string | null;
  isSignedIn?: boolean;
}) {
  const firstAvailable =
    tiers.find((t) => t.remaining_seats === null || t.remaining_seats > 0)?.tier_id ??
    tiers[0]?.tier_id ??
    "";

  const [tierId, setTierId] = useState(firstAvailable);
  const [attendeeName, setAttendeeName] = useState(initialFullName ?? "");
  const [attendeeEmail, setAttendeeEmail] = useState(lockedEmail ?? initialEmail ?? "");
  const [attendeeOrg, setAttendeeOrg] = useState("");
  const [attendeePhone, setAttendeePhone] = useState("");
  const [ra10173Consent, setRa10173Consent] = useState(false);
  const [website, setWebsite] = useState(""); // Honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedMessage, setConfirmedMessage] = useState<string | null>(null);

  const selectedTier = tiers.find((t) => t.tier_id === tierId) ?? tiers[0];
  const selectedPriceCentavos = selectedTier?.price_centavos ?? 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ra10173Consent) return;

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tierId,
          attendeeName,
          attendeeEmail,
          attendeeOrg,
          attendeePhone,
          ra10173Consent: true,
          website,
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Unable to reserve seat. Please check your details.");
        return;
      }
      setConfirmedMessage(
        json.message ??
          "Check your email — we've sent your registration confirmation or ticket recovery link.",
      );
    } catch {
      setError("Network error while reserving your seat. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmedMessage) {
    return (
      <div
        role="status"
        className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-emerald-950"
      >
        <div className="flex items-start gap-3">
          <MailCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
          <div>
            <h3 className="text-lg font-bold">Check your email</h3>
            <p className="mt-1 text-sm leading-relaxed text-emerald-900">
              {confirmedMessage}
            </p>
            <p className="mt-3 text-xs text-emerald-800">
              Can&apos;t find it after a minute? Check your spam folder or use the ticket recovery button below.
            </p>
            {isSignedIn && (
              <div className="mt-4">
                <Link
                  href="/dashboard?tab=wallet"
                  className="enrow-pressable inline-flex items-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  Open Ticket Wallet
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {selectedPriceCentavos > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
          E-wallet payment required: reserving holds your seat for {seatHoldMinutes} minutes while you pay{" "}
          <strong className="font-mono tabular-nums">
            {formatPesoFromCentavos(selectedPriceCentavos)}
          </strong>{" "}
          and upload your receipt.
        </div>
      ) : requiresApproval ? (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900">
          Host approval required: your seat is held while the event host reviews your registration.
        </div>
      ) : null}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Honeypot field hidden from screen readers and keyboard navigation */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="website-hp">Website</label>
        <input
          id="website-hp"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      <div>
        <label htmlFor="tierId" className="block text-sm font-medium text-ink">
          Ticket tier
        </label>
        <select
          id="tierId"
          value={tierId}
          onChange={(e) => setTierId(e.target.value)}
          required
          className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
        >
          {tiers.map((tier) => {
            const soldOut = tier.remaining_seats !== null && tier.remaining_seats <= 0;
            const priceLabel =
              (tier.price_centavos ?? 0) > 0
                ? formatPesoFromCentavos(tier.price_centavos ?? 0)
                : "Free";
            return (
              <option key={tier.tier_id} value={tier.tier_id} disabled={soldOut}>
                {tier.name} · {priceLabel}
                {tier.remaining_seats === null
                  ? " (Unlimited)"
                  : soldOut
                    ? " (Sold out)"
                    : ` (${tier.remaining_seats} left)`}
              </option>
            );
          })}
        </select>
      </div>

      <div>
        <label htmlFor="attendeeName" className="block text-sm font-medium text-ink">
          Full name
        </label>
        <input
          id="attendeeName"
          type="text"
          required
          minLength={2}
          maxLength={120}
          value={attendeeName}
          onChange={(e) => setAttendeeName(e.target.value)}
          placeholder="Maria Santos"
          className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
        />
      </div>

      <div>
        <label htmlFor="attendeeEmail" className="block text-sm font-medium text-ink">
          Email address
        </label>
        <input
          id="attendeeEmail"
          type="email"
          required
          maxLength={160}
          readOnly={Boolean(lockedEmail)}
          value={lockedEmail ?? attendeeEmail}
          onChange={(e) => {
            if (!lockedEmail) {
              setAttendeeEmail(e.target.value);
            }
          }}
          placeholder="maria@example.com"
          className={`mt-1.5 w-full rounded-lg border border-border px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20 ${
            lockedEmail ? "bg-subtle text-muted" : "bg-surface"
          }`}
        />
        {lockedEmail && (
          <p className="mt-1 text-xs text-muted">
            Locked to your signed-in member email for this group-only event.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="attendeeOrg" className="block text-sm font-medium text-ink">
            Organization / Affiliation
          </label>
          <input
            id="attendeeOrg"
            type="text"
            maxLength={120}
            value={attendeeOrg}
            onChange={(e) => setAttendeeOrg(e.target.value)}
            placeholder="PUP Computer Society"
            className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div>
          <label htmlFor="attendeePhone" className="block text-sm font-medium text-ink">
            Contact number
          </label>
          <input
            id="attendeePhone"
            type="tel"
            required
            minLength={7}
            maxLength={30}
            value={attendeePhone}
            onChange={(e) => setAttendeePhone(e.target.value)}
            placeholder="0917 000 0000"
            className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      <label className="flex items-start gap-2.5 rounded-lg border border-border bg-subtle/60 p-3 text-xs leading-relaxed text-muted">
        <input
          type="checkbox"
          checked={ra10173Consent}
          onChange={(e) => setRa10173Consent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-border text-accent focus:ring-accent"
        />
        <span>
          I consent to the collection of my registration details solely for event ticketing and gate check-in in compliance with the{" "}
          <strong className="font-semibold text-ink">
            Philippine Data Privacy Act of 2012 (RA 10173)
          </strong>
          .
        </span>
      </label>

      <Button
        type="submit"
        size="lg"
        disabled={!ra10173Consent || submitting || !tierId}
        className="w-full"
      >
        <CheckCircle2 className="h-4 w-4" />
        {submitting
          ? "Reserving seat..."
          : selectedPriceCentavos > 0
            ? `Reserve seat & pay ${formatPesoFromCentavos(selectedPriceCentavos)}`
            : "Reserve seat"}
      </Button>
    </form>
  );
}
