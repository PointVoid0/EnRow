"use client";

import { Html5Qrcode } from "html5-qrcode";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Search,
  X,
  XOctagon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { playScannerTone, type ScannerState } from "@/components/scanner/AudioFeedback";
import { formatSingleTimestamp } from "@/lib/domain/formatters";

interface ScanResult {
  state: ScannerState;
  code: string;
  detail?: string;
  ticket?: {
    id: string;
    ticket_code: string;
    attendee_name: string;
    attendee_org: string;
    tier_name: string;
    checked_in_at?: string;
    checked_in_by_label?: string;
  };
}

interface LookupRow {
  id: string;
  maskedTicketCode: string;
  attendeeName: string;
  attendeeOrg: string;
  tierName: string;
  status: string;
  checkedInAt: string | null;
}

const DEBOUNCE_WINDOW_MS = 2500;

function TestQrTriggerSlot({
  renderSlot,
  onTrigger,
}: {
  renderSlot: (trigger: (payload: string) => void) => ReactNode;
  onTrigger: (payload: string) => void;
}) {
  return <div className="mt-2">{renderSlot(onTrigger)}</div>;
}

function formatRedHeadline(code: string): string {
  switch (code) {
    case "SCANNER_UNAUTHORIZED":
      return "SCANNER SESSION EXPIRED OR REVOKED";
    case "WRONG_EVENT":
      return "WRONG EVENT — REJECTED";
    case "EVENT_NOT_OPEN_FOR_CHECKIN":
      return "EVENT CLOSED OR CANCELLED";
    case "NOT_ISSUED":
      return "TICKET NOT ISSUED / VOID";
    case "NETWORK_ERROR":
      return "NETWORK ERROR — RETRY";
    default:
      return "INVALID OR TAMPERED";
  }
}

