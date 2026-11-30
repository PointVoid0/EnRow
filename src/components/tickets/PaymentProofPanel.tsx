"use client";

import { CheckCircle2, Clock, Copy, ShieldAlert, UploadCloud } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  formatPesoFromCentavos,
  formatSingleTimestamp,
} from "@/lib/domain/formatters";
import type { PublicPayoutChannelInfo } from "@/lib/server/payouts/channels";
import type { TicketStatus } from "@/lib/server/crypto/ticket-qr";

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function PaymentProofPanel({
  ticketId,
  status,
  expectedAmountCentavos,
  holdExpiresAt,
  paymentRefNormalized,
  paymentProofUploadedAt,
  payoutChannels,
  statusToken,
  timezone = "Asia/Manila",
  isEventClosedOrCancelled = false,
}: {
  ticketId: string;
  status: TicketStatus;
  expectedAmountCentavos: number;
  holdExpiresAt: string | null;
  paymentRefNormalized: string | null;
  paymentProofUploadedAt: string | null;
  payoutChannels: PublicPayoutChannelInfo[];
  statusToken?: string;
  timezone?: string;
  isEventClosedOrCancelled?: boolean;
}) {
  const [currentStatus, setCurrentStatus] = useState<TicketStatus>(status);
  const [submittedRef, setSubmittedRef] = useState<string | null>(paymentRefNormalized);
  const [uploadedAt, setUploadedAt] = useState<string | null>(paymentProofUploadedAt);
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    payoutChannels[0]?.id ?? "",
  );
  const [paymentReference, setPaymentReference] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (currentStatus !== "PENDING_PAYMENT" || !holdExpiresAt) {
      return;
    }
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [currentStatus, holdExpiresAt]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const holdExpiryMs = holdExpiresAt ? new Date(holdExpiresAt).getTime() : null;
  const remainingMs = holdExpiryMs !== null ? Math.max(0, holdExpiryMs - nowMs) : 0;
  const isHoldExpired =
    currentStatus === "PENDING_PAYMENT" && holdExpiryMs !== null && remainingMs <= 0;

  const activeChannel =
    payoutChannels.find((ch) => ch.id === selectedChannelId) ?? payoutChannels[0] ?? null;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setReceiptFile(file);
    setPreviewUrl(file ? URL.createObjectURL(file) : null);
    setError(null);
  }

  async function handleCopyAccount(channel: PublicPayoutChannelInfo) {
    try {
      await navigator.clipboard?.writeText(channel.accountNumber);
      setCopiedId(channel.id);
      setTimeout(() => setCopiedId((prev) => (prev === channel.id ? null : prev)), 2000);
    } catch {
      // Clipboard blocked in unsupported contexts
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChannel || !receiptFile || isHoldExpired || isEventClosedOrCancelled) {
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.set("ticketId", ticketId);
      formData.set("payoutChannelId", activeChannel.id);
      formData.set("paymentReference", paymentReference);
      formData.set("file", receiptFile);
      if (statusToken) {
        formData.set("statusToken", statusToken);
      }

      const res = await fetch("/api/tickets/payment-proof", {
        method: "POST",
        body: formData,
      });

      const json = (await res.json()) as {
        status?: TicketStatus;
        paymentRefNormalized?: string | null;
        error?: string;
      };

      if (!res.ok) {
        setError(json.error ?? "Unable to upload payment proof. Please verify your details.");
        return;
      }

      setCurrentStatus(json.status ?? "PENDING_VERIFICATION");
      setSubmittedRef(json.paymentRefNormalized ?? paymentReference.trim().toUpperCase());
      setUploadedAt(new Date().toISOString());
    } catch {
      setError("Network error while uploading payment proof. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (currentStatus === "PENDING_VERIFICATION") {
    return (
      <section className="enrow-frost-card rounded-2xl border border-amber-200 bg-amber-50/70 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="text-lg font-bold text-amber-950">
              Pending organizer verification
            </h2>
            <p className="text-sm text-amber-900">
              Your seat hold timer is paused while the organizer matches your{" "}
              <strong className="font-mono tabular-nums">
                {formatPesoFromCentavos(expectedAmountCentavos)}
              </strong>{" "}
              receipt. Your QR ticket will be issued once approved.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-amber-900">
              {submittedRef && (
                <span className="rounded-md bg-white/80 px-2.5 py-1 font-mono font-semibold tabular-nums">
                  {submittedRef}
                </span>
              )}
              {uploadedAt && (
                <span className="font-mono tabular-nums">
                  Uploaded: {formatSingleTimestamp(uploadedAt, timezone)}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (isEventClosedOrCancelled) {
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900 sm:p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
          <div>
            <h2 className="text-base font-bold">Payment upload unavailable</h2>
            <p className="mt-1 text-sm">
              This event has ended or been cancelled, so new payment proofs can no longer be submitted.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (isHoldExpired) {
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900 sm:p-6">
        <div className="flex items-start gap-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
          <div>
            <h2 className="text-base font-bold">Your seat hold has expired</h2>
            <p className="mt-1 text-sm">
              The payment window elapsed before a receipt was submitted. Return to the event page to reserve an open seat.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="enrow-frost-card rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Amount Due
          </p>
          <p className="mt-0.5 font-mono text-2xl font-bold text-ink tabular-nums">
            {formatPesoFromCentavos(expectedAmountCentavos)}
          </p>
        </div>

        {holdExpiresAt && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Time left to submit proof
            </p>
            <p className="font-mono text-lg font-bold text-amber-950 tabular-nums">
              {formatCountdown(remainingMs)}
            </p>
          </div>
        )}
      </div>

      <div className="mt-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-ink">1. Send payment to an organizer channel</h2>
          {payoutChannels.length === 0 ? (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              No active organizer e-wallet channels are currently available. Please contact the event organizer.
            </p>
          ) : (
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              {payoutChannels.map((ch) => {
                const selected = activeChannel?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedChannelId(ch.id)}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-accent bg-blue-50/60 ring-2 ring-blue-500/20"
                        : "border-border bg-surface hover:bg-subtle"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-accent">
                        {ch.provider}
                      </span>
                      <span className="text-xs font-medium text-muted">{ch.label}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-ink">{ch.accountName}</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                        {ch.accountNumber}
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void handleCopyAccount(ch);
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.stopPropagation();
                            void handleCopyAccount(ch);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-subtle"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedId === ch.id ? "Copied" : "Copy"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {activeChannel && (
          <div className="flex flex-col items-center rounded-xl border border-border bg-subtle/50 p-4 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeChannel.qrImageUrl}
              alt={`${activeChannel.provider} QR for ${activeChannel.label}`}
              className="h-44 w-44 rounded-lg border border-border bg-white object-contain p-2"
            />
            <p className="mt-2 text-xs text-muted">
              Scan with {activeChannel.provider} and send{" "}
              <strong className="font-mono text-ink">
                {formatPesoFromCentavos(expectedAmountCentavos)}
              </strong>
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 border-t border-border pt-4">
          <h2 className="text-sm font-bold text-ink">2. Submit your receipt &amp; reference</h2>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="paymentReference" className="block text-sm font-medium text-ink">
              E-wallet reference number
            </label>
            <input
              id="paymentReference"
              type="text"
              required
              minLength={4}
              maxLength={80}
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="e.g. 9012 3456 7890"
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 font-mono text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="receiptFile" className="block text-sm font-medium text-ink">
              Payment receipt screenshot (PNG/JPG/WEBP, max 5 MB)
            </label>
            <input
              id="receiptFile"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="mt-1.5 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted file:mr-3 file:rounded-md file:border-0 file:bg-subtle file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-border"
            />
            {previewUrl && (
              <div className="mt-3 overflow-hidden rounded-lg border border-border bg-subtle p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Selected payment receipt preview"
                  className="mx-auto max-h-48 rounded object-contain"
                />
              </div>
            )}
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={!activeChannel || !receiptFile || submitting}
            className="w-full"
          >
            <UploadCloud className="h-4 w-4" />
            {submitting ? "Uploading proof..." : "Submit payment proof"}
          </Button>
        </form>
      </div>
    </section>
  );
}
