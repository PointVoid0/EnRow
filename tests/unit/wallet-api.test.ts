// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockTicketsOrder = vi.fn();
const mockTicketMaybeSingle = vi.fn();

const mockFrom = vi.fn(() => ({
  select: vi.fn(() => ({
    eq: vi.fn((col: string) => {
      if (col === "user_id") {
        return {
          order: mockTicketsOrder,
          eq: vi.fn(() => ({
            maybeSingle: mockTicketMaybeSingle,
          })),
        };
      }
      return { maybeSingle: mockTicketMaybeSingle };
    }),
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
  })),
}));

vi.mock("@/lib/server/crypto/ticket-qr", () => ({
  mintSignedQrPayload: vi.fn(
    ({ eventId, ticketId }: { eventId: string; ticketId: string }) =>
      `v1.${eventId}.${ticketId}.mocked_hmac_sig_0123456789abcdef012345678`,
  ),
}));

vi.mock("@/lib/server/payouts/channels", () => ({
  listActiveEventPayoutChannels: vi.fn().mockResolvedValue([
    {
      id: "66666666-6666-4666-8666-666666666661",
      provider: "GCASH",
      label: "Sample CS Council",
      accountName: "Sample CS Council",
      accountNumber: "0917 000 0000",
      qrImageUrl: "/demo/mock-ewallet-qr.png",
    },
  ]),
}));

import { GET as getWalletTickets } from "@/app/api/wallet/tickets/route";
import { GET as getWalletTicketById } from "@/app/api/wallet/tickets/[ticketId]/route";
import { getUserWalletTickets } from "@/lib/server/tickets/wallet";

const EVT_FUTURE_1 = "11111111-1111-4111-8111-111111111111";
const EVT_FUTURE_2 = "22222222-2222-4222-8222-222222222222";
const EVT_CANCELLED = "33333333-3333-4333-8333-333333333333";
const EVT_COMPLETED = "44444444-4444-4444-8444-444444444444";

