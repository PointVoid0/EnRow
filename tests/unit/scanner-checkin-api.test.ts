import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  authorizeMock,
  rpcMock,
  verifyQrMock,
  ticketLookupByCodeMock,
  scannerLookupOrMock,
  scannerLookupTicketsMock,
  gatePassSelectMock,
  gatePassUpdateMock,
  verifyPinMock,
  signCookieMock,
} = vi.hoisted(() => ({
  authorizeMock: vi.fn(),
  rpcMock: vi.fn(),
  verifyQrMock: vi.fn(),
  ticketLookupByCodeMock: vi.fn(),
  scannerLookupOrMock: vi.fn(),
  scannerLookupTicketsMock: vi.fn(),
  gatePassSelectMock: vi.fn(),
  gatePassUpdateMock: vi.fn().mockResolvedValue({ error: null }),
  verifyPinMock: vi.fn(),
  signCookieMock: vi.fn().mockReturnValue("signed-cookie-value"),
}));

vi.mock("@/lib/server/auth/scanner-auth", () => ({
  authorizeScannerForEvent: authorizeMock,
}));

vi.mock("@/lib/server/crypto/ticket-qr", () => ({
  verifySignedQrPayload: verifyQrMock,
}));

vi.mock("@/lib/server/crypto/gate-pass", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/crypto/gate-pass")>();
  return {
    ...actual,
    verifyGatePin: verifyPinMock,
    signGateSessionCookie: signCookieMock,
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    rpc: rpcMock,
    from: (table: string) => {
      if (table === "tickets") {
        return {
          select: (cols: string) => {
            if (cols.includes("attendee_name")) {
              // scanner-lookup query
              return {
                eq: () => ({
                  or: (clause: string) => {
                    scannerLookupOrMock(clause);
                    return {
                      order: () => ({
                        limit: scannerLookupTicketsMock,
                      }),
                    };
                  },
                }),
              };
            }
            // fallback code lookup
            return {
              eq: () => ({
                eq: () => ({
                  maybeSingle: ticketLookupByCodeMock,
                }),
              }),
            };
          },
        };
      }
      if (table === "gate_passes") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: gatePassSelectMock }),
          }),
          update: () => ({
            eq: gatePassUpdateMock,
          }),
        };
      }
      return {};
    },
  }),
}));

import { POST as unlockGatePassPost } from "@/app/api/gate-passes/unlock/route";
import { GET as scannerLookupGet } from "@/app/api/events/[eventId]/scanner-lookup/route";
import { POST as checkinPost } from "@/app/api/tickets/checkin/route";

