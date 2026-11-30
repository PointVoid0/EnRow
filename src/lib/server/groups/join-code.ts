import crypto from "node:crypto";

const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomSegment(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += JOIN_CODE_ALPHABET[bytes[i] % JOIN_CODE_ALPHABET.length];
  }
  return out;
}

/** Generate a 12-char alphanumeric group join code in `GRP-XXXX-XXXX` format. */
export function generateGroupJoinCode(): string {
  return `GRP-${randomSegment(4)}-${randomSegment(4)}`;
}
