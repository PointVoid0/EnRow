// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimiterForTests } from "@/lib/server/auth/rate-limit";

const mockSignUp = vi.fn();
const mockVerifyOtp = vi.fn();
const mockResend = vi.fn();
const mockRpc = vi.fn();
const mockMaybeSingle = vi.fn();
const mockIlike = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = vi.fn(() => ({ ilike: mockIlike }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      signUp: mockSignUp,
      verifyOtp: mockVerifyOtp,
      resend: mockResend,
    },
    rpc: mockRpc,
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

vi.mock("@/lib/env", () => ({
  getPublicEnv: vi.fn(() => ({
    NEXT_PUBLIC_APP_NAME: "EnRow",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-demo-key",
  })),
}));

import { validatePasswordStrength } from "@/lib/server/auth/password-policy";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { POST as verifyOtpPost } from "@/app/api/auth/verify-otp/route";
import { POST as resendOtpPost } from "@/app/api/auth/resend-otp/route";

describe("Phase 2A OTP auth & password policy", () => {
  beforeEach(() => {
    resetRateLimiterForTests();
    vi.clearAllMocks();
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockSignUp.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockVerifyOtp.mockResolvedValue({
      data: { user: { id: "user-1" }, session: { access_token: "session-demo" } },
      error: null,
    });
    mockRpc.mockResolvedValue({ data: 2, error: null });
    mockResend.mockResolvedValue({ data: {}, error: null });
  });

  it("rejects short, repeated, and known breached passwords and accepts strong passphrases", () => {
    expect(validatePasswordStrength("shortpass").ok).toBe(false);
    expect(validatePasswordStrength("aaaaaaaaaaaa").ok).toBe(false);
    expect(validatePasswordStrength("password123456").ok).toBe(false);
    expect(validatePasswordStrength("qwerty123456").ok).toBe(false);

    expect(validatePasswordStrength("maple river autumn cloud 2026")).toEqual({ ok: true });
  });

  it("rejects breached passwords (400) and case-insensitive taken usernames (409) on signup", async () => {
    const weakRes = await signupPost(
      new Request("http://localhost/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({
          fullName: "Juan Dela Cruz",
          username: "Juan_Dev",
          email: "juan@example.com",
          password: "password123456",
        }),
      }),
    );
    expect(weakRes.status).toBe(400);
    expect(mockSignUp).not.toHaveBeenCalled();

    mockMaybeSingle.mockResolvedValueOnce({ data: { id: "existing-profile" }, error: null });
    const conflictRes = await signupPost(
      new Request("http://localhost/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.11" },
        body: JSON.stringify({
          fullName: "Maria Santos",
          username: "Maria_Santos",
          email: "maria.new@example.com",
          password: "maple river autumn cloud 2026",
        }),
      }),
    );
    expect(conflictRes.status).toBe(409);
    expect(mockSignUp).not.toHaveBeenCalled();

    const okRes = await signupPost(
      new Request("http://localhost/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.12" },
        body: JSON.stringify({
          fullName: "Liza Reyes",
          username: "Liza_Reyes",
          email: "Liza@Example.com",
          password: "maple river autumn cloud 2026",
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true, requiresOtp: true });
    expect(mockSignUp).toHaveBeenCalledWith({
      email: "liza@example.com",
      password: "maple river autumn cloud 2026",
      options: {
        data: {
          full_name: "Liza Reyes",
          username: "liza_reyes",
        },
        emailRedirectTo: "http://localhost:3000/auth/confirm?next=/wallet",
      },
    });
  });

  it("verifies 6-digit OTP via signup type and retroactively links guest tickets", async () => {
    const res = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.20" },
        body: JSON.stringify({
          email: "Liza@Example.com",
          token: "123456",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      linkedTickets: 2,
      linkedInvites: 2,
      groupJoinResult: null,
    });
    expect(mockVerifyOtp).toHaveBeenCalledWith({
      email: "liza@example.com",
      token: "123456",
      type: "signup",
    });
    expect(mockRpc).toHaveBeenCalledWith("link_verified_guest_tickets");
    expect(mockRpc).toHaveBeenCalledWith("link_verified_group_invites");
  });

  it("rate-limits OTP verification to 5 attempts per 10 minutes per IP and email (429)", async () => {
    mockVerifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Token has expired or is invalid" },
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await verifyOtpPost(
        new Request("http://localhost/api/auth/verify-otp", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.30" },
          body: JSON.stringify({
            email: "brute@example.com",
            token: "000000",
          }),
        }),
      );
      expect(res.status).toBe(400);
    }

    const blocked = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.30" },
        body: JSON.stringify({
          email: "brute@example.com",
          token: "123456",
        }),
      }),
    );
    expect(blocked.status).toBe(429);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const res = await verifyOtpPost(
        new Request("http://localhost/api/auth/verify-otp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `198.51.100.${attempt + 1}`,
          },
          body: JSON.stringify({
            email: "distributed@example.com",
            token: "000000",
          }),
        }),
      );
      expect(res.status).toBe(400);
    }

    const emailBlocked = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.99" },
        body: JSON.stringify({
          email: "distributed@example.com",
          token: "123456",
        }),
      }),
    );
    expect(emailBlocked.status).toBe(429);
  });

  it("returns neutral 200 on resend-otp and rate-limits excessive resends", async () => {
    for (let i = 0; i < 3; i += 1) {
      const res = await resendOtpPost(
        new Request("http://localhost/api/auth/resend-otp", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.40" },
          body: JSON.stringify({ email: "resend@example.com" }),
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }

    const blocked = await resendOtpPost(
      new Request("http://localhost/api/auth/resend-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.40" },
        body: JSON.stringify({ email: "resend@example.com" }),
      }),
    );
    expect(blocked.status).toBe(429);

    // Rotating x-forwarded-for IPs must hit the email-scoped resend limit
    for (let i = 0; i < 5; i += 1) {
      const okRot = await resendOtpPost(
        new Request("http://localhost/api/auth/resend-otp", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${i + 10}` },
          body: JSON.stringify({ email: "rotate-resend@example.com" }),
        }),
      );
      expect(okRot.status).toBe(200);
    }
    const emailBlocked = await resendOtpPost(
      new Request("http://localhost/api/auth/resend-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.99" },
        body: JSON.stringify({ email: "rotate-resend@example.com" }),
      }),
    );
    expect(emailBlocked.status).toBe(429);

    // Supabase upstream 429 must propagate 429 instead of silent 200
    mockResend.mockResolvedValueOnce({ data: {}, error: { status: 429, message: "Too many" } });
    const upstream429 = await resendOtpPost(
      new Request("http://localhost/api/auth/resend-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.55" },
        body: JSON.stringify({ email: "upstream429@example.com" }),
      }),
    );
    expect(upstream429.status).toBe(429);
  });
});
