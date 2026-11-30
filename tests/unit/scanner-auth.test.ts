import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockCookieGet,
  mockVerifyGateSessionCookie,
  mockEventMaybeSingle,
  mockProfileMaybeSingle,
  mockScannerGrantMaybeSingle,
  mockGatePassMaybeSingle,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockCookieGet: vi.fn(),
  mockVerifyGateSessionCookie: vi.fn(),
  mockEventMaybeSingle: vi.fn(),
  mockProfileMaybeSingle: vi.fn(),
  mockScannerGrantMaybeSingle: vi.fn(),
  mockGatePassMaybeSingle: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mockCookieGet,
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@/lib/server/crypto/gate-pass", () => ({
  GATE_SESSION_COOKIE_NAME: "enrow_gate_session",
  verifyGateSessionCookie: mockVerifyGateSessionCookie,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "events") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: mockEventMaybeSingle }) }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: mockProfileMaybeSingle }) }),
        };
      }
      if (table === "event_scanners") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({ maybeSingle: mockScannerGrantMaybeSingle }),
              }),
            }),
          }),
        };
      }
      if (table === "gate_passes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: mockGatePassMaybeSingle }),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";

describe("Scanner Auth (Host, Event Scanner & Live Gate Pass Revocation)", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const passId = "55555555-5555-4555-8555-555555555555";

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockCookieGet.mockReturnValue(undefined);
  });

  it("rejects revoked or expired Gate Pass cookies immediately on every scan", async () => {
    mockCookieGet.mockReturnValue({ value: "signed-session-cookie" });
    mockVerifyGateSessionCookie.mockReturnValue({
      gatePassId: passId,
      eventId,
      volunteerLabel: "Gate 1 - Maria",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    // 1. Revoked pass
    mockGatePassMaybeSingle.mockResolvedValueOnce({
      data: {
        id: passId,
        event_id: eventId,
        valid_from: new Date(Date.now() - 60_000).toISOString(),
        valid_until: new Date(Date.now() + 3600_000).toISOString(),
        revoked_at: new Date().toISOString(),
      },
    });
    const revokedRes = await authorizeScannerForEvent(eventId);
    expect(revokedRes).toEqual({
      ok: false,
      status: 403,
      reason: "Gate pass has been revoked or expired",
    });

    // 2. Out-of-window expired pass
    mockGatePassMaybeSingle.mockResolvedValueOnce({
      data: {
        id: passId,
        event_id: eventId,
        valid_from: new Date(Date.now() - 7200_000).toISOString(),
        valid_until: new Date(Date.now() - 60_000).toISOString(),
        revoked_at: null,
      },
    });
    const expiredRes = await authorizeScannerForEvent(eventId);
    expect(expiredRes).toEqual({
      ok: false,
      status: 403,
      reason: "Gate pass has been revoked or expired",
    });
  });

  it("blocks cross-event Gate Pass cookies and permits active in-window Gate Passes", async () => {
    mockCookieGet.mockReturnValue({ value: "signed-session-cookie" });
    mockVerifyGateSessionCookie.mockReturnValueOnce({
      gatePassId: passId,
      eventId: "99999999-9999-4999-8999-999999999999",
      volunteerLabel: "Wrong Event Volunteer",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const crossEvent = await authorizeScannerForEvent(eventId);
    expect(crossEvent).toEqual({
      ok: false,
      status: 403,
      reason: "Gate session is invalid or not authorized for this event",
    });

    mockVerifyGateSessionCookie.mockReturnValueOnce({
      gatePassId: passId,
      eventId,
      volunteerLabel: "Gate 1 - Maria",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    mockGatePassMaybeSingle.mockResolvedValueOnce({
      data: {
        id: passId,
        event_id: eventId,
        valid_from: new Date(Date.now() - 60_000).toISOString(),
        valid_until: new Date(Date.now() + 3600_000).toISOString(),
        revoked_at: null,
      },
    });

    const valid = await authorizeScannerForEvent(eventId);
    expect(valid).toEqual({
      ok: true,
      actorUserId: null,
      actorLabel: "Gate 1 - Maria",
      role: "GATE_PASS",
    });
  });

  it("returns 403 for authenticated users who are neither event host nor active event_scanners", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "user@example.com" } },
    });
    mockEventMaybeSingle.mockResolvedValue({
      data: { id: eventId, host_id: "11111111-1111-4111-8111-111111111111" },
    });
    mockScannerGrantMaybeSingle.mockResolvedValue({ data: null });

    const res = await authorizeScannerForEvent(eventId);
    expect(res).toEqual({
      ok: false,
      status: 403,
      reason: "Scanner authorization required",
    });
  });
});
