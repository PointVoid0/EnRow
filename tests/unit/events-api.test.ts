import { beforeEach, describe, expect, it, vi } from "vitest";

const { afterMock, dispatchBulkMock, mockUser, mockEventsTable, mockTiersTable } = vi.hoisted(() => ({
  afterMock: vi.fn((cb: () => unknown) => cb()),
  dispatchBulkMock: vi.fn().mockResolvedValue(undefined),
  mockUser: vi.fn(),
  mockEventsTable: {
    insertSingle: vi.fn(),
    selectSingle: vi.fn(),
    updateSingle: vi.fn(),
  },
  mockTiersTable: {
    insertSelect: vi.fn(),
  },
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: afterMock,
  };
});

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchBulkEventNotice: dispatchBulkMock,
}));

const { mockHasActivePayout } = vi.hoisted(() => ({
  mockHasActivePayout: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/server/payouts/channels", () => ({
  hasActivePayoutChannel: mockHasActivePayout,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockUser },
    from: (table: string) => {
      if (table === "events") {
        return {
          insert: () => ({ select: () => ({ single: mockEventsTable.insertSingle }) }),
          select: () => ({
            eq: () => ({ maybeSingle: mockEventsTable.selectSingle }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({ single: mockEventsTable.updateSingle }),
            }),
          }),
        };
      }
      if (table === "ticket_tiers") {
        return {
          insert: () => ({ select: mockTiersTable.insertSelect }),
          update: () => ({
            eq: () => ({
              eq: vi.fn().mockResolvedValue({ error: null }),
            }),
          }),
          select: () => ({
            eq: () => ({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
              gt: () => ({
                eq: () => ({
                  limit: vi.fn().mockResolvedValue({ data: [{ id: "tier-paid" }], error: null }),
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

import { POST as createEventPost } from "@/app/api/events/route";
import { PATCH as patchEvent } from "@/app/api/events/[eventId]/route";
import { POST as transitionEventPost } from "@/app/api/events/[eventId]/transition/route";

describe("Event Management & Lifecycle APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated event creation with 401", async () => {
    mockUser.mockResolvedValue({ data: { user: null }, error: null });
    const req = new Request("http://localhost:3000/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const res = await createEventPost(req);
    expect(res.status).toBe(401);
  });

  it("rejects invalid lifecycle transition CANCELLED -> PUBLISHED with 400", async () => {
    mockUser.mockResolvedValue({ data: { user: { id: "11111111-1111-4111-8111-111111111111" } } });
    mockEventsTable.selectSingle.mockResolvedValue({
      data: { id: "22222222-2222-4222-8222-222222222222", status: "CANCELLED", host_id: "11111111-1111-4111-8111-111111111111" },
      error: null,
    });

    const req = new Request("http://localhost:3000/api/events/22222222-2222-4222-8222-222222222222/transition", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toStatus: "PUBLISHED" }),
    });

    const res = await transitionEventPost(req, {
      params: Promise.resolve({ eventId: "22222222-2222-4222-8222-222222222222" }),
    });
    expect(res.status).toBe(400);
    expect(dispatchBulkMock).not.toHaveBeenCalled();
  });

  it("triggers bulk cancel notification for PUBLISHED -> CANCELLED but NOT for DRAFT -> CANCELLED", async () => {
    const eventId = "22222222-2222-4222-8222-222222222222";
    const hostId = "11111111-1111-4111-8111-111111111111";
    mockUser.mockResolvedValue({ data: { user: { id: hostId } } });

    // DRAFT -> CANCELLED
    mockEventsTable.selectSingle.mockResolvedValueOnce({
      data: { id: eventId, status: "DRAFT", host_id: hostId },
      error: null,
    });
    mockEventsTable.updateSingle.mockResolvedValueOnce({
      data: { id: eventId, status: "CANCELLED", host_id: hostId },
      error: null,
    });
    const draftRes = await transitionEventPost(
      new Request(`http://localhost:3000/api/events/${eventId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus: "CANCELLED" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(draftRes.status).toBe(200);
    expect(dispatchBulkMock).not.toHaveBeenCalled();

    // PUBLISHED -> CANCELLED
    mockEventsTable.selectSingle.mockResolvedValueOnce({
      data: { id: eventId, status: "PUBLISHED", host_id: hostId },
      error: null,
    });
    mockEventsTable.updateSingle.mockResolvedValueOnce({
      data: { id: eventId, status: "CANCELLED", host_id: hostId },
      error: null,
    });
    const pubRes = await transitionEventPost(
      new Request(`http://localhost:3000/api/events/${eventId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus: "CANCELLED" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(pubRes.status).toBe(200);
    expect(dispatchBulkMock).toHaveBeenCalledWith(eventId, "CANCELLED");
  });

  it("suppresses false RESCHEDULED notices when timestamp seconds/offset formatting differs within the same minute", async () => {
    const eventId = "22222222-2222-4222-8222-222222222222";
    const hostId = "11111111-1111-4111-8111-111111111111";
    mockUser.mockResolvedValue({ data: { user: { id: hostId } } });

    mockEventsTable.selectSingle.mockResolvedValueOnce({
      data: {
        id: eventId,
        host_id: hostId,
        status: "PUBLISHED",
        venue_name: "Bulwagang Rizal Hall",
        starts_at: "2027-01-15T01:00:12.456+00:00",
        ends_at: "2027-01-15T04:00:45.789+00:00",
      },
      error: null,
    });
    mockEventsTable.updateSingle.mockResolvedValueOnce({
      data: {
        id: eventId,
        host_id: hostId,
        status: "PUBLISHED",
        venue_name: "Bulwagang Rizal Hall",
        starts_at: "2027-01-15T01:00:00.000Z",
        ends_at: "2027-01-15T04:00:00.000Z",
      },
      error: null,
    });

    const unchangedRes = await patchEvent(
      new Request(`http://localhost:3000/api/events/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueName: " Bulwagang Rizal Hall ",
          startsAt: "2027-01-15T01:00:00.000Z",
          endsAt: "2027-01-15T04:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(unchangedRes.status).toBe(200);
    expect(dispatchBulkMock).not.toHaveBeenCalled();

    // Actual shift >= 1 minute MUST trigger RESCHEDULED
    mockEventsTable.selectSingle.mockResolvedValueOnce({
      data: {
        id: eventId,
        host_id: hostId,
        status: "PUBLISHED",
        venue_name: "Bulwagang Rizal Hall",
        starts_at: "2027-01-15T01:00:00.000Z",
        ends_at: "2027-01-15T04:00:00.000Z",
      },
      error: null,
    });
    mockEventsTable.updateSingle.mockResolvedValueOnce({
      data: {
        id: eventId,
        host_id: hostId,
        status: "PUBLISHED",
        venue_name: "Bulwagang Rizal Hall",
        starts_at: "2027-01-15T02:00:00.000Z",
        ends_at: "2027-01-15T04:00:00.000Z",
      },
      error: null,
    });

    const shiftedRes = await patchEvent(
      new Request(`http://localhost:3000/api/events/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startsAt: "2027-01-15T02:00:00.000Z",
          endsAt: "2027-01-15T04:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ eventId }) },
    );
    expect(shiftedRes.status).toBe(200);
    expect(dispatchBulkMock).toHaveBeenCalledWith(eventId, "RESCHEDULED");
  });

  it("blocks publishing a paid event without an active payout channel (400)", async () => {
    const eventId = "22222222-2222-4222-8222-222222222222";
    const hostId = "11111111-1111-4111-8111-111111111111";
    mockUser.mockResolvedValue({ data: { user: { id: hostId } } });
    mockHasActivePayout.mockResolvedValueOnce(false);
    mockEventsTable.selectSingle.mockResolvedValueOnce({
      data: { id: eventId, status: "DRAFT", host_id: hostId, group_id: null },
      error: null,
    });

    const res = await transitionEventPost(
      new Request(`http://localhost:3000/api/events/${eventId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus: "PUBLISHED" }),
      }),
      { params: Promise.resolve({ eventId }) },
    );

    expect(res.status).toBe(400);
  });
});
