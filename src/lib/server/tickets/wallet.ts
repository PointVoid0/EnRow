import "server-only";
import { mintSignedQrPayload } from "@/lib/server/crypto/ticket-qr";
import {
  listActiveEventPayoutChannels,
  type PublicPayoutChannelInfo,
} from "@/lib/server/payouts/channels";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type TicketStatus = Database["public"]["Enums"]["ticket_status"];
type EventStatus = Database["public"]["Enums"]["event_status"];

export interface WalletTicketItem {
  id: string;
  ticketCode: string;
  status: TicketStatus;
  attendeeName: string;
  attendeeOrg: string;
  tierName: string;
  priceCentavos: number;
  expectedAmountCentavos?: number;
  holdExpiresAt: string | null;
  paymentRefNormalized?: string | null;
  paymentProofUploadedAt?: string | null;
  payoutChannels?: PublicPayoutChannelInfo[];
  checkedInAt: string | null;
  rejectionReason: string | null;
  revocationReason: string | null;
  qrPayload: string | null;
  event: {
    id: string;
    hostId?: string;
    groupId?: string | null;
    slug: string;
    title: string;
    status: EventStatus;
    venueName: string;
    venueAddress: string;
    venueLat: number | null;
    venueLng: number | null;
    timezone: string;
    startsAt: string;
    endsAt: string;
  };
}

interface RawEventJoin {
  id: string;
  host_id?: string;
  group_id?: string | null;
  slug: string;
  title: string;
  status: EventStatus;
  venue_name: string;
  venue_address: string;
  venue_lat: number | null;
  venue_lng: number | null;
  timezone: string;
  starts_at: string;
  ends_at: string;
}

interface RawTierJoin {
  name: string;
  price_centavos: number;
}

interface RawWalletTicketRow {
  id: string;
  ticket_code: string;
  status: TicketStatus;
  attendee_name: string;
  attendee_org: string;
  hold_expires_at: string | null;
  expected_amount_centavos?: number;
  payment_ref_normalized?: string | null;
  payment_proof_uploaded_at?: string | null;
  checked_in_at: string | null;
  rejection_reason: string | null;
  revocation_reason: string | null;
  events: RawEventJoin | RawEventJoin[] | null;
  ticket_tiers: RawTierJoin | RawTierJoin[] | null;
}

const INACTIVE_TICKET_STATUSES = new Set<TicketStatus>([
  "EXPIRED",
  "REJECTED",
  "REVOKED",
  "CHECKED_IN",
]);

const WALLET_SELECT = `
  id,
  ticket_code,
  status,
  attendee_name,
  attendee_org,
  hold_expires_at,
  expected_amount_centavos,
  payment_ref_normalized,
  payment_proof_uploaded_at,
  checked_in_at,
  rejection_reason,
  revocation_reason,
  events!inner (
    id,
    host_id,
    group_id,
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
    name,
    price_centavos
  )
`;

function unwrapSingle<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapWalletRow(row: RawWalletTicketRow): WalletTicketItem | null {
  const evt = unwrapSingle(row.events);
  const tier = unwrapSingle(row.ticket_tiers);
  if (!evt || !tier) return null;

  const canMintQr =
    row.status === "ISSUED" &&
    (evt.status === "PUBLISHED" || evt.status === "REGISTRATION_CLOSED");

  const qrPayload = canMintQr
    ? mintSignedQrPayload({
        eventId: evt.id,
        ticketId: row.id,
        status: row.status,
      })
    : null;

  return {
    id: row.id,
    ticketCode: row.ticket_code,
    status: row.status,
    attendeeName: row.attendee_name,
    attendeeOrg: row.attendee_org,
    tierName: tier.name,
    priceCentavos: tier.price_centavos,
    expectedAmountCentavos: row.expected_amount_centavos ?? tier.price_centavos,
    holdExpiresAt: row.hold_expires_at,
    paymentRefNormalized: row.payment_ref_normalized ?? null,
    paymentProofUploadedAt: row.payment_proof_uploaded_at ?? null,
    payoutChannels: [],
    checkedInAt: row.checked_in_at,
    rejectionReason: row.rejection_reason,
    revocationReason: row.revocation_reason,
    qrPayload,
    event: {
      id: evt.id,
      hostId: evt.host_id,
      groupId: evt.group_id ?? null,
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

export async function getUserWalletTickets(userId: string): Promise<{
  upcoming: WalletTicketItem[];
  past: WalletTicketItem[];
}> {
  const supabase = await createServerSupabaseClient();
  if (typeof supabase.rpc === "function") {
    try {
      await supabase.rpc("link_verified_guest_tickets");
    } catch {
      // Non-blocking best-effort link for matching verified attendee emails.
    }
  }
  const { data, error } = await supabase
    .from("tickets")
    .select(WALLET_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error || !data) {
    return { upcoming: [], past: [] };
  }

  const nowMs = Date.now();
  const upcoming: WalletTicketItem[] = [];
  const past: WalletTicketItem[] = [];

  for (const raw of data as unknown as RawWalletTicketRow[]) {
    const item = mapWalletRow(raw);
    if (!item) continue;

    if (
      item.status === "PENDING_PAYMENT" &&
      item.event.status !== "CANCELLED" &&
      item.event.status !== "COMPLETED"
    ) {
      item.payoutChannels = await listActiveEventPayoutChannels({
        hostId: item.event.hostId ?? "",
        groupId: item.event.groupId ?? null,
      });
    }

    const isUpcoming =
      !INACTIVE_TICKET_STATUSES.has(item.status) &&
      item.event.status !== "COMPLETED" &&
      item.event.status !== "CANCELLED" &&
      new Date(item.event.endsAt).getTime() > nowMs;

    if (isUpcoming) {
      upcoming.push(item);
    } else {
      past.push(item);
    }
  }

  upcoming.sort(
    (a, b) => new Date(a.event.startsAt).getTime() - new Date(b.event.startsAt).getTime(),
  );
  past.sort(
    (a, b) => new Date(b.event.startsAt).getTime() - new Date(a.event.startsAt).getTime(),
  );

  return { upcoming, past };
}

export async function getUserWalletTicketById(
  userId: string,
  ticketId: string,
): Promise<WalletTicketItem | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("tickets")
    .select(WALLET_SELECT)
    .eq("user_id", userId)
    .eq("id", ticketId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const item = mapWalletRow(data as unknown as RawWalletTicketRow);
  if (
    item &&
    item.status === "PENDING_PAYMENT" &&
    item.event.status !== "CANCELLED" &&
    item.event.status !== "COMPLETED"
  ) {
    item.payoutChannels = await listActiveEventPayoutChannels({
      hostId: item.event.hostId ?? "",
      groupId: item.event.groupId ?? null,
    });
  }

  return item;
}
