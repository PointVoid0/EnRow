import "server-only";
import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env.server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { hashOpaqueToken } from "@/lib/server/crypto/gate-pass";
import { mintSignedQrPayload, type TicketStatus } from "@/lib/server/crypto/ticket-qr";

export type TokenPurpose = "CONFIRMATION" | "RECOVERY";

export async function createTicketStatusToken(
  ticketId: string,
  purpose: TokenPurpose,
): Promise<string> {
  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = hashOpaqueToken(rawToken);
  const ttlMs =
    purpose === "CONFIRMATION" ? 7 * 24 * 60 * 60 * 1000 : 30 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  const admin = createAdminSupabaseClient();
  const { error } = await admin.from("ticket_recovery_tokens").insert({
    ticket_id: ticketId,
    token_hash: tokenHash,
    purpose,
    expires_at: expiresAt,
  });

  if (error) {
    throw new Error(`Failed to persist status token: ${error.message}`);
  }

  return rawToken;
}

export async function hasRecentRecoveryToken(
  ticketId: string,
  cooldownMs = 2 * 60 * 1000,
): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  const cutoff = new Date(Date.now() - cooldownMs).toISOString();
  const { data, error } = await admin
    .from("ticket_recovery_tokens")
    .select("id")
    .eq("ticket_id", ticketId)
    .eq("purpose", "RECOVERY")
    .gte("created_at", cutoff)
    .limit(1);

  if (error) {
    throw new Error(`Failed to check recovery cooldown: ${error.message}`);
  }

  return (data?.length ?? 0) > 0;
}

export interface ResolvedTicketStatus {
  ticketId: string;
  ticketCode: string;
  status: TicketStatus;
  attendeeName: string;
  attendeeOrg: string;
  tierName: string;
  qrPayload: string | null;
  checkedInAt: string | null;
  rejectionReason: string | null;
  revocationReason: string | null;
  event: {
    id: string;
    slug: string;
    title: string;
    status: string;
    venueName: string;
    venueAddress: string;
    venueLat: number | null;
    venueLng: number | null;
    timezone: string;
    startsAt: string;
    endsAt: string;
  };
}

export async function resolveTicketStatusToken(
  rawToken: string,
): Promise<ResolvedTicketStatus | null> {
  const tokenHash = hashOpaqueToken(rawToken.trim());
  const admin = createAdminSupabaseClient();

  const { data: tokenRow, error: tokenErr } = await admin
    .from("ticket_recovery_tokens")
    .select("ticket_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (tokenErr || !tokenRow) {
    return null;
  }

  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    return null;
  }

  const { data: ticket, error: ticketErr } = await admin
    .from("tickets")
    .select(
      `
      id,
      ticket_code,
      status,
      attendee_name,
      attendee_org,
      checked_in_at,
      rejection_reason,
      revocation_reason,
      event_id,
      tier_id,
      events!inner (
        id,
        slug,
        title,
        status,
        venue_name,
        venue_address,
        venue_lat,
        venue_lng,
        timezone,
        starts_at,
        ends_at
      ),
      ticket_tiers!inner (
        name
      )
    `,
    )
    .eq("id", tokenRow.ticket_id)
    .maybeSingle();

  if (ticketErr || !ticket) {
    return null;
  }

  const evt = Array.isArray(ticket.events) ? ticket.events[0] : ticket.events;
  const tier = Array.isArray(ticket.ticket_tiers)
    ? ticket.ticket_tiers[0]
    : ticket.ticket_tiers;

  if (!evt || !tier) {
    return null;
  }

  const canDisplayQr = ticket.status === "ISSUED" && evt.status !== "CANCELLED";
  const qrPayload = canDisplayQr
    ? mintSignedQrPayload({
        eventId: evt.id,
        ticketId: ticket.id,
        status: ticket.status,
      })
    : null;

  return {
    ticketId: ticket.id,
    ticketCode: ticket.ticket_code,
    status: ticket.status,
    attendeeName: ticket.attendee_name,
    attendeeOrg: ticket.attendee_org,
    tierName: tier.name,
    qrPayload,
    checkedInAt: ticket.checked_in_at,
    rejectionReason: ticket.rejection_reason,
    revocationReason: ticket.revocation_reason,
    event: {
      id: evt.id,
      slug: evt.slug,
      title: evt.title,
      status: evt.status,
      venueName: evt.venue_name,
      venueAddress: evt.venue_address,
      venueLat: evt.venue_lat,
      venueLng: evt.venue_lng,
      timezone: evt.timezone,
      startsAt: evt.starts_at,
      endsAt: evt.ends_at,
    },
  };
}

export function buildTicketStatusUrl(rawToken: string): string {
  const { NEXT_PUBLIC_APP_URL } = getServerEnv();
  return `${NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/tickets/status/${encodeURIComponent(rawToken)}`;
}
