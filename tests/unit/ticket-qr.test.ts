import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintSignedQrPayload, verifySignedQrPayload } from "@/lib/server/crypto/ticket-qr";

const mockEnv = {
  TICKET_HMAC_SECRET_V1: "current-secret-key-with-at-least-32-characters",
  TICKET_HMAC_SECRET_PREV: undefined as string | undefined,
};

vi.mock("@/lib/env.server", () => ({
  getServerEnv: () => mockEnv,
}));

describe("Ticket QR HMAC signing & verification", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const otherEventId = "99999999-9999-4999-8999-999999999999";
  const ticketId = "44444444-4444-4444-8444-444444444444";

  beforeEach(() => {
    mockEnv.TICKET_HMAC_SECRET_V1 = "current-secret-key-with-at-least-32-characters";
    mockEnv.TICKET_HMAC_SECRET_PREV = undefined;
  });

  it("mints v1.<eventId>.<ticketId>.<43-char-sig> for ISSUED and CHECKED_IN tickets", () => {
    const payload = mintSignedQrPayload({ eventId, ticketId, status: "ISSUED" });
    const parts = payload.split(".");
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe("v1");
    expect(parts[1]).toBe(eventId);
    expect(parts[2]).toBe(ticketId);
    expect(parts[3]).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const checkedInPayload = mintSignedQrPayload({ eventId, ticketId, status: "CHECKED_IN" });
    expect(checkedInPayload).toBe(payload);
  });

  it("refuses to mint QR payloads for non-issued statuses", () => {
    const blocked = [
      "PENDING_PAYMENT",
      "PENDING_VERIFICATION",
      "PENDING_APPROVAL",
      "EXPIRED",
      "REJECTED",
      "REVOKED",
    ] as const;

    for (const status of blocked) {
      expect(() => mintSignedQrPayload({ eventId, ticketId, status })).toThrow(/ISSUED/);
    }
  });

  it("verifies valid QR payload and rejects single-char tampered signature", () => {
    const payload = mintSignedQrPayload({ eventId, ticketId, status: "ISSUED" });
    expect(verifySignedQrPayload({ qrPayload: payload, activeEventId: eventId })).toEqual({
      ok: true,
      version: "v1",
      eventId,
      ticketId,
    });

    const lastChar = payload.slice(-1);
    const flipped = `${payload.slice(0, -1)}${lastChar === "a" ? "b" : "a"}`;
    expect(verifySignedQrPayload({ qrPayload: flipped, activeEventId: eventId })).toEqual({
      ok: false,
      reason: "INVALID_SIGNATURE",
    });
  });

  it("rejects Event A QR scanned at Event B gate", () => {
    const payload = mintSignedQrPayload({ eventId, ticketId, status: "ISSUED" });
    expect(verifySignedQrPayload({ qrPayload: payload, activeEventId: otherEventId })).toEqual({
      ok: false,
      reason: "WRONG_EVENT",
    });
  });

  it("supports key rotation via TICKET_HMAC_SECRET_PREV", () => {
    const oldSecret = "previous-secret-key-with-at-least-32-chars";
    mockEnv.TICKET_HMAC_SECRET_V1 = oldSecret;
    const oldPayload = mintSignedQrPayload({ eventId, ticketId, status: "ISSUED" });

    mockEnv.TICKET_HMAC_SECRET_V1 = "brand-new-rotated-secret-key-32-chars-min";
    mockEnv.TICKET_HMAC_SECRET_PREV = oldSecret;

    expect(verifySignedQrPayload({ qrPayload: oldPayload, activeEventId: eventId })).toEqual({
      ok: true,
      version: "v1",
      eventId,
      ticketId,
    });
  });

  it("safely returns MALFORMED without throwing on truncated, wrong-length, or garbage inputs", () => {
    const badInputs = [
      "",
      "garbage",
      "v2.a.b.c",
      `v1.${eventId}.${ticketId}.short`,
      `v1.not-a-uuid.${ticketId}.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`,
      `v1.${eventId}.${ticketId}.invalid!char!sig!`,
    ];

    for (const qrPayload of badInputs) {
      expect(verifySignedQrPayload({ qrPayload, activeEventId: eventId })).toEqual({
        ok: false,
        reason: "MALFORMED",
      });
    }
  });
});
