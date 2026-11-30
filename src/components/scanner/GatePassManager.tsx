"use client";

import { Copy, KeyRound, ShieldOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { formatSingleTimestamp } from "@/lib/domain/formatters";

export interface GatePassRow {
  id: string;
  label: string;
  valid_from: string;
  valid_until: string;
  revoked_at: string | null;
  created_at: string;
}

function toDatetimeLocalValue(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return iso.slice(0, 16);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function GatePassManager({
  eventId,
  defaultValidFrom,
  defaultValidUntil,
  initialPasses,
}: {
  eventId: string;
  defaultValidFrom: string;
  defaultValidUntil: string;
  initialPasses: GatePassRow[];
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [validFrom, setValidFrom] = useState(() => toDatetimeLocalValue(defaultValidFrom));
  const [validUntil, setValidUntil] = useState(() => toDatetimeLocalValue(defaultValidUntil));
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{
    label: string;
    scanPath: string;
    pin: string;
  } | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "success" | "error" } | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch(`/api/events/${eventId}/gate-passes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          validFrom: new Date(validFrom).toISOString(),
          validUntil: new Date(validUntil).toISOString(),
        }),
      });
      const json = (await res.json()) as {
        label?: string;
        scanPath?: string;
        pin?: string;
        error?: string;
      };
      if (!res.ok || !json.scanPath || !json.pin) {
        setToast({ msg: json.error ?? "Failed to create gate pass", tone: "error" });
        return;
      }
      setRevealed({
        label: json.label ?? label,
        scanPath: json.scanPath,
        pin: json.pin,
      });
      setLabel("");
      setToast({ msg: "Gate pass created. Copy the PIN now—it will not be shown again.", tone: "success" });
      router.refresh();
    } catch {
      setToast({ msg: "Network error while creating gate pass.", tone: "error" });
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(passId: string) {
    try {
      const res = await fetch(`/api/events/${eventId}/gate-passes/${passId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setToast({ msg: "Failed to revoke gate pass", tone: "error" });
        return;
      }
      setToast({ msg: "Gate pass revoked immediately.", tone: "success" });
      router.refresh();
    } catch {
      setToast({ msg: "Network error while revoking gate pass.", tone: "error" });
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-border bg-surface p-6 shadow-xs space-y-4"
      >
        <h2 className="text-lg font-bold text-ink">Generate Gate Pass</h2>
        <p className="text-sm text-muted">
          Issue a revocable time-bound link + 6-digit PIN so volunteers can scan tickets without your organizer password.
        </p>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="gp-label" className="block text-sm font-medium text-ink">
              Gate / Volunteer label
            </label>
            <input
              id="gp-label"
              type="text"
              required
              minLength={2}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Main Entrance"
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="gp-from" className="block text-sm font-medium text-ink">
              Valid from
            </label>
            <input
              id="gp-from"
              type="datetime-local"
              required
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="gp-until" className="block text-sm font-medium text-ink">
              Valid until
            </label>
            <input
              id="gp-until"
              type="datetime-local"
              required
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
        </div>

        <Button type="submit" disabled={creating}>
          <KeyRound className="h-4 w-4" />
          {creating ? "Generating..." : "Create gate pass"}
        </Button>
      </form>

      {revealed && (
        <div className="rounded-2xl border-2 border-blue-600 bg-blue-50 p-6 text-blue-950">
          <p className="text-sm font-bold">
            One-time Gate Pass credentials ({revealed.label})
          </p>
          <p className="mt-1 text-xs text-blue-900">
            Save or send this link and 6-digit PIN to your gate volunteer now. For security, the PIN cannot be viewed again.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-white p-3">
              <p className="text-xs text-muted">Shareable link</p>
              <p className="mt-1 break-all font-mono text-xs font-semibold text-ink">
                {typeof window !== "undefined"
                  ? `${window.location.origin}${revealed.scanPath}`
                  : revealed.scanPath}
              </p>
            </div>
            <div className="rounded-lg bg-white p-3">
              <p className="text-xs text-muted">6-digit PIN</p>
              <p className="mt-1 font-mono text-2xl font-bold tracking-widest text-ink tabular-nums">
                {revealed.pin}
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="mt-4"
            onClick={() => {
              const fullUrl = `${window.location.origin}${revealed.scanPath}`;
              void navigator.clipboard.writeText(
                `EnRow Gate Scanner (${revealed.label})\nLink: ${fullUrl}\nPIN: ${revealed.pin}`,
              );
              setToast({ msg: "Copied link and PIN to clipboard.", tone: "success" });
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy invite message
          </Button>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-surface p-6 shadow-xs">
        <h3 className="text-base font-bold text-ink">Active &amp; past passes</h3>
        <div className="mt-4 space-y-3">
          {initialPasses.length === 0 && (
            <p className="text-sm text-muted">No gate passes created yet.</p>
          )}
          {initialPasses.map((pass) => {
            const revoked = pass.revoked_at !== null;
            return (
              <div
                key={pass.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-ink">{pass.label}</p>
                    <Badge tone={revoked ? "red" : "green"}>
                      {revoked ? "REVOKED" : "ACTIVE WINDOW"}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted tabular-nums">
                    {formatSingleTimestamp(pass.valid_from)} → {formatSingleTimestamp(pass.valid_until)}
                  </p>
                </div>
                {!revoked && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void handleRevoke(pass.id)}
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    Revoke pass
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Toast
        message={toast?.msg ?? null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
