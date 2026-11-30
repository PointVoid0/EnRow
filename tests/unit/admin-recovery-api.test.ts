import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  afterMock,
  requireHostMock,
  requireHostForTicketMock,
  dispatchIssuedMock,
  dispatchRejectedMock,
  rpcMock,
  ticketsUpdateMock,
  auditInsertMock,
  ticketsSelectExportMock,
} = vi.hoisted(() => ({
  afterMock: vi.fn((cb: () => unknown) => cb()),
  requireHostMock: vi.fn(),
  requireHostForTicketMock: vi.fn(),
  dispatchIssuedMock: vi.fn().mockResolvedValue(undefined),
  dispatchRejectedMock: vi.fn().mockResolvedValue(undefined),
  rpcMock: vi.fn(),
  ticketsUpdateMock: vi.fn(),
  auditInsertMock: vi.fn().mockResolvedValue({ error: null }),
  ticketsSelectExportMock: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: afterMock };
});

vi.mock("@/lib/server/auth/host-auth", () => ({
  requireEventHost: requireHostMock,
  requireEventHostForTicket: requireHostForTicketMock,
}));

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchTicketIssuedEmail: dispatchIssuedMock,
  dispatchRejectionEmail: dispatchRejectedMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    rpc: rpcMock,
    from: (table: string) => {
      if (table === "tickets") {
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({ maybeSingle: ticketsUpdateMock }),
              }),
              in: () => ({
                select: () => ({ maybeSingle: ticketsUpdateMock }),
              }),
            }),
          }),
          select: () => ({
            eq: () => ({
              order: ticketsSelectExportMock,
            }),
          }),
        };
      }
      if (table === "ticket_audit_logs") {
        return { insert: auditInsertMock };
      }
      return {};
    },
  }),
}));

import { GET as exportCsvGet } from "@/app/api/events/[eventId]/export.csv/route";
import { POST as approvePost } from "@/app/api/tickets/[ticketId]/approve/route";
import { POST as resendPost } from "@/app/api/tickets/[ticketId]/resend/route";
import { POST as undoCheckinPost } from "@/app/api/tickets/[ticketId]/undo-checkin/route";

describe("Admin Gate-Day Recovery & CSV Export APIs", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const ticketId = "44444444-4444-4444-8444-444444444444";
  const hostId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects non-host callers on undo-checkin and export.csv", async () => {
    requireHostForTicketMock.mockResolvedValue({ ok: false, status: 403, error: "Forbidden" });
    requireHostMock.mockResolvedValue({ ok: false, status: 403, error: "Forbidden" });

    const undoRes = await undoCheckinPost(
      new Request(`http://localhost:3000/api/tickets/${ticketId}/undo-checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Accidental scan" }),
      }),
      { params: Promise.resolve({ ticketId }) },
    );
    expect(undoRes.status).toBe(403);

    const csvRes = await exportCsvGet(
      new Request(`http://localhost:3000/api/events/${eventId}/export.csv`),
      { params: Promise.resolve({ eventId }) },
    );
    expect(csvRes.status).toBe(403);
  });

  it("approves PENDING_APPROVAL ticket, writes audit log, and dispatches CID QR email", async () => {
    requireHostForTicketMock.mockResolvedValue({
      ok: true,
      userId: hostId,
      actorLabel: "Alex Rivera",
      eventId,
      eventStatus: "PUBLISHED",
      ticket: { id: ticketId, status: "PENDING_APPROVAL", event_id: eventId },
    });
    ticketsUpdateMock.mockResolvedValue({
      data: { id: ticketId, status: "ISSUED", qr_version: 1 },
      error: null,
    });

    const res = await approvePost(
      new Request(`http://localhost:3000/api/tickets/${ticketId}/approve`, { method: "POST" }),
      { params: Promise.resolve({ ticketId }) },
    );
    expect(res.status).toBe(200);
    expect(auditInsertMock).toHaveBeenCalled();
    expect(dispatchIssuedMock).toHaveBeenCalledWith(ticketId);
  });

  it("blocks approve and resend with 409 when event is CANCELLED or COMPLETED", async () => {
    requireHostForTicketMock.mockResolvedValueOnce({
      ok: true,
      userId: hostId,
      actorLabel: "Alex Rivera",
      eventId,
      eventStatus: "CANCELLED",
      ticket: { id: ticketId, status: "PENDING_APPROVAL", event_id: eventId },
    });

    const approveCancelled = await approvePost(
      new Request(`http://localhost:3000/api/tickets/${ticketId}/approve`, { method: "POST" }),
      { params: Promise.resolve({ ticketId }) },
    );
    expect(approveCancelled.status).toBe(409);
    expect(dispatchIssuedMock).not.toHaveBeenCalled();

    requireHostForTicketMock.mockResolvedValueOnce({
      ok: true,
      userId: hostId,
      actorLabel: "Alex Rivera",
      eventId,
      eventStatus: "COMPLETED",
      ticket: { id: ticketId, status: "ISSUED", event_id: eventId },
    });

    const resendCompleted = await resendPost(
      new Request(`http://localhost:3000/api/tickets/${ticketId}/resend`, { method: "POST" }),
      { params: Promise.resolve({ ticketId }) },
    );
    expect(resendCompleted.status).toBe(409);
    expect(dispatchIssuedMock).not.toHaveBeenCalled();
  });

  it("requires non-empty audit reason on undo-checkin", async () => {
    requireHostForTicketMock.mockResolvedValue({
      ok: true,
      userId: hostId,
      actorLabel: "Alex Rivera",
      eventId,
      eventStatus: "PUBLISHED",
      ticket: { id: ticketId, status: "CHECKED_IN", event_id: eventId },
    });

    const badRes = await undoCheckinPost(
      new Request(`http://localhost:3000/api/tickets/${ticketId}/undo-checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: " " }),
      }),
      { params: Promise.resolve({ ticketId }) },
    );
    expect(badRes.status).toBe(400);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("escapes CSV formula-injection payloads in export.csv", async () => {
    requireHostMock.mockResolvedValue({
      ok: true,
      userId: hostId,
      actorLabel: "Alex Rivera",
      event: { id: eventId, slug: "tech-summit" },
    });
    ticketsSelectExportMock.mockResolvedValue({
      data: [
        {
          ticket_code: "ENR-8F3K-29QW",
          attendee_name: "=SUM(A1:A2)",
          attendee_email: "maria@example.com",
          attendee_org: "Sample Org",
          attendee_phone: "09171234567",
          status: "ISSUED",
          checked_in_at: null,
          checked_in_by_label: null,
          created_at: "2026-11-29T06:00:00Z",
          ticket_tiers: { name: "Student" },
        },
      ],
      error: null,
    });

    const res = await exportCsvGet(
      new Request(`http://localhost:3000/api/events/${eventId}/export.csv`),
      { params: Promise.resolve({ eventId }) },
    );
    const csv = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(csv).toContain(`"'=SUM(A1:A2)"`);
  });
});
