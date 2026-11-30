import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  afterMock,
  afterPromises,
  rpcMock,
  mockGetUser,
  dispatchIssuedMock,
  dispatchPendingMock,
  dispatchRecoveryMock,
  createTokenMock,
  hasRecentCooldownMock,
  ticketSelectMock,
} = vi.hoisted(() => {
  const afterPromises: Promise<unknown>[] = [];
  return {
    afterPromises,
    afterMock: vi.fn((cb: () => unknown) => {
      afterPromises.push(Promise.resolve(cb()));
    }),
    rpcMock: vi.fn(),
    mockGetUser: vi.fn().mockResolvedValue({ data: { user: null } }),
    dispatchIssuedMock: vi.fn().mockResolvedValue(undefined),
    dispatchPendingMock: vi.fn().mockResolvedValue(undefined),
    dispatchRecoveryMock: vi.fn().mockResolvedValue(undefined),
    createTokenMock: vi.fn().mockResolvedValue("rec-token-abc"),
    hasRecentCooldownMock: vi.fn().mockResolvedValue(false),
    ticketSelectMock: vi.fn(),
  };
});

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: afterMock };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    rpc: rpcMock,
    from: (table: string) => {
      if (table === "events") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: "22222222-2222-4222-8222-222222222222", status: "REGISTRATION_CLOSED" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "tickets") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                not: () => ({
                  limit: () => ({ maybeSingle: ticketSelectMock }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchTicketIssuedEmail: dispatchIssuedMock,
  dispatchPendingApprovalEmail: dispatchPendingMock,
  dispatchRecoveryEmail: dispatchRecoveryMock,
}));

vi.mock("@/lib/server/tickets/status-token", () => ({
  createTicketStatusToken: createTokenMock,
  hasRecentRecoveryToken: hasRecentCooldownMock,
}));

import { POST as recoverPost } from "@/app/api/events/[eventId]/recover/route";
import { POST as registerPost } from "@/app/api/events/[eventId]/register/route";
import { resetRateLimiterForTests } from "@/lib/server/auth/rate-limit";

describe("Guest Registration & Strict Anti-Enumeration Recovery APIs", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const tierId = "33333333-3333-4333-8333-333333333331";

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterForTests();
  });

  it("returns byte-identical neutral HTTP 200 response for CREATED and DUPLICATE_EMAIL without leaking tokens/QRs", async () => {
    const validPayload = {
      tierId,
      attendeeName: "Maria Santos",
      attendeeEmail: "Maria.Santos@Example.COM ",
      attendeeOrg: "Sample Org",
      attendeePhone: "09171234567",
      ra10173Consent: true,
    };

    rpcMock.mockResolvedValueOnce({
      data: {
        outcome: "CREATED",
        ticket_id: "44444444-4444-4444-8444-444444444444",
        ticket_code: "ENR-8F3K-29QW",
        status: "ISSUED",
      },
      error: null,
    });

    const res1 = await registerPost(
      new Request(`http://localhost:3000/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
        body: JSON.stringify(validPayload),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    const body1 = await res1.text();
    expect(res1.status).toBe(200);
    expect(body1).not.toContain("ENR-8F3K-29QW");
    expect(body1).not.toContain("44444444");
    expect(dispatchIssuedMock).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444");

    rpcMock.mockResolvedValueOnce({
      data: {
        outcome: "DUPLICATE_EMAIL",
        existing_ticket_id: "44444444-4444-4444-8444-444444444444",
        existing_status: "ISSUED",
      },
      error: null,
    });

    const res2 = await registerPost(
      new Request(`http://localhost:3000/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ ...validPayload, attendeeEmail: "maria.santos@example.com" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    const body2 = await res2.text();
    expect(res2.status).toBe(200);
    expect(body2).toBe(body1);
    expect(dispatchRecoveryMock).toHaveBeenCalledWith(
      "44444444-4444-4444-8444-444444444444",
      "rec-token-abc",
    );
  });

  it("enforces 2-minute recovery cooldown and works on REGISTRATION_CLOSED events", async () => {
    ticketSelectMock.mockResolvedValue({
      data: { id: "44444444-4444-4444-8444-444444444444" },
      error: null,
    });

    // First call sends recovery email
    hasRecentCooldownMock.mockResolvedValueOnce(false);
    const res1 = await recoverPost(
      new Request(`http://localhost:3000/api/events/${eventId}/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.3" },
        body: JSON.stringify({ attendeeEmail: "maria@example.com" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(res1.status).toBe(200);
    await Promise.all(afterPromises);
    expect(dispatchRecoveryMock).toHaveBeenCalledTimes(1);

    // Second call within 2 mins returns neutral 200 but suppresses duplicate email
    hasRecentCooldownMock.mockResolvedValueOnce(true);
    const res2 = await recoverPost(
      new Request(`http://localhost:3000/api/events/${eventId}/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.4" },
        body: JSON.stringify({ attendeeEmail: "maria@example.com" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(res2.status).toBe(200);
    await Promise.all(afterPromises);
    expect(dispatchRecoveryMock).toHaveBeenCalledTimes(1);
  });

  it("omits logged-in session user_id when registering a different attendee email", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: { id: "11111111-1111-4111-8111-111111111111", email: "organizer@example.com" },
      },
    });
    rpcMock.mockResolvedValueOnce({
      data: {
        outcome: "CREATED",
        ticket_id: "44444444-4444-4444-8444-444444444444",
        ticket_code: "ENR-8F3K-29QW",
        status: "ISSUED",
      },
      error: null,
    });

    await registerPost(
      new Request(`http://localhost:3000/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.5" },
        body: JSON.stringify({
          tierId,
          attendeeName: "Juan Dela Cruz",
          attendeeEmail: "juan@example.com",
          attendeeOrg: "Sample Org",
          attendeePhone: "09171234567",
          ra10173Consent: true,
        }),
      }),
      { params: Promise.resolve({ eventId }) },
    );

    expect(rpcMock).toHaveBeenCalledWith(
      "reserve_ticket_seat",
      expect.objectContaining({
        p_user_id: undefined,
      }),
    );
  });
});
