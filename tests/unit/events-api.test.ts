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

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockUser },
    from: (table: string) => {
      if (table === "events") {
        return {
          insert: () => ({ select: () => ({ single: mockEventsTable.insertSingle }) }),
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: mockEventsTable.selectSingle }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({ single: mockEventsTable.updateSingle }),
              }),
            }),
          }),
        };
      }
      if (table === "ticket_tiers") {
        return {
          insert: () => ({ select: mockTiersTable.insertSelect }),
        };
      }
      return {};
    },
  }),
}));

import { POST as createEventPost } from "@/app/api/events/route";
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
});
