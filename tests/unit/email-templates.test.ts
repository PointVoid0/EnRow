import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendEmailMock, mintQrMock, ticketRowMock } = vi.hoisted(() => ({
  sendEmailMock: vi.fn().mockResolvedValue({ messageId: "msg-test-1" }),
  mintQrMock: vi.fn().mockReturnValue("v1.evt.tkt.sig"),
  ticketRowMock: vi.fn(),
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
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: ticketRowMock,
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  }),
}));

vi.mock("@/lib/server/email/mailer", () => ({
  sendEmail: sendEmailMock,
}));

vi.mock("@/lib/server/crypto/ticket-qr", () => ({
  mintSignedQrPayload: mintQrMock,
}));

import { dispatchTicketIssuedEmail } from "@/lib/server/email/dispatch";
import {
  renderEventNoticeEmail,
  renderPaymentHoldEmail,
  renderPendingApprovalEmail,
  renderRecoveryLinkEmail,
  renderRejectedEmail,
  renderTicketIssuedEmail,
} from "@/lib/server/email/templates";

describe("Async Email Templates & Inline CID QR Rules", () => {
  beforeEach(() => {
    sendEmailMock.mockClear();
    mintQrMock.mockClear();
    ticketRowMock.mockReset();
  });

  const baseEvent = {
    title: "Metro Campus Tech Summit 2026",
    startsAt: "2026-11-29T06:00:00Z",
    endsAt: "2026-11-29T09:00:00Z",
    timezone: "Asia/Manila",
    venueName: "Bulwagang Rizal Hall",
    venueLat: 14.6538,
    venueLng: 121.0685,
  };

  it("renders Ticket Issued email with cid:ticket-qr, Asia/Manila time, OSM link, fallback code, and ZERO base64 data URIs", () => {
    const email = renderTicketIssuedEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      tierName: "Student Pass",
      ticketCode: "ENR-8F3K-29QW",
      statusUrl: "http://localhost:3000/tickets/status/tok123",
    });

    expect(email.html).toContain('src="cid:ticket-qr"');
    expect(email.html).not.toContain("data:image/png;base64");
    expect(email.html).toContain("Asia/Manila");
    expect(email.html).toContain("ENR-8F3K-29QW");
    expect(email.html).toContain(
      "https://www.openstreetmap.org/?mlat=14.6538&amp;mlon=121.0685",
    );
    expect(email.html).toContain("http://localhost:3000/tickets/status/tok123");
  });

  it("renders Pending Approval, Rejected, Recovery Link, and Event Notice emails without QR markup", () => {
    const pending = renderPendingApprovalEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      tierName: "Student Pass",
      statusUrl: "http://localhost:3000/tickets/status/tok123",
    });
    expect(pending.html).not.toContain("cid:ticket-qr");
    expect(pending.html).toContain("is reserved while the organizer reviews");

    const rejected = renderRejectedEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      reason: "Event restricted to department members",
    });
    expect(rejected.html).toContain("Event restricted to department members");
    expect(rejected.html).not.toContain("cid:ticket-qr");

    const recovery = renderRecoveryLinkEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      recoveryUrl: "http://localhost:3000/tickets/status/rec123",
    });
    expect(recovery.html).toContain("http://localhost:3000/tickets/status/rec123");
    expect(recovery.html).not.toContain("cid:ticket-qr");

    const notice = renderEventNoticeEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      kind: "CANCELLED",
    });
    expect(notice.subject).toContain("Cancelled");
    expect(notice.html).not.toContain("cid:ticket-qr");
  });

  it("refuses to mint QR or send Ticket Issued email when status is PENDING_APPROVAL", async () => {
    ticketRowMock.mockResolvedValue({
      data: {
        id: "44444444-4444-4444-8444-444444444444",
        ticket_code: "ENR-8F3K-29QW",
        status: "PENDING_APPROVAL",
        attendee_name: "Maria Santos",
        attendee_email: "maria@example.com",
        rejection_reason: null,
        events: baseEvent,
        ticket_tiers: { name: "Student Pass" },
      },
      error: null,
    });

    await dispatchTicketIssuedEmail("44444444-4444-4444-8444-444444444444");
    expect(mintQrMock).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("renders Payment Hold email with Peso price, Asia/Manila expiry, e-wallet channels, status URL, and ZERO QR images", () => {
    const email = renderPaymentHoldEmail({
      event: baseEvent,
      attendeeName: "Maria Santos",
      tierName: "Workshop Pass",
      expectedAmountCentavos: 25000,
      holdExpiresAt: "2026-11-29T06:20:00Z",
      statusUrl: "http://localhost:3000/tickets/status/paytok123",
      payoutChannels: [
        {
          id: "66666666-6666-4666-8666-666666666661",
          provider: "GCASH",
          label: "Sample CS Council",
          accountName: "Sample CS Council",
          accountNumber: "0917 000 0000",
          qrImageUrl: "/demo/mock-ewallet-qr.png",
        },
      ],
    });

    expect(email.html).toContain("₱250");
    expect(email.html).toContain("Asia/Manila");
    expect(email.html).toContain("Sample CS Council");
    expect(email.html).toContain("0917 000 0000");
    expect(email.html).toContain("http://localhost:3000/tickets/status/paytok123");
    expect(email.html).not.toContain("cid:ticket-qr");
    expect(email.html).not.toContain("data:image/png;base64");
  });
});
