"use client";

import { Download, Mail, Receipt, RotateCcw, ShieldX, UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import {
  formatPesoFromCentavos,
  formatSingleTimestamp,
} from "@/lib/domain/formatters";

export interface AttendeeRow {
  id: string;
  ticketCode: string;
  attendeeName: string;
  attendeeEmail: string;
  attendeeOrg: string;
  attendeePhone: string;
  tierName: string;
  status: string;
  emailStatus: string;
  checkedInAt: string | null;
  expectedAmountCentavos?: number;
  paymentRefNormalized?: string | null;
  paymentProofUploadedAt?: string | null;
  paymentProofPurgedAt?: string | null;
}

interface VerifyProofPayload {
  expectedAmountCentavos: number;
  paymentRefNormalized: string | null;
  paymentProofUploadedAt: string | null;
  paymentProofPurgedAt: string | null;
  payoutChannel?: {
    id: string;
    provider: string;
    label: string;
    accountName: string;
    accountNumber: string;
  } | null;
  signedUrl: string | null;
}

type AuditModalState =
  | { kind: "manual-checkin" | "undo-checkin" | "revoke"; ticket: AttendeeRow }
  | null;

export function AttendeeCommandCenter({
  eventId,
  attendees,
}: {
  eventId: string;
  attendees: AttendeeRow[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [auditModal, setAuditModal] = useState<AuditModalState>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "success" | "error" } | null>(null);
  const [verifyTicket, setVerifyTicket] = useState<AttendeeRow | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyData, setVerifyData] = useState<VerifyProofPayload | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const verifyReqSeq = useRef(0);

  const counts = useMemo(() => {
    const issued = attendees.filter((a) => a.status === "ISSUED" || a.status === "CHECKED_IN").length;
    const checkedIn = attendees.filter((a) => a.status === "CHECKED_IN").length;
    const pending = attendees.filter(
      (a) => a.status === "PENDING_APPROVAL" || a.status === "PENDING_VERIFICATION",
    ).length;
    return { issued, checkedIn, pending };
  }, [attendees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendees.filter((row) => {
      if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.attendeeName.toLowerCase().includes(q) ||
        row.attendeeEmail.toLowerCase().includes(q) ||
        row.ticketCode.toLowerCase().includes(q) ||
        row.attendeeOrg.toLowerCase().includes(q)
      );
    });
  }, [attendees, search, statusFilter]);

  async function openVerifyModal(row: AttendeeRow) {
    const seq = ++verifyReqSeq.current;
    setVerifyTicket(row);
    setVerifyLoading(true);
    setVerifyError(null);
    setVerifyData(null);
    setRejectReason("");
    try {
      const res = await fetch(`/api/tickets/${row.id}/payment-proof-url`);
      const json = (await res.json().catch(() => ({}))) as VerifyProofPayload & {
        error?: string;
      };
      if (seq !== verifyReqSeq.current) return;
      if (!res.ok) {
        setVerifyError(json.error ?? "Failed to load payment proof.");
        return;
      }
      setVerifyData(json);
    } catch {
      if (seq !== verifyReqSeq.current) return;
      setVerifyError("Network error while loading payment receipt.");
    } finally {
      if (seq === verifyReqSeq.current) {
        setVerifyLoading(false);
      }
    }
  }

  async function callTicketEndpoint(
    ticketId: string,
    action: string,
    body?: Record<string, unknown>,
    successMsg = "Updated.",
  ) {
    setBusyId(ticketId);
    try {
      const res = await fetch(`/api/tickets/${ticketId}/${action}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setToast({ msg: json.error ?? "Action failed", tone: "error" });
        return false;
      }
      setToast({ msg: successMsg, tone: "success" });
      router.refresh();
      return true;
    } catch {
      setToast({ msg: "Network error — please try again.", tone: "error" });
      return false;
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Total issued</p>
          <p className="mt-1 font-mono text-2xl font-bold text-ink tabular-nums">
            {counts.issued}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Checked in</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {counts.checkedIn}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">Pending review</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {counts.pending}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, org, or ENR-XXXX..."
            className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter ticket status"
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          >
            <option value="ALL">All statuses</option>
            <option value="PENDING_PAYMENT">Pending payment</option>
            <option value="PENDING_VERIFICATION">Pending verification</option>
            <option value="PENDING_APPROVAL">Pending approval</option>
            <option value="ISSUED">Issued</option>
            <option value="CHECKED_IN">Checked in</option>
            <option value="EXPIRED">Expired</option>
            <option value="REJECTED">Rejected</option>
            <option value="REVOKED">Revoked</option>
          </select>
        </div>

        <a
          href={`/api/events/${eventId}/export.csv`}
          className="enrow-pressable inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-subtle"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </a>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-xs">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-border bg-subtle/60 text-xs font-semibold text-muted">
            <tr>
              <th className="px-4 py-3">Attendee</th>
              <th className="px-4 py-3">Code &amp; Tier</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted">
                  No matching attendees found.
                </td>
              </tr>
            )}
            {filtered.map((row) => (
              <tr key={row.id} className="hover:bg-subtle/30">
                <td className="px-4 py-3">
                  <p className="font-semibold text-ink">{row.attendeeName}</p>
                  <p className="text-xs text-muted">{row.attendeeEmail}</p>
                  {row.attendeeOrg && (
                    <p className="text-xs text-muted">{row.attendeeOrg}</p>
                  )}
                </td>
                <td className="px-4 py-3">
                  <p className="font-mono text-xs font-bold text-ink tabular-nums">
                    {row.ticketCode}
                  </p>
                  <p className="text-xs text-muted">
                    {row.tierName}
                    {(row.expectedAmountCentavos ?? 0) > 0
                      ? ` · ${formatPesoFromCentavos(row.expectedAmountCentavos ?? 0)}`
                      : ""}
                  </p>
                  {row.paymentRefNormalized && (
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
                      Ref: {row.paymentRefNormalized}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      row.status === "CHECKED_IN" || row.status === "ISSUED"
                        ? "green"
                        : row.status === "PENDING_APPROVAL" ||
                            row.status === "PENDING_VERIFICATION" ||
                            row.status === "PENDING_PAYMENT"
                          ? "amber"
                          : "red"
                    }
                  >
                    {row.status.replace(/_/g, " ")}
                  </Badge>
                  {row.checkedInAt && (
                    <p className="mt-1 font-mono text-[11px] text-muted tabular-nums">
                      {formatSingleTimestamp(row.checkedInAt)}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      row.emailStatus === "SENT"
                        ? "blue"
                        : row.emailStatus === "FAILED"
                          ? "red"
                          : "neutral"
                    }
                  >
                    {row.emailStatus}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {row.status === "PENDING_VERIFICATION" && (
                      <Button
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => void openVerifyModal(row)}
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        Verify Receipt
                      </Button>
                    )}

                    {row.status === "PENDING_APPROVAL" && (
                      <>
                        <Button
                          size="sm"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void callTicketEndpoint(
                              row.id,
                              "approve",
                              undefined,
                              "Approved and queued QR email.",
                            )
                          }
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void callTicketEndpoint(
                              row.id,
                              "reject",
                              {},
                              "Registration rejected and seat released.",
                            )
                          }
                        >
                          Reject
                        </Button>
                      </>
                    )}

                    {row.status === "ISSUED" && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void callTicketEndpoint(
                              row.id,
                              "resend",
                              undefined,
                              "Queued ticket email resend.",
                            )
                          }
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Resend
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setReason("");
                            setAuditModal({ kind: "manual-checkin", ticket: row });
                          }}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Manual check-in
                        </Button>
                      </>
                    )}

                    {row.status === "CHECKED_IN" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setReason("");
                          setAuditModal({ kind: "undo-checkin", ticket: row });
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Undo check-in
                      </Button>
                    )}

                    {(row.status === "ISSUED" || row.status === "CHECKED_IN") && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setReason("");
                          setAuditModal({ kind: "revoke", ticket: row });
                        }}
                      >
                        <ShieldX className="h-3.5 w-3.5" />
                        Revoke
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={auditModal !== null}
        onClose={() => setAuditModal(null)}
        title={
          auditModal?.kind === "manual-checkin"
            ? "Manual check-in override"
            : auditModal?.kind === "undo-checkin"
              ? "Undo check-in"
              : "Revoke ticket"
        }
      >
        {auditModal && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await callTicketEndpoint(
                auditModal.ticket.id,
                auditModal.kind,
                { reason },
                "Audit action completed.",
              );
              if (ok) setAuditModal(null);
            }}
            className="space-y-4"
          >
            <p className="text-sm text-muted">
              Attendee: <strong className="text-ink">{auditModal.ticket.attendeeName}</strong> (
              <span className="font-mono">{auditModal.ticket.ticketCode}</span>)
            </p>
            <div>
              <label htmlFor="audit-reason" className="block text-sm font-medium text-ink">
                Audit reason (required)
              </label>
              <input
                id="audit-reason"
                type="text"
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Phone battery dead, verified valid government ID"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAuditModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={auditModal.kind === "revoke" ? "danger" : "primary"}
                disabled={busyId === auditModal.ticket.id}
              >
                Confirm
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={verifyTicket !== null}
        onClose={() => setVerifyTicket(null)}
        title="Verify E-Wallet Payment Receipt"
      >
        {verifyTicket && (
          <div className="space-y-4">
            {verifyLoading && (
              <p className="text-sm text-muted">Loading signed payment receipt...</p>
            )}

            {verifyError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {verifyError}
              </div>
            )}

            {!verifyLoading && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-3 rounded-xl border border-border bg-subtle/40 p-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Expected Ticket Price
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-ink tabular-nums">
                      {formatPesoFromCentavos(
                        verifyData?.expectedAmountCentavos ??
                          verifyTicket.expectedAmountCentavos ??
                          0,
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Normalized Reference
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
                      {verifyData?.paymentRefNormalized ??
                        verifyTicket.paymentRefNormalized ??
                        "—"}
                    </p>
                  </div>

                  {verifyData?.payoutChannel && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Target Payout Channel
                      </p>
                      <p className="mt-0.5 text-xs font-semibold text-ink">
                        {verifyData.payoutChannel.provider} — {verifyData.payoutChannel.label}
                      </p>
                      <p className="font-mono text-[11px] text-muted tabular-nums">
                        {verifyData.payoutChannel.accountName} ({verifyData.payoutChannel.accountNumber})
                      </p>
                    </div>
                  )}

                  <div className="text-xs text-muted">
                    <p className="font-semibold text-ink">{verifyTicket.attendeeName}</p>
                    <p>{verifyTicket.tierName}</p>
                    <p className="font-mono">{verifyTicket.ticketCode}</p>
                  </div>

                  <div>
                    <label htmlFor="verify-reject-reason" className="block text-xs font-medium text-ink">
                      Reject reason (optional)
                    </label>
                    <input
                      id="verify-reject-reason"
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g., Underpaid amount or invalid reference"
                      className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                  </div>
                </div>

                <div className="flex min-h-[200px] items-center justify-center rounded-xl border border-border bg-subtle/30 p-3">
                  {verifyData?.signedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={verifyData.signedUrl}
                      alt="Payment receipt screenshot"
                      className="max-h-72 rounded object-contain"
                    />
                  ) : (
                    <p className="text-center text-xs text-muted">
                      {verifyData?.paymentProofPurgedAt
                        ? "Receipt was purged under retention policy."
                        : "Receipt image unavailable."}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={() => setVerifyTicket(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={verifyLoading || busyId === verifyTicket.id}
                onClick={async () => {
                  const ok = await callTicketEndpoint(
                    verifyTicket.id,
                    "reject",
                    rejectReason.trim() ? { reason: rejectReason.trim() } : {},
                    "Payment rejected and seat released.",
                  );
                  if (ok) setVerifyTicket(null);
                }}
              >
                Reject &amp; release seat
              </Button>
              <Button
                disabled={verifyLoading || Boolean(verifyError) || busyId === verifyTicket.id}
                onClick={async () => {
                  const ok = await callTicketEndpoint(
                    verifyTicket.id,
                    "approve",
                    undefined,
                    "Payment verified and QR email queued.",
                  );
                  if (ok) setVerifyTicket(null);
                }}
              >
                Approve &amp; issue QR
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Toast
        message={toast?.msg ?? null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