describe("Phase 2A Home Ticket Wallet service & APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-maria" } } });
    mockTicketsOrder.mockResolvedValue({ data: [], error: null });
    mockTicketMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it("rejects unauthenticated GET /api/wallet/tickets and GET /api/wallet/tickets/[ticketId] with 401", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const listRes = await getWalletTickets();
    expect(listRes.status).toBe(401);

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const detailRes = await getWalletTicketById(
      new Request("http://localhost/api/wallet/tickets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
      { params: Promise.resolve({ ticketId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) },
    );
    expect(detailRes.status).toBe(401);
  });

  it("partitions tickets into sorted upcoming/past and enforces strict ISSUED-only QR minting gate", async () => {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    mockTicketsOrder.mockResolvedValueOnce({
      data: [
        {
          id: "aaaa0001-0000-4000-8000-000000000001",
          ticket_code: "ENR-AAA1-0001",
          status: "PENDING_PAYMENT",
          attendee_name: "Maria Santos",
          attendee_org: "UP Diliman",
          hold_expires_at: new Date(now + 20 * 60 * 1000).toISOString(),
          checked_in_at: null,
          rejection_reason: null,
          revocation_reason: null,
          events: {
            id: EVT_FUTURE_2,
            slug: "later-event",
            title: "Later Event",
            status: "PUBLISHED",
            venue_name: "Hall B",
            venue_address: "Quezon City",
            venue_lat: 14.65,
            venue_lng: 121.06,
            timezone: "Asia/Manila",
            starts_at: new Date(now + 5 * day).toISOString(),
            ends_at: new Date(now + 5 * day + 2 * hour).toISOString(),
          },
          ticket_tiers: { name: "VIP", price_centavos: 50000 },
        },
        {
          id: "aaaa0002-0000-4000-8000-000000000002",
          ticket_code: "ENR-AAA2-0002",
          status: "ISSUED",
          attendee_name: "Maria Santos",
          attendee_org: "UP Diliman",
          hold_expires_at: null,
          checked_in_at: null,
          rejection_reason: null,
          revocation_reason: null,
          events: {
            id: EVT_FUTURE_1,
            slug: "sooner-event",
            title: "Sooner Event",
            status: "REGISTRATION_CLOSED",
            venue_name: "Hall A",
            venue_address: "Makati",
            venue_lat: null,
            venue_lng: null,
            timezone: "Asia/Manila",
            starts_at: new Date(now + 1 * day).toISOString(),
            ends_at: new Date(now + 1 * day + 2 * hour).toISOString(),
          },
          ticket_tiers: { name: "General Admission", price_centavos: 0 },
        },
        {
          id: "aaaa0003-0000-4000-8000-000000000003",
          ticket_code: "ENR-AAA3-0003",
          status: "ISSUED",
          attendee_name: "Maria Santos",
          attendee_org: "UP Diliman",
          hold_expires_at: null,
          checked_in_at: null,
          rejection_reason: null,
          revocation_reason: null,
          events: {
            id: EVT_CANCELLED,
            slug: "cancelled-event",
            title: "Cancelled Event",
            status: "CANCELLED",
            venue_name: "Hall C",
            venue_address: "Taguig",
            venue_lat: null,
            venue_lng: null,
            timezone: "Asia/Manila",
            starts_at: new Date(now + 2 * day).toISOString(),
            ends_at: new Date(now + 2 * day + 2 * hour).toISOString(),
          },
          ticket_tiers: { name: "GA", price_centavos: 0 },
        },
        {
          id: "aaaa0004-0000-4000-8000-000000000004",
          ticket_code: "ENR-AAA4-0004",
          status: "CHECKED_IN",
          attendee_name: "Maria Santos",
          attendee_org: "UP Diliman",
          hold_expires_at: null,
          checked_in_at: new Date(now - 10 * day).toISOString(),
          rejection_reason: null,
          revocation_reason: null,
          events: {
            id: EVT_COMPLETED,
            slug: "old-hackathon",
            title: "Old Hackathon",
            status: "COMPLETED",
            venue_name: "BGC",
            venue_address: "Taguig",
            venue_lat: null,
            venue_lng: null,
            timezone: "Asia/Manila",
            starts_at: new Date(now - 10 * day).toISOString(),
            ends_at: new Date(now - 10 * day + 4 * hour).toISOString(),
          },
          ticket_tiers: { name: "Participant", price_centavos: 0 },
        },
        {
          id: "aaaa0005-0000-4000-8000-000000000005",
          ticket_code: "ENR-AAA5-0005",
          status: "REVOKED",
          attendee_name: "Maria Santos",
          attendee_org: "UP Diliman",
          hold_expires_at: null,
          checked_in_at: null,
          rejection_reason: null,
          revocation_reason: "Refund requested",
          events: {
            id: EVT_FUTURE_2,
            slug: "later-event",
            title: "Later Event",
            status: "PUBLISHED",
            venue_name: "Hall B",
            venue_address: "Quezon City",
            venue_lat: null,
            venue_lng: null,
            timezone: "Asia/Manila",
            starts_at: new Date(now + 5 * day).toISOString(),
            ends_at: new Date(now + 5 * day + 2 * hour).toISOString(),
          },
          ticket_tiers: { name: "VIP", price_centavos: 50000 },
        },
      ],
      error: null,
    });

    const wallet = await getUserWalletTickets("user-maria");

    // Upcoming sorted startsAt ASC: Sooner Event (+1d ISSUED) then Later Event (+5d PENDING_PAYMENT)
    expect(wallet.upcoming.map((t) => t.ticketCode)).toEqual([
      "ENR-AAA2-0002",
      "ENR-AAA1-0001",
    ]);
    // Issued active ticket gets QR; pending payment gets null QR + snapshotted amount + active payout channels
    expect(wallet.upcoming[0]?.qrPayload).toContain("v1.");
    expect(wallet.upcoming[1]?.qrPayload).toBeNull();
    expect(wallet.upcoming[1]?.expectedAmountCentavos).toBe(50000);
    expect(wallet.upcoming[1]?.payoutChannels).toHaveLength(1);

    // Past sorted startsAt DESC: Later REVOKED (+5d), Cancelled (+2d), Old Completed (-10d)
    expect(wallet.past.map((t) => t.ticketCode)).toEqual([
      "ENR-AAA5-0005",
      "ENR-AAA3-0003",
      "ENR-AAA4-0004",
    ]);
    // None of past/cancelled/revoked/checked-in tickets get QR payloads
    expect(wallet.past.every((t) => t.qrPayload === null)).toBe(true);
  });

  it("returns 404 on GET /api/wallet/tickets/[ticketId] when ticket is missing or unowned (Anti-BOLA)", async () => {
    mockTicketMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const res = await getWalletTicketById(
      new Request("http://localhost/api/wallet/tickets/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
      { params: Promise.resolve({ ticketId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }) },
    );
    expect(res.status).toBe(404);
  });
});
