import "server-only";
import crypto from "node:crypto";
import { z } from "zod";
import { getServerEnv } from "@/lib/env.server";

export const GATE_SESSION_COOKIE_NAME = "enrow_gate_session";

const gateSessionPayloadSchema = z.object({
  gatePassId: z.string().uuid(),
  eventId: z.string().uuid(),
  volunteerLabel: z.string().trim().min(1).max(80),
  exp: z.number().int().positive(),
});

export type GateSessionPayload = z.infer<typeof gateSessionPayloadSchema>;

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function hashPinWithSalt(pin: string, saltHex: string): string {
  const derived = crypto.scryptSync(pin, saltHex, 32);
  return `${saltHex}:${derived.toString("hex")}`;
}

export function generateGatePassCredentials(): {
  passToken: string;
  passTokenHash: string;
  pin: string;
  pinHash: string;
} {
  const passToken = crypto.randomBytes(24).toString("base64url");
  const passTokenHash = hashOpaqueToken(passToken);
  const pin = String(crypto.randomInt(100000, 1000000));
  const saltHex = crypto.randomBytes(16).toString("hex");
  const pinHash = hashPinWithSalt(pin, saltHex);
  return { passToken, passTokenHash, pin, pinHash };
}

export function verifyGatePin(pin: string, storedHash: string): boolean {
  if (!/^\d{6}$/.test(pin)) {
    return false;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [saltHex, expectedHex] = parts;
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{64}$/.test(expectedHex)) {
    return false;
  }
  const actualDigest = crypto.scryptSync(pin, saltHex, 32);
  const expectedDigest = Buffer.from(expectedHex, "hex");
  return (
    actualDigest.length === expectedDigest.length &&
    crypto.timingSafeEqual(actualDigest, expectedDigest)
  );
}

export function signGateSessionCookie(payload: GateSessionPayload): string {
  const valid = gateSessionPayloadSchema.parse(payload);
  const body = Buffer.from(JSON.stringify(valid), "utf8").toString("base64url");
  const { GATE_SESSION_SECRET } = getServerEnv();
  const sig = crypto
    .createHmac("sha256", GATE_SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyGateSessionCookie(cookieValue: string): GateSessionPayload | null {
  const parts = cookieValue.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [body, sig] = parts;
  if (!body || !/^[A-Za-z0-9_-]{43}$/.test(sig)) {
    return null;
  }

  let providedDigest: Buffer;
  try {
    providedDigest = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (providedDigest.length !== 32) {
    return null;
  }

  const { GATE_SESSION_SECRET } = getServerEnv();
  const expectedDigest = crypto
    .createHmac("sha256", GATE_SESSION_SECRET)
    .update(body)
    .digest();

  if (
    expectedDigest.length !== providedDigest.length ||
    !crypto.timingSafeEqual(expectedDigest, providedDigest)
  ) {
    return null;
  }

  try {
    const parsedJson = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const result = gateSessionPayloadSchema.safeParse(parsedJson);
    if (!result.success) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (result.data.exp <= nowSec) {
      return null;
    }
    return result.data;
  } catch {
    return null;
  }
}
