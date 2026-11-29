import "server-only";
import crypto from "node:crypto";
import { z } from "zod";
import { getServerEnv } from "@/lib/env.server";
import type { Database } from "@/types/database";

export type TicketStatus = Database["public"]["Enums"]["ticket_status"];

const uuidSchema = z.string().uuid();
const base64UrlSigRegex = /^[A-Za-z0-9_-]{43}$/;

function computeHmacSignature(signingInput: string, secret: string): Buffer {
  return crypto.createHmac("sha256", secret).update(signingInput).digest();
}

export function mintSignedQrPayload(params: {
  eventId: string;
  ticketId: string;
  status: TicketStatus;
}): string {
  if (params.status !== "ISSUED" && params.status !== "CHECKED_IN") {
    throw new Error(
      `Refusing to mint QR payload for ticket status "${params.status}": ticket must be ISSUED.`,
    );
  }

  const eventId = uuidSchema.parse(params.eventId);
  const ticketId = uuidSchema.parse(params.ticketId);
  const signingInput = `v1.${eventId}.${ticketId}`;
  const { TICKET_HMAC_SECRET_V1 } = getServerEnv();
  const sig = computeHmacSignature(signingInput, TICKET_HMAC_SECRET_V1).toString("base64url");
  return `${signingInput}.${sig}`;
}

export type VerifyQrResult =
  | { ok: true; version: "v1"; eventId: string; ticketId: string }
  | { ok: false; reason: "MALFORMED" | "WRONG_EVENT" | "INVALID_SIGNATURE" };

export function verifySignedQrPayload(params: {
  qrPayload: string;
  activeEventId: string;
}): VerifyQrResult {
  const parts = params.qrPayload.trim().split(".");
  if (parts.length !== 4) {
    return { ok: false, reason: "MALFORMED" };
  }

  const [version, rawEventId, rawTicketId, rawSig] = parts;
  if (version !== "v1") {
    return { ok: false, reason: "MALFORMED" };
  }

  const eventParsed = uuidSchema.safeParse(rawEventId);
  const ticketParsed = uuidSchema.safeParse(rawTicketId);
  if (!eventParsed.success || !ticketParsed.success || !base64UrlSigRegex.test(rawSig)) {
    return { ok: false, reason: "MALFORMED" };
  }

  if (eventParsed.data !== params.activeEventId) {
    return { ok: false, reason: "WRONG_EVENT" };
  }

  let providedDigest: Buffer;
  try {
    providedDigest = Buffer.from(rawSig, "base64url");
  } catch {
    return { ok: false, reason: "MALFORMED" };
  }

  if (providedDigest.length !== 32) {
    return { ok: false, reason: "MALFORMED" };
  }

  const signingInput = `v1.${eventParsed.data}.${ticketParsed.data}`;
  const { TICKET_HMAC_SECRET_V1, TICKET_HMAC_SECRET_PREV } = getServerEnv();
  const secrets = [TICKET_HMAC_SECRET_V1, TICKET_HMAC_SECRET_PREV].filter(
    (s): s is string => typeof s === "string" && s.length > 0,
  );

  for (const secret of secrets) {
    const expectedDigest = computeHmacSignature(signingInput, secret);
    if (
      expectedDigest.length === providedDigest.length &&
      crypto.timingSafeEqual(expectedDigest, providedDigest)
    ) {
      return {
        ok: true,
        version: "v1",
        eventId: eventParsed.data,
        ticketId: ticketParsed.data,
      };
    }
  }

  return { ok: false, reason: "INVALID_SIGNATURE" };
}
