"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

export function TicketRecoveryModal({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/events/${eventId}/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attendeeEmail: email }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Unable to process recovery request.");
        return;
      }
      setResultMsg(
        json.message ??
          "If an active registration matches that email, a recovery link is on its way.",
      );
    } catch {
      setError("Network error while sending recovery link.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setResultMsg(null);
          setError(null);
        }}
        className="enrow-pressable inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
      >
        <KeyRound className="h-4 w-4" />
        Lost your ticket? Resend link
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Recover your event ticket"
      >
        {resultMsg ? (
          <div className="space-y-4">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
              {resultMsg}
            </p>
            <Button variant="secondary" onClick={() => setOpen(false)} className="w-full">
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-muted">
              Enter the email you used to register. If an active ticket exists, we&apos;ll email a 30-minute status link.
            </p>
            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {error}
              </p>
            )}
            <div>
              <label htmlFor="recoveryEmail" className="block text-sm font-medium text-ink">
                Registered email
              </label>
              <input
                id="recoveryEmail"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maria@example.com"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Sending..." : "Send recovery link"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
