import { NextResponse } from "next/server";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/server/auth/rate-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyOtpSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = verifyOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid verification input" },
      { status: 400 },
    );
  }

  const ip = getClientIp(request);
  const ipRate = checkSlidingWindowRateLimit({
    key: `auth:verify-otp:${ip}:${parsed.data.email}`,
    limit: 5,
    windowMs: 10 * 60 * 1000,
  });

  if (!ipRate.allowed) {
    return NextResponse.json(
      { error: "Too many verification attempts. Please request a new code later." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSec) } },
    );
  }

  const emailRate = checkSlidingWindowRateLimit({
    key: `auth:verify-otp:email:${parsed.data.email}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
  });

  if (!emailRate.allowed) {
    return NextResponse.json(
      { error: "Too many verification attempts. Please request a new code later." },
      { status: 429, headers: { "Retry-After": String(emailRate.retryAfterSec) } },
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.token,
    type: "signup",
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: "Invalid or expired 6-digit verification code." },
      { status: 400 },
    );
  }

  const { data: linkedCount } = await supabase.rpc("link_verified_guest_tickets");

  return NextResponse.json(
    {
      ok: true,
      linkedTickets: typeof linkedCount === "number" ? linkedCount : 0,
    },
    { status: 200 },
  );
}