describe("Gate Pass Unlock, Anti-BOLA Check-In & Masked Scanner Lookup", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const ticketId = "44444444-4444-4444-8444-444444444444";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthorized or revoked Gate Pass session with 403 on check-in", async () => {
    authorizeMock.mockResolvedValue({
      ok: false,
      status: 403,
      reason: "Gate pass revoked",
    });

    const res = await checkinPost(
      new Request("http://localhost:3000/api/tickets/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "qr",
          activeEventId: eventId,
          qrPayload: `v1.${eventId}.${ticketId}.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`,
        }),
      }),
    );

    expect(res.status).toBe(403);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("returns RED on invalid/wrong-event QR without calling checkin_ticket_atomic", async () => {
    authorizeMock.mockResolvedValue({
      ok: true,
      actorUserId: null,
      actorLabel: "Gate 1 - Maria",
      role: "GATE_PASS",
    });
    verifyQrMock.mockReturnValue({ ok: false, reason: "WRONG_EVENT" });

    const res = await checkinPost(
      new Request("http://localhost:3000/api/tickets/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "qr",
          activeEventId: eventId,
          qrPayload: `v1.99999999-9999-4999-8999-999999999999.${ticketId}.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`,
        }),
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ state: "RED", code: "WRONG_EVENT" });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("trims and uppercases fallback ticketCode before calling checkin_ticket_atomic", async () => {
    authorizeMock.mockResolvedValue({
      ok: true,
      actorUserId: null,
      actorLabel: "Gate 1 - Maria",
      role: "GATE_PASS",
    });
    ticketLookupByCodeMock.mockResolvedValue({
      data: { id: ticketId },
      error: null,
    });
    rpcMock.mockResolvedValue({
      data: {
        state: "GREEN",
        code: "VALID",
        ticket: { id: ticketId, ticket_code: "ENR-8F3K-29QW", attendee_name: "Maria Santos" },
      },
      error: null,
    });

    const res = await checkinPost(
      new Request("http://localhost:3000/api/tickets/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "code",
          activeEventId: eventId,
          ticketCode: "  enr-8f3k-29qw  ",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("checkin_ticket_atomic", {
      p_event_id: eventId,
      p_ticket_id: ticketId,
      p_actor_user_id: null,
      p_actor_label: "Gate 1 - Maria",
      p_method: "ticket_code_fallback",
    });
  });

  it("locks Gate Pass for 15 minutes on the 5th failed PIN attempt", async () => {
    gatePassSelectMock.mockResolvedValue({
      data: {
        id: "55555555-5555-4555-8555-555555555555",
        event_id: eventId,
        pin_hash: "salt:hash",
        valid_from: new Date(Date.now() - 60_000).toISOString(),
        valid_until: new Date(Date.now() + 3600_000).toISOString(),
        revoked_at: null,
        failed_attempts: 4,
        locked_until: null,
      },
      error: null,
    });
    verifyPinMock.mockReturnValue(false);

    const res = await unlockGatePassPost(
      new Request("http://localhost:3000/api/gate-passes/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passToken: "pass-token-with-at-least-16-chars",
          volunteerLabel: "Gate 1 - Maria",
          pin: "999999",
        }),
      }),
    );

    expect(res.status).toBe(429);
    expect(gatePassUpdateMock).toHaveBeenCalled();
  });

  it("omits attendee email, phone, and unmasked ticket code in scanner-lookup", async () => {
    authorizeMock.mockResolvedValue({
      ok: true,
      actorUserId: null,
      actorLabel: "Gate 1 - Maria",
      role: "GATE_PASS",
    });
    scannerLookupTicketsMock.mockResolvedValue({
      data: [
        {
          id: ticketId,
          ticket_code: "ENR-8F3K-29QW",
          attendee_name: "Maria Santos",
          attendee_org: "Sample Org",
          status: "ISSUED",
          checked_in_at: null,
          ticket_tiers: { name: "Student Pass" },
        },
      ],
      error: null,
    });

    const res = await scannerLookupGet(
      new Request(`http://localhost:3000/api/events/${eventId}/scanner-lookup?q=Maria`),
      { params: Promise.resolve({ eventId }) },
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.results[0]).toEqual({
      id: ticketId,
      maskedTicketCode: "ENR-••••-29QW",
      attendeeName: "Maria Santos",
      attendeeOrg: "Sample Org",
      tierName: "Student Pass",
      status: "ISSUED",
      checkedInAt: null,
    });
    expect(JSON.stringify(json)).not.toContain("ENR-8F3K-29QW");
    expect(scannerLookupOrMock).toHaveBeenCalledWith(
      "attendee_name.ilike.%Maria%,attendee_org.ilike.%Maria%",
    );
    expect(scannerLookupOrMock.mock.calls[0]?.[0]).not.toContain("ticket_code.ilike");
  });

  it("strips Postgres LIKE wildcards including underscores from scanner-lookup queries", async () => {
    authorizeMock.mockResolvedValue({
      ok: true,
      actorUserId: null,
      actorLabel: "Gate 1 - Maria",
      role: "GATE_PASS",
    });
    scannerLookupTicketsMock.mockResolvedValue({ data: [], error: null });

    const res = await scannerLookupGet(
      new Request(`http://localhost:3000/api/events/${eventId}/scanner-lookup?q=ENR-____`),
      { params: Promise.resolve({ eventId }) },
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.results).toEqual([]);
    expect(scannerLookupOrMock).toHaveBeenCalledWith(
      "attendee_name.ilike.%ENR-%,attendee_org.ilike.%ENR-%",
    );
  });
});
