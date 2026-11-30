"use client";

import { ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";

export interface EventScannerItem {
  id: string;
  scannerUserId: string;
  createdAt: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
}

export function AccountScannersManager({
  eventId,
  isGroupHosted,
  initialScanners,
}: {
  eventId: string;
  isGroupHosted: boolean;
  initialScanners: EventScannerItem[];
}) {
  const [scanners, setScanners] = useState<EventScannerItem[]>(initialScanners);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmed = username.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/events/${eventId}/scanners`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        scanner?: EventScannerItem;
        error?: string;
      };
      if (!response.ok || !payload.ok || !payload.scanner) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to assign scanner." });
        return;
      }
      setScanners((prev) => [...prev, payload.scanner!]);
      setUsername("");
      setFeedback({ kind: "ok", text: `@${payload.scanner.username} assigned as gate scanner.` });
    } catch {
      setFeedback({ kind: "err", text: "Network error while assigning scanner." });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(scannerUserId: string) {
    setFeedback(null);
    setRemovingId(scannerUserId);
    try {
      const response = await fetch(`/api/events/${eventId}/scanners/${scannerUserId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setFeedback({ kind: "err", text: payload.error ?? "Unable to remove scanner." });
        return;
      }
      setScanners((prev) => prev.filter((item) => item.scannerUserId !== scannerUserId));
      setFeedback({ kind: "ok", text: "Scanner access revoked." });
    } catch {
      setFeedback({ kind: "err", text: "Network error while removing scanner." });
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <UserPlus className="h-4 w-4 text-accent" aria-hidden="true" />
            Assigned @username Scanners
          </h2>
          <p className="mt-1 text-xs text-muted">
            Grant signed-in EnRow accounts direct gate scanner access for this event.
          </p>
        </div>
      </div>

      {isGroupHosted && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950">
          <ShieldCheck className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Group Staff members can already scan tickets for this event with their EnRow account.
          </span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={`mt-4 rounded-xl border px-4 py-3 text-xs ${
            feedback.kind === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleAssign} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="scanner-username-input" className="sr-only">
            Scanner username
          </label>
          <input
            id="scanner-username-input"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@jamie_cruz"
            className="min-h-[42px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2 font-mono text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="enrow-pressable inline-flex min-h-[42px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? "Assigning..." : "Assign Scanner"}
        </button>
      </form>

      {scanners.length === 0 ? (
        <p className="mt-4 text-xs text-muted">No individual @username scanners assigned yet.</p>
      ) : (
        <div className="mt-4 divide-y divide-border">
          {scanners.map((scanner) => (
            <div
              key={scanner.id}
              className="flex items-center justify-between gap-3 py-3 text-sm"
            >
              <div>
                <p className="font-semibold text-ink">{scanner.fullName}</p>
                <p className="font-mono text-xs text-muted">@{scanner.username}</p>
              </div>
              <button
                type="button"
                aria-label={`Remove scanner ${scanner.username}`}
                disabled={removingId === scanner.scannerUserId}
                onClick={() => void handleRemove(scanner.scannerUserId)}
                className="enrow-pressable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
