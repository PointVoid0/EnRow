import { beforeEach, describe, expect, it, vi } from "vitest";

const { resendSendMock } = vi.hoisted(() => ({
  resendSendMock: vi.fn().mockResolvedValue({ data: { id: "resend-msg-1" }, error: null }),
}));

vi.mock("resend", () => ({
  Resend: vi.fn(function () {
    return {
      emails: {
        send: resendSendMock,
      },
    };
  }),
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
    EMAIL_TRANSPORT: "resend",
    RESEND_API_KEY: "re_test_123456",
    EMAIL_FROM: "EnRow <tickets@enrow.local>",
  }),
}));

import { sendEmail } from "@/lib/server/email/mailer";

describe("Production Resend Mailer Transport", () => {
  beforeEach(() => {
    resendSendMock.mockClear();
  });

  it("maps inline QR attachments to Resend inlineContentId and contentType", async () => {
    const qrBuf = Buffer.from([137, 80, 78, 71]);
    await sendEmail({
      to: "maria@example.com",
      subject: "Your Ticket",
      html: '<img src="cid:ticket-qr" />',
      text: "Your ticket",
      attachments: [
        {
          filename: "enrow-ticket-qr.png",
          content: qrBuf,
          contentId: "ticket-qr",
          contentType: "image/png",
        },
      ],
    });

    expect(resendSendMock).toHaveBeenCalledTimes(1);
    const payload = resendSendMock.mock.calls[0]![0] as {
      attachments?: Array<Record<string, unknown>>;
    };
    expect(payload.attachments).toEqual([
      {
        filename: "enrow-ticket-qr.png",
        content: qrBuf,
        contentType: "image/png",
        inlineContentId: "ticket-qr",
      },
    ]);
    expect(payload.attachments?.[0]).not.toHaveProperty("contentId");
  });
});
