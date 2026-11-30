import "server-only";

const COMMON_BREACHED_PASSWORDS = new Set([
  "123456789012",
  "1234567890123",
  "password1234",
  "password12345",
  "password123456",
  "qwerty123456",
  "qwertyuiop12",
  "letmein12345",
  "welcome12345",
  "admin1234567",
  "iloveyou1234",
  "enrow1234567",
  "abc123456789",
  "000000000000",
  "111111111111",
]);

export function validatePasswordStrength(
  password: string,
): { ok: true } | { ok: false; reason: string } {
  if (password.length < 12) {
    return { ok: false, reason: "Password must be at least 12 characters long." };
  }
  if (password.length > 128) {
    return { ok: false, reason: "Password must be at most 128 characters long." };
  }

  const normalized = password.trim().toLowerCase();
  if (COMMON_BREACHED_PASSWORDS.has(normalized)) {
    return {
      ok: false,
      reason: "Choose a less predictable password that is not in common breach lists.",
    };
  }

  if (/^(.)\1+$/.test(normalized) || new Set(normalized).size < 4) {
    return {
      ok: false,
      reason: "Password cannot consist of repeated or overly uniform characters.",
    };
  }

  return { ok: true };
}
