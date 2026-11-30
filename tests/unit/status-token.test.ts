import { beforeEach, describe, expect, it, vi } from "vitest";

const { tokenSelectMock, ticketSelectMock, recentRecoveryLimitMock } = vi.hoisted(() => ({
  tokenSelectMock: vi.fn(),
  ticketSelectMock: vi.fn(),
  recentRecoveryLimitMock: vi.fn(),
}));

vi.mock("@/lib/env.server", () => ({
  getServerEnv: () => ({
    NEXT_PUBLIC_APP_NAME: "EnRow",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    TICKET_HMAC_SECRET_V1: "hmac-secret-key-with-at-least-32-characters",
    GATE_SESSION_SECRET: "gate-session-secret-with-at-least-32-chars",
    EMAIL_TRANSPORT: "smtp",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: 54325,
    EMAIL_FROM: "EnRow <tickets@enrow.local>",
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "ticket_recovery_tokens") {
        return {
          select: (cols: string) => {
            if (cols === "id") {
              return {
                eq: () => ({
                  eq: () => ({
                    gte: () => ({ limit: recentRecoveryLimitMock }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({ maybeSingle: tokenSelectMock }),
            };
          },
        };
      }
      if (table === "tickets") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: ticketSelectMock }),
          }),
        };
      }
      return {};
    },
  }),
}));

import {
  hasRecentRecoveryToken,
  resolveTicketStatusToken,
} from "@/lib/server/tickets/status-token";

describe("Ticket Status Tokens & Strict ISSUED QR Gating", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const ticketId = "44444444-4444-4444-8444-444444444444";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null for expired status tokens", async () => {
    tokenSelectMock.mockResolvedValue({
      data: {
        ticket_id: ticketId,
        expires_at: new Date(Date.now() - 60_000).toISOString(),
      },
      error: null,
    });

    const resolved = await resolveTicketStatusToken("expired-token");
    expect(resolved).toBeNull();
    expect(ticketSelectMock).not.toHaveBeenCalled();
  });

  it("omits signed QR payload when ticket is not ISSUED or event is CANCELLED", async () => {
    tokenSelectMock.mockResolvedValue({
      data: {
        ticket_id: ticketId,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
      error: null,
    });

    // 1. PENDING_APPROVAL -> no QR
    ticketSelectMock.mockResolvedValueOnce({
      data: {
        id: ticketId,
        ticket_code: "ENR-8F3K-29QW",
        status: "PENDING_APPROVAL",
        attendee_name: "Maria Santos",
        attendee_org: "Sample Org",
        checked_in_at: null,
        rejection_reason: null,
        revocation_reason: null,
        events: {
          id: eventId,
          slug: "campus-tech-summit-2026",
          title: "Summit",
          status: "PUBLISHED",
          venue_name: "Hall",
          venue_address: "QC",
          venue_lat: 14.65,
          venue_lng: 121.06,
          timezone: "Asia/Manila",
          starts_at: "2026-12-06T09:00:00Z",
          ends_at: "2026-12-06T12:00:00Z",
        },
        ticket_tiers: { name: "Student" },
      },
      error: null,
    });
    const pendingRes = await resolveTicketStatusToken("valid-token");
    expect(pendingRes?.qrPayload).toBeNull();

    // 2. ISSUED ticket on CANCELLED event -> no QR
    ticketSelectMock.mockResolvedValueOnce({
      data: {
        id: ticketId,
        ticket_code: "ENR-8F3K-29QW",
        status: "ISSUED",
        attendee_name: "Maria Santos",
        attendee_org: "Sample Org",
        checked_in_at: null,
        rejection_reason: null,
        revocation_reason: null,
        events: {
          id: eventId,
          slug: "campus-tech-summit-2026",
          title: "Summit",
          status: "CANCELLED",
          venue_name: "Hall",
          venue_address: "QC",
          venue_lat: 14.65,
          venue_lng: 121.06,
          timezone: "Asia/Manila",
          starts_at: "2026-12-06T09:00:00Z",
          ends_at: "2026-12-06T12:00:00Z",
        },
        ticket_tiers: { name: "Student" },
      },
      error: null,
    });
    const cancelledRes = await resolveTicketStatusToken("valid-token");
    expect(cancelledRes?.qrPayload).toBeNull();

    // 3. ISSUED ticket on PUBLISHED event -> signed v1 QR
    ticketSelectMock.mockResolvedValueOnce({
      data: {
        id: ticketId,
        ticket_code: "ENR-8F3K-29QW",
        status: "ISSUED",
        attendee_name: "Maria Santos",
        attendee_org: "Sample Org",
        checked_in_at: null,
        rejection_reason: null,
        revocation_reason: null,
        events: {
          id: eventId,
          slug: "campus-tech-summit-2026",
          title: "Summit",
          status: "PUBLISHED",
          venue_name: "Hall",
          venue_address: "QC",
          venue_lat: 14.65,
          venue_lng: 121.06,
          timezone: "Asia/Manila",
          starts_at: "2026-12-06T09:00:00Z",
          ends_at: "2026-12-06T12:00:00Z",
        },
        ticket_tiers: { name: "Student" },
      },
      error: null,
    });
    const issuedRes = await resolveTicketStatusToken("valid-token");
    expect(issuedRes?.qrPayload).toMatch(new RegExp(`^v1\\.${eventId}\\.${ticketId}\\.[A-Za-z0-9_-]{43}$`));
  });

  it("reports whether a recent recovery token exists within the cooldown window", async () => {
    recentRecoveryLimitMock.mockResolvedValueOnce({ data: [{ id: "tok-1" }], error: null });
    expect(await hasRecentRecoveryToken(ticketId)).toBe(true);

    recentRecoveryLimitMock.mockResolvedValueOnce({ data: [], error: null });
    expect(await hasRecentRecoveryToken(ticketId)).toBe(false);
  });
});
