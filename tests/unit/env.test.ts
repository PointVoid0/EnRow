import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "@/lib/env";
import { parseServerEnv } from "@/lib/env.server";

describe("Environment validation", () => {
  const validPublic = {
    NEXT_PUBLIC_APP_NAME: "EnRow",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-key-placeholder",
  };

  it("accepts valid public environment variables", () => {
    const parsed = parsePublicEnv(validPublic);
    expect(parsed.NEXT_PUBLIC_APP_NAME).toBe("EnRow");
    expect(parsed.NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:54321");
  });

  it("rejects missing or invalid NEXT_PUBLIC_SUPABASE_URL", () => {
    expect(() =>
      parsePublicEnv({ ...validPublic, NEXT_PUBLIC_SUPABASE_URL: "not-a-url" }),
    ).toThrow();
    expect(() =>
      parsePublicEnv({ ...validPublic, NEXT_PUBLIC_SUPABASE_URL: undefined }),
    ).toThrow();
  });

  it("rejects TICKET_HMAC_SECRET_V1 shorter than 32 characters", () => {
    expect(() =>
      parseServerEnv({
        ...validPublic,
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key-placeholder",
        TICKET_HMAC_SECRET_V1: "too-short-secret",
        GATE_SESSION_SECRET: "gate-session-secret-with-at-least-32-chars",
      }),
    ).toThrow();
  });

  it("defaults EMAIL_TRANSPORT to resend when omitted", () => {
    const parsed = parseServerEnv({
      ...validPublic,
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key-placeholder",
      TICKET_HMAC_SECRET_V1: "hmac-secret-with-at-least-32-characters-long",
      GATE_SESSION_SECRET: "gate-session-secret-with-at-least-32-chars",
      RESEND_API_KEY: "re_test_placeholder",
    });

    expect(parsed.EMAIL_TRANSPORT).toBe("resend");
    expect(parsed.SMTP_PORT).toBe(54325);
  });
});
