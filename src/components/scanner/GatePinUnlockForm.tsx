"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";

export function GatePinUnlockForm({
  passToken,
  eventTitle,
  gateLabel,
}: {
  passToken: string;
  eventTitle: string;
  gateLabel: string;
}) {
  const router = useRouter();
  const [volunteerLabel, setVolunteerLabel] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/gate-passes/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passToken,
          volunteerLabel,
          pin,
        }),
      });
      const json = (await res.json()) as { eventId?: string; error?: string };
      if (!res.ok || !json.eventId) {
        setError(json.error ?? "Unable to unlock scanner.");
        return;
      }
      router.push(`/scanner/${json.eventId}`);
      router.refresh();
    } catch {
      setError("Network error while unlocking gate pass.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-gate-border bg-gate-surface p-7 text-slate-100 shadow-xl">
      <div className="flex items-center gap-2 text-sm font-bold text-blue-400">
        <KeyRound className="h-4 w-4" />
        EnRow Gate Scanner
      </div>
      <h1 className="mt-3 text-2xl font-bold text-white">{eventTitle}</h1>
      <p className="mt-1 text-sm text-slate-400">Gate Pass: {gateLabel}</p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-800 bg-red-950/70 px-3.5 py-2.5 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="volunteerLabel" className="block text-sm font-medium text-slate-200">
            Your name or station
          </label>
          <input
            id="volunteerLabel"
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={volunteerLabel}
            onChange={(e) => setVolunteerLabel(e.target.value)}
            placeholder="Gate 1 - Maria"
            className="mt-1.5 w-full rounded-lg border border-gate-border bg-gate-bg px-3.5 py-2.5 text-sm text-white outline-none focus:border-accent"
          />
        </div>

        <div>
          <label htmlFor="pin" className="block text-sm font-medium text-slate-200">
            6-digit Gate PIN
          </label>
          <input
            id="pin"
            type="password"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••••"
            className="mt-1.5 w-full rounded-lg border border-gate-border bg-gate-bg px-3.5 py-2.5 font-mono text-lg tracking-widest text-white tabular-nums outline-none focus:border-accent"
          />
        </div>

        <Button type="submit" size="lg" disabled={loading} className="w-full">
          {loading ? "Unlocking..." : "Unlock scanner"}
        </Button>
      </form>
    </div>
  );
}
