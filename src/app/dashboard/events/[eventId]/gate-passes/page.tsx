import Link from "next/link";
import { notFound } from "next/navigation";

import {
  AccountScannersManager,
  type EventScannerItem,
} from "@/components/scanner/AccountScannersManager";
import { GatePassManager } from "@/components/scanner/GatePassManager";
import { requireEventHost } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface ScannerDbRow {
  id: string;
  user_id: string;
  created_at: string;
  profiles: {
    username: string;
    full_name: string;
    avatar_url: string | null;
  } | null;
}

export default async function EventGatePassesPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const hostAuth = await requireEventHost(eventId);
  if (!hostAuth.ok) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const { data: eventRow } = await supabase
    .from("events")
    .select("id, title, group_id, starts_at, ends_at")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

  const admin = createAdminSupabaseClient();
  const [{ data: passes }, { data: scannerRows }] = await Promise.all([
    supabase
      .from("gate_passes")
      .select("id, label, valid_from, valid_until, revoked_at, created_at")
      .eq("event_id", eventId)
      .order("created_at", { ascending: false }),
    admin
      .from("event_scanners")
      .select(
        "id, user_id, created_at, profiles!event_scanners_user_id_fkey(username, full_name, avatar_url)",
      )
      .eq("event_id", eventId)
      .is("revoked_at", null)
      .order("created_at", { ascending: true }),
  ]);

  const initialScanners: EventScannerItem[] = (
    (scannerRows ?? []) as unknown as ScannerDbRow[]
  ).map((row) => ({
    id: row.id,
    scannerUserId: row.user_id,
    createdAt: row.created_at,
    username: row.profiles?.username ?? "user",
    fullName: row.profiles?.full_name ?? "Scanner",
    avatarUrl: row.profiles?.avatar_url ?? null,
  }));

  const defaultFrom = new Date(
    new Date(eventRow.starts_at).getTime() - 2 * 3_600_000,
  ).toISOString();
  const defaultUntil = new Date(
    new Date(eventRow.ends_at).getTime() + 2 * 3_600_000,
  ).toISOString();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {eventRow.title} — Gate Passes &amp; Scanners
          </h1>
          <p className="mt-1 text-sm text-muted">
            Assign signed-in @username scanners or issue temporary PIN-protected gate links.
          </p>
        </div>
        <Link
          href={`/dashboard/events/${eventId}`}
          className="text-sm font-semibold text-accent hover:underline"
        >
          Back to event
        </Link>
      </div>

      <AccountScannersManager
        eventId={eventId}
        isGroupHosted={Boolean(eventRow.group_id)}
        initialScanners={initialScanners}
      />

      <GatePassManager
        eventId={eventId}
        defaultValidFrom={defaultFrom}
        defaultValidUntil={defaultUntil}
        initialPasses={passes ?? []}
      />
    </div>
  );
}
