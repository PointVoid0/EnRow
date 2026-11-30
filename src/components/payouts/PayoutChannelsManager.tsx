"use client";

import { CheckCircle2, ImagePlus, Plus, Power, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatSingleTimestamp } from "@/lib/domain/formatters";
import type { PayoutProvider } from "@/lib/server/payouts/channels";

export interface PayoutChannelItem {
  id: string;
  provider: PayoutProvider;
  label: string;
  account_name: string;
  account_number: string;
  qr_image_url: string;
  is_active: boolean;
  created_at?: string;
}

export interface PayoutAuditItem {
  id: string;
  payout_channel_id: string | null;
  actor_user_id: string;
  action: string;
  previous_snapshot?: unknown;
  new_snapshot?: unknown;
  created_at: string;
}

const PROVIDERS: Array<{ value: PayoutProvider; label: string }> = [
  { value: "GCASH", label: "GCash" },
  { value: "MAYA", label: "Maya" },
  { value: "MARIBANK", label: "MariBank" },
  { value: "GOTYME", label: "GoTyme" },
  { value: "OTHER_EWALLET", label: "Other E-Wallet" },
];

export function PayoutChannelsManager({
  groupId = null,
  canManage = true,
  initialChannels,
  initialAuditLogs,
}: {
  groupId?: string | null;
  canManage?: boolean;
  initialChannels: PayoutChannelItem[];
  initialAuditLogs: PayoutAuditItem[];
}) {
  const [channels, setChannels] = useState<PayoutChannelItem[]>(initialChannels);
  const [auditLogs, setAuditLogs] = useState<PayoutAuditItem[]>(initialAuditLogs);

  const [provider, setProvider] = useState<PayoutProvider>("GCASH");
  const [label, setLabel] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [qrImageUrl, setQrImageUrl] = useState("");
  const [uploadingQr, setUploadingQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function handleQrUpload(file: File | undefined) {
    if (!file) return;
    setFeedback(null);
    setUploadingQr(true);
    try {
      const formData = new FormData();
      formData.append("kind", "payout_qr");
      formData.append("file", file);
      const res = await fetch("/api/uploads/image", { method: "POST", body: formData });
      const json = (await res.json().catch(() => ({}))) as {
        publicUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.publicUrl) {
        setFeedback({ kind: "err", text: json.error ?? "Failed to upload payout QR image." });
        return;
      }
      setQrImageUrl(json.publicUrl);
      setFeedback({ kind: "ok", text: "Payout QR image uploaded." });
    } catch {
      setFeedback({ kind: "err", text: "Network error while uploading QR image." });
    } finally {
      setUploadingQr(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || !qrImageUrl) return;
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/payout-channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          provider,
          label,
          accountName,
          accountNumber,
          qrImageUrl,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        channel?: PayoutChannelItem;
        error?: string;
      };
      if (!res.ok || !json.channel) {
        setFeedback({ kind: "err", text: json.error ?? "Unable to save payout channel." });
        return;
      }

      const created = json.channel;
      setChannels((prev) => [created, ...prev]);
      setAuditLogs((prev) => [
        {
          id: `local-${Date.now()}`,
          payout_channel_id: created.id,
          actor_user_id: "",
          action: "CREATED",
          new_snapshot: { provider: created.provider, label: created.label },
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      setLabel("");
      setAccountName("");
      setAccountNumber("");
      setQrImageUrl("");
      setFeedback({ kind: "ok", text: "Payout channel created." });
    } catch {
      setFeedback({ kind: "err", text: "Network error while creating payout channel." });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(channel: PayoutChannelItem) {
    if (!canManage) return;
    setFeedback(null);
    setBusyId(channel.id);
    try {
      const res = channel.is_active
        ? await fetch(`/api/payout-channels/${channel.id}`, { method: "DELETE" })
        : await fetch(`/api/payout-channels/${channel.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isActive: true }),
          });
      const json = (await res.json().catch(() => ({}))) as {
        channel?: PayoutChannelItem;
        error?: string;
      };
      if (!res.ok || !json.channel) {
        setFeedback({ kind: "err", text: json.error ?? "Unable to update payout channel." });
        return;
      }

      const updated = json.channel;
      setChannels((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setAuditLogs((prev) => [
        {
          id: `local-${Date.now()}`,
          payout_channel_id: updated.id,
          actor_user_id: "",
          action: updated.is_active ? "REACTIVATED" : "DEACTIVATED",
          new_snapshot: { provider: updated.provider, label: updated.label },
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      setFeedback({
        kind: "ok",
        text: updated.is_active ? "Payout channel reactivated." : "Payout channel deactivated.",
      });
    } catch {
      setFeedback({ kind: "err", text: "Network error while updating payout channel." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {!canManage && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              <strong>Owner-only payout controls:</strong> Group Admins can view active e-wallet channels to verify ticket payments, while only the Group Owner can add, edit, or deactivate payout accounts.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6"
        >
          <h2 className="text-base font-bold text-ink">Add PH E-Wallet Payout Channel</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="payout-provider" className="block text-sm font-medium text-ink">
                Provider
              </label>
              <select
                id="payout-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as PayoutProvider)}
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              >
                {PROVIDERS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="payout-label" className="block text-sm font-medium text-ink">
                Channel label
              </label>
              <input
                id="payout-label"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g., Council Official GCash"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="payout-acc-name" className="block text-sm font-medium text-ink">
                Account name
              </label>
              <input
                id="payout-acc-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="e.g., Sample CS Council"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="payout-acc-num" className="block text-sm font-medium text-ink">
                Account number
              </label>
              <input
                id="payout-acc-num"
                type="text"
                required
                minLength={4}
                maxLength={40}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="e.g., 0917 000 0000"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 font-mono text-sm text-ink outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label htmlFor="payout-qr-upload" className="block text-sm font-medium text-ink">
                Payout QR image (PNG/JPG/WEBP)
              </label>
              <div className="mt-1.5 flex items-center gap-3">
                <label
                  htmlFor="payout-qr-upload"
                  className="enrow-pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  <ImagePlus className="h-4 w-4 text-accent" aria-hidden="true" />
                  {uploadingQr ? "Uploading QR..." : qrImageUrl ? "Replace QR" : "Upload QR"}
                </label>
                <input
                  id="payout-qr-upload"
                  aria-label="Payout QR image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => void handleQrUpload(e.target.files?.[0])}
                />
                {qrImageUrl && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    QR ready
                  </span>
                )}
              </div>
            </div>

            {qrImageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrImageUrl}
                alt="Payout QR preview"
                className="h-16 w-16 rounded-lg border border-border bg-white object-contain p-1"
              />
            )}
          </div>

          <Button type="submit" disabled={!qrImageUrl || saving || uploadingQr}>
            <Plus className="h-4 w-4" />
            {saving ? "Saving..." : "Add payout channel"}
          </Button>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-bold text-ink">Configured Channels</h2>
        {channels.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-6 text-sm text-muted">
            No payout channels configured yet. Add an active PH e-wallet channel before publishing paid ticket tiers.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={ch.is_active ? "green" : "neutral"}>
                        {ch.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                      <span className="text-xs font-bold uppercase text-accent">{ch.provider}</span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-ink">{ch.label}</h3>
                    <p className="text-sm text-muted">{ch.account_name}</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-ink tabular-nums">
                      {ch.account_number}
                    </p>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ch.qr_image_url}
                    alt={`${ch.label} QR code`}
                    className="h-20 w-20 shrink-0 rounded-lg border border-border bg-white object-contain p-1"
                  />
                </div>

                {canManage && (
                  <div className="flex justify-end border-t border-border pt-3">
                    <Button
                      size="sm"
                      variant={ch.is_active ? "danger" : "secondary"}
                      disabled={busyId === ch.id}
                      onClick={() => void handleToggleActive(ch)}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {ch.is_active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {canManage && auditLogs.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-ink">Immutable Payout Audit Log</h2>
          <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-xs">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-subtle/60 font-semibold text-muted">
                <tr>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Details</th>
                  <th className="px-4 py-2.5">Timestamp (Asia/Manila)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {auditLogs.map((log) => {
                  const snap = (log.new_snapshot ?? log.previous_snapshot) as
                    | { label?: string; provider?: string }
                    | null
                    | undefined;
                  return (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-ink">{log.action}</td>
                      <td className="px-4 py-2.5 text-muted">
                        {snap?.provider ? `${snap.provider} — ` : ""}
                        {snap?.label ?? log.payout_channel_id ?? "Channel"}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-muted tabular-nums">
                        {formatSingleTimestamp(log.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
