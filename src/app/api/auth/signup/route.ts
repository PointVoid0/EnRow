import { NextResponse } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { validatePasswordStrength } from "@/lib/server/auth/password-policy";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/server/auth/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { signupSchema } from "@/lib/validation/schemas";

function escapeLikePattern(value: string): string {
  return value.replace(/([%_\\])/g, "\\$1");
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = checkSlidingWindowRateLimit({
    key: `auth:signup:${ip}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid signup input" },
      { status: 400 },
    );
  }

  const strength = validatePasswordStrength(parsed.data.password);
  if (!strength.ok) {
    return NextResponse.json({ error: strength.reason }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const { data: existingUsername, error: lookupError } = await admin
    .from("profiles")
    .select("id")
    .ilike("username", escapeLikePattern(parsed.data.username))
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json({ error: "Unable to verify username availability" }, { status: 500 });
  }

  if (existingUsername) {
    return NextResponse.json({ error: "That username is already taken." }, { status: 409 });
  }

  const supabase = await createServerSupabaseClient();
  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const { error: signUpError } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
        username: parsed.data.username,
      },
      emailRedirectTo: `${appUrl}/auth/confirm?next=/wallet`,
    },
  });

  if (signUpError?.status === 429) {
    return NextResponse.json(
      { error: "Too many signup attempts. Please wait and try again." },
      { status: 429 },
    );
  }

  // Neutral response avoids leaking whether the email address already has an account.
  return NextResponse.json({ ok: true, requiresOtp: true }, { status: 200 });
}
