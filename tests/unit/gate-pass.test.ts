import { describe, expect, it, vi } from "vitest";
import {
  generateGatePassCredentials,
  hashOpaqueToken,
  signGateSessionCookie,
  verifyGatePin,
  verifyGateSessionCookie,
} from "@/lib/server/crypto/gate-pass";

vi.mock("@/lib/env.server", () => ({
  getServerEnv: () => ({
    GATE_SESSION_SECRET: "gate-session-secret-with-at-least-32-chars",
  }),
}));

describe("Gate Pass PIN & Session Cookie Cryptography", () => {
  it("generates 6-digit PIN + token hash and verifies matching/mismatching PINs", () => {
    const creds = generateGatePassCredentials();
    expect(creds.pin).toMatch(/^\d{6}$/);
    expect(creds.passToken.length).toBeGreaterThanOrEqual(32);
    expect(creds.passTokenHash).toBe(hashOpaqueToken(creds.passToken));
    expect(verifyGatePin(creds.pin, creds.pinHash)).toBe(true);
    expect(verifyGatePin("000000", creds.pinHash) && creds.pin !== "000000").toBe(false);
    expect(verifyGatePin(creds.pin, "invalid-hash-format")).toBe(false);
  });

  it("signs and verifies Gate Session cookie and rejects tampered or expired tokens", () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = signGateSessionCookie({
      gatePassId: "55555555-5555-4555-8555-555555555555",
      eventId: "22222222-2222-4222-8222-222222222222",
      volunteerLabel: "Gate 1 - Maria",
      exp: futureExp,
    });

    const verified = verifyGateSessionCookie(token);
    expect(verified).toEqual({
      gatePassId: "55555555-5555-4555-8555-555555555555",
      eventId: "22222222-2222-4222-8222-222222222222",
      volunteerLabel: "Gate 1 - Maria",
      exp: futureExp,
    });

    const lastChar = token.slice(-1);
    const tampered = `${token.slice(0, -1)}${lastChar === "a" ? "b" : "a"}`;
    expect(verifyGateSessionCookie(tampered)).toBeNull();

    const expiredToken = signGateSessionCookie({
      gatePassId: "55555555-5555-4555-8555-555555555555",
      eventId: "22222222-2222-4222-8222-222222222222",
      volunteerLabel: "Gate 1 - Maria",
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    expect(verifyGateSessionCookie(expiredToken)).toBeNull();
  });
});
