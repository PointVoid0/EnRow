import { NextResponse } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/server/auth/rate-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { resendOtpSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = resendOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid email address" },
      { status: 400 },
    );
  }

  const ip = getClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `auth:resend-otp:${ip}:${parsed.data.email}`,
    limit: 3,
    windowMs: 10 * 60 * 1000,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Please wait before requesting another verification code." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  const supabase = await createServerSupabaseClient();
  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: {
      emailRedirectTo: `${appUrl}/auth/confirm?next=/wallet`,
    },
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