export function GateScannerClient({
  eventId,
  eventTitle,
  initialCheckedIn,
  totalIssued,
  actorLabel,
  backHref = "/dashboard",
  testOnlySimulateQr,
}: {
  eventId: string;
  eventTitle: string;
  initialCheckedIn: number;
  totalIssued: number;
  actorLabel: string;
  backHref?: string;
  testOnlySimulateQr?: (trigger: (payload: string) => void) => ReactNode;
}) {
  const router = useRouter();
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [checkedInCount, setCheckedInCount] = useState(initialCheckedIn);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [fallbackCode, setFallbackCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupRows, setLookupRows] = useState<LookupRow[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastDecodedRef = useRef<{ payload: string; at: number } | null>(null);
  const inFlightRef = useRef(false);

  const submitCheckin = useCallback(
    async (
      body:
        | { mode: "qr"; activeEventId: string; qrPayload: string }
        | { mode: "code"; activeEventId: string; ticketCode: string },
    ) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setSubmitting(true);

      try {
        const res = await fetch("/api/tickets/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        const json = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) {
          const isAuthFailure = res.status === 401 || res.status === 403;
          const failure: ScanResult = {
            state: "RED",
            code: isAuthFailure ? "SCANNER_UNAUTHORIZED" : (json.error ?? "UNAUTHORIZED"),
            detail: isAuthFailure ? json.error : undefined,
          };
          setScanResult(failure);
          playScannerTone("RED");
          return;
        }

        setScanResult(json);
        playScannerTone(json.state);
        if (json.state === "GREEN") {
          setCheckedInCount((c) => c + 1);
        }
      } catch {
        setScanResult({ state: "RED", code: "NETWORK_ERROR" });
        playScannerTone("RED");
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
      }
    },
    [],
  );

  const handleDecodedQr = useCallback(
    (payload: string) => {
      const trimmed = payload.trim();
      if (!trimmed) return;
      const now = Date.now();
      const prev = lastDecodedRef.current;
      if (prev && prev.payload === trimmed && now - prev.at < DEBOUNCE_WINDOW_MS) {
        return;
      }
      lastDecodedRef.current = { payload: trimmed, at: now };
      void submitCheckin({ mode: "qr", activeEventId: eventId, qrPayload: trimmed });
    },
    [eventId, submitCheckin],
  );

  async function startCamera() {
    if (cameraStarting || cameraActive) return;
    setCameraStarting(true);
    setCameraError(null);
    try {
      const qr = new Html5Qrcode("enrow-qr-reader");
      scannerRef.current = qr;
      await qr.start(
        { facingMode: "environment" },
        { fps: 12, qrbox: { width: 240, height: 240 } },
        (decodedText) => handleDecodedQr(decodedText),
        () => undefined,
      );
      setCameraActive(true);
    } catch {
      scannerRef.current = null;
      setCameraError(
        "Camera permission denied or unavailable. Use the ticket code fallback below.",
      );
      setCameraActive(false);
    } finally {
      setCameraStarting(false);
    }
  }

  async function stopCamera() {
    const qr = scannerRef.current;
    if (qr) {
      try {
        await qr.stop();
        qr.clear();
      } catch {
        // Ignore stop errors when already inactive
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    return () => {
      const qr = scannerRef.current;
      if (qr) {
        qr.stop().catch(() => undefined);
      }
    };
  }, []);

  async function handleFallbackSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = fallbackCode.trim().toUpperCase();
    if (!code) return;
    await submitCheckin({ mode: "code", activeEventId: eventId, ticketCode: code });
  }

  async function runLookup(query: string) {
    setLookupQuery(query);
    setLookupError(null);
    if (query.trim().length < 2) {
      setLookupRows([]);
      return;
    }
    setLookupLoading(true);
    try {
      const res = await fetch(
        `/api/events/${eventId}/scanner-lookup?q=${encodeURIComponent(query.trim())}`,
      );
      if (!res.ok) {
        setLookupError("Unable to search attendees right now.");
        return;
      }
      const json = (await res.json()) as { results: LookupRow[] };
      setLookupRows(json.results ?? []);
    } catch {
      setLookupError("Network error during attendee lookup.");
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleBack() {
    await stopCamera();
    router.push(backHref);
  }

  return (
    <div className="min-h-screen bg-gate-bg text-slate-100">
      <header className="sticky top-0 z-20 border-b border-gate-border bg-gate-surface/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Back"
              className="enrow-pressable inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-gate-border bg-gate-bg px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-white">{eventTitle}</h1>
              <p className="truncate text-xs text-slate-400">Scanner: {actorLabel}</p>
            </div>
          </div>
          <div className="shrink-0 rounded-lg border border-gate-border bg-gate-bg px-3 py-1.5 font-mono text-xs font-bold text-emerald-400 tabular-nums">
            {checkedInCount} / {totalIssued}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        <div className="overflow-hidden rounded-2xl border border-gate-border bg-gate-surface p-3">
          <div className="relative">
            <div
              id="enrow-qr-reader"
              className="min-h-[240px] rounded-xl bg-black/60"
            />
            {!cameraActive && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl text-xs text-slate-400">
                Camera paused — tap Start camera to scan
              </div>
            )}
          </div>

          {cameraError && (
            <p className="mt-2 rounded-lg bg-red-950/70 px-3 py-2 text-xs text-red-200">
              {cameraError}
            </p>
          )}

          <div className="mt-3 flex items-center gap-2">
            {cameraActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="enrow-pressable flex flex-1 items-center justify-center gap-2 rounded-xl border border-gate-border bg-gate-bg px-4 py-3 text-sm font-semibold text-white"
              >
                <CameraOff className="h-4 w-4" />
                Pause camera
              </button>
            ) : (
              <button
                type="button"
                disabled={cameraStarting}
                onClick={startCamera}
                className="enrow-pressable flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
              >
                <Camera className="h-4 w-4" />
                {cameraStarting ? "Starting camera..." : "Start camera"}
              </button>
            )}
          </div>

          {testOnlySimulateQr && (
            <TestQrTriggerSlot renderSlot={testOnlySimulateQr} onTrigger={handleDecodedQr} />
          )}
        </div>

        {/* Instant 0ms 3-State Scan Banner */}
        {scanResult && (
          <div
            role="status"
            aria-live="assertive"
            className={`rounded-2xl border-2 p-4 ${
              scanResult.state === "GREEN"
                ? "border-emerald-500 bg-emerald-950/90 text-emerald-50"
                : scanResult.state === "YELLOW"
                  ? "border-amber-400 bg-amber-950/90 text-amber-50"
                  : "border-red-500 bg-red-950/90 text-red-50"
            }`}
          >
            <div className="flex items-start gap-3">
              {scanResult.state === "GREEN" ? (
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-emerald-400" />
              ) : scanResult.state === "YELLOW" ? (
                <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-amber-300" />
              ) : (
                <XOctagon className="mt-0.5 h-7 w-7 shrink-0 text-red-400" />
              )}

              <div className="min-w-0 flex-1">
                <p className="text-base font-extrabold tracking-tight">
                  {scanResult.state === "GREEN"
                    ? "VALID — CHECKED IN"
                    : scanResult.state === "YELLOW"
                      ? "ALREADY CHECKED IN"
                      : formatRedHeadline(scanResult.code)}
                </p>

                {scanResult.ticket ? (
                  <div className="mt-1.5 space-y-0.5 text-sm">
                    <p className="font-bold">{scanResult.ticket.attendee_name}</p>
                    <p className="text-xs opacity-90">
                      {scanResult.ticket.tier_name}
                      {scanResult.ticket.attendee_org
                        ? ` · ${scanResult.ticket.attendee_org}`
                        : ""}
                    </p>
                    {scanResult.state === "YELLOW" && scanResult.ticket.checked_in_at && (
                      <p className="mt-1 font-mono text-xs text-amber-200 tabular-nums">
                        First scanned: {formatSingleTimestamp(scanResult.ticket.checked_in_at)}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    {scanResult.detail ?? scanResult.code}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Cracked / Dim Screen Fallback Code Entry */}
        <form
          onSubmit={handleFallbackSubmit}
          className="rounded-2xl border border-gate-border bg-gate-surface p-4"
        >
          <label
            htmlFor="fallbackCode"
            className="block text-xs font-semibold text-slate-300"
          >
            Fallback ticket code (for cracked or dim screens)
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="fallbackCode"
              type="text"
              value={fallbackCode}
              onChange={(e) => setFallbackCode(e.target.value)}
              placeholder="ENR-8F3K-29QW"
              className="flex-1 rounded-xl border border-gate-border bg-gate-bg px-3.5 py-2.5 font-mono text-sm uppercase text-white placeholder:text-slate-500 outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={submitting}
              className="enrow-pressable rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-white disabled:opacity-50"
            >
              Verify code
            </button>
          </div>
        </form>

        <button
          type="button"
          onClick={() => setLookupOpen(true)}
          className="enrow-pressable flex items-center justify-center gap-2 rounded-xl border border-gate-border bg-gate-surface px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800"
        >
          <Search className="h-4 w-4" />
          Attendee lookup (read-only)
        </button>
      </main>

      {lookupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Read-only attendee lookup"
        >
          <div className="enrow-drawer-panel w-full max-w-md rounded-2xl border border-gate-border bg-gate-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Attendee lookup</h2>
              <button
                type="button"
                onClick={() => setLookupOpen(false)}
                aria-label="Close lookup"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Read-only verification. Ask the attendee for their full ticket code or contact the Event Host for manual override.
            </p>
            <input
              type="search"
              value={lookupQuery}
              onChange={(e) => void runLookup(e.target.value)}
              placeholder="Search name or org..."
              className="mt-3 w-full rounded-xl border border-gate-border bg-gate-bg px-3.5 py-2.5 text-sm text-white outline-none focus:border-accent"
            />
            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
              {lookupLoading && <p className="text-xs text-slate-400">Searching...</p>}
              {lookupError && <p className="text-xs text-red-300">{lookupError}</p>}
              {!lookupLoading && !lookupError && lookupQuery.trim().length >= 2 && lookupRows.length === 0 && (
                <p className="text-xs text-slate-400">No matching attendees found.</p>
              )}
              {lookupRows.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-xl border border-gate-border bg-gate-bg p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-white">{row.attendeeName}</p>
                    <p className="text-slate-400">
                      {row.tierName}
                      {row.attendeeOrg ? ` · ${row.attendeeOrg}` : ""}
                    </p>
                    <p className="mt-0.5 font-mono text-slate-400">{row.maskedTicketCode}</p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      row.status === "CHECKED_IN"
                        ? "bg-emerald-950 text-emerald-300"
                        : row.status === "ISSUED"
                          ? "bg-blue-950 text-blue-300"
                          : "bg-red-950 text-red-300"
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
