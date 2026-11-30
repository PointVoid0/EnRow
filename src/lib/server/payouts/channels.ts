import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";

export type PayoutProvider = Database["public"]["Enums"]["payout_provider"];

export interface PublicPayoutChannelInfo {
  id: string;
  provider: PayoutProvider;
  label: string;
  accountName: string;
  accountNumber: string;
  qrImageUrl: string;
}

export interface PayoutScope {
  hostId: string;
  groupId: string | null;
}

type AdminClient = ReturnType<typeof createAdminSupabaseClient>;

export async function listActiveEventPayoutChannels(
  scope: PayoutScope,
  adminClient?: AdminClient,
): Promise<PublicPayoutChannelInfo[]> {
  const admin = adminClient ?? createAdminSupabaseClient();

  let query = admin
    .from("payout_channels")
    .select("id, provider, label, account_name, account_number, qr_image_url")
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (scope.groupId) {
    query = query.eq("group_id", scope.groupId);
  } else {
    query = query.eq("owner_user_id", scope.hostId).is("group_id", null);
  }

  const { data, error } = await query;
  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    id: row.id,
    provider: row.provider,
    label: row.label,
    accountName: row.account_name,
    accountNumber: row.account_number,
    qrImageUrl: row.qr_image_url,
  }));
}

export async function hasActivePayoutChannel(
  scope: PayoutScope,
  adminClient?: AdminClient,
): Promise<boolean> {
  const channels = await listActiveEventPayoutChannels(scope, adminClient);
  return channels.length > 0;
}

export async function eventHasPaidTiers(
  eventId: string,
  adminClient?: AdminClient,
): Promise<boolean> {
  const admin = adminClient ?? createAdminSupabaseClient();
  const { data, error } = await admin
    .from("ticket_tiers")
    .select("id")
    .eq("event_id", eventId)
    .gt("price_centavos", 0)
    .eq("is_active", true)
    .limit(1);

  if (error || !data) {
    return false;
  }

  return data.length > 0;
}

export async function hasLivePaidEventsOrHolds(
  scope: PayoutScope,
  adminClient?: AdminClient,
): Promise<boolean> {
  const admin = adminClient ?? createAdminSupabaseClient();

  let eventsQuery = admin
    .from("events")
    .select("id, status")
    .in("status", ["PUBLISHED", "REGISTRATION_CLOSED"]);

  if (scope.groupId) {
    eventsQuery = eventsQuery.eq("group_id", scope.groupId);
  } else {
    eventsQuery = eventsQuery.eq("host_id", scope.hostId).is("group_id", null);
  }

  const { data: events, error: eventsErr } = await eventsQuery;
  if (eventsErr || !events || events.length === 0) {
    return false;
  }

  const publishedIds = events.filter((e) => e.status === "PUBLISHED").map((e) => e.id);
  if (publishedIds.length > 0) {
    const { data: paidTiers } = await admin
      .from("ticket_tiers")
      .select("id")
      .in("event_id", publishedIds)
      .gt("price_centavos", 0)
      .eq("is_active", true)
      .limit(1);

    if (paidTiers && paidTiers.length > 0) {
      return true;
    }
  }

  const allLiveIds = events.map((e) => e.id);
  const nowIso = new Date().toISOString();
  const { data: activeHolds } = await admin
    .from("tickets")
    .select("id")
    .in("event_id", allLiveIds)
    .or(`status.eq.PENDING_VERIFICATION,and(status.eq.PENDING_PAYMENT,hold_expires_at.gt.${nowIso})`)
    .limit(1);

  return Boolean(activeHolds && activeHolds.length > 0);
}

export async function recordPayoutAudit(
  params: {
    payoutChannelId: string;
    ownerUserId: string | null;
    groupId: string | null;
    actorUserId: string;
    action: "CREATED" | "UPDATED" | "DEACTIVATED" | "REACTIVATED";
    previousSnapshot?: Json | null;
    newSnapshot?: Json | null;
  },
  adminClient?: AdminClient,
): Promise<void> {
  const admin = adminClient ?? createAdminSupabaseClient();
  const { error } = await admin.from("payout_audit_logs").insert({
    payout_channel_id: params.payoutChannelId,
    owner_user_id: params.ownerUserId,
    group_id: params.groupId,
    actor_user_id: params.actorUserId,
    action: params.action,
    previous_snapshot: params.previousSnapshot ?? null,
    new_snapshot: params.newSnapshot ?? null,
  });

  if (error) {
    console.error("Failed to record payout audit log:", error.message);
  }
}

export async function requirePayoutOwnerScope(
  userId: string,
  groupId: string | null,
  adminClient?: AdminClient,
): Promise<
  | { ok: true; ownerUserId: string | null; groupId: string | null }
  | { ok: false; status: 403; error: string }
> {
  if (!groupId) {
    return { ok: true, ownerUserId: userId, groupId: null };
  }

  const admin = adminClient ?? createAdminSupabaseClient();
  const { data: member } = await admin
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!member || member.role !== "OWNER") {
    return {
      ok: false,
      status: 403,
      error: "Only the Group Owner can configure or edit payout channels",
    };
  }

  return { ok: true, ownerUserId: null, groupId };
}
