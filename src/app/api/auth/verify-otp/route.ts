import { NextResponse } from "next/server";
import { checkSlidingWindowRateLimit, getClientIp } from "@/lib/server/auth/rate-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { joinCodeSchema, verifyOtpSchema } from "@/lib/validation/schemas";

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

  const [{ data: linkedCount }, { data: linkedInvitesCount }] = await Promise.all([
    supabase.rpc("link_verified_guest_tickets"),
    supabase.rpc("link_verified_group_invites"),
  ]);

  let groupJoinResult: {
    outcome: string;
    groupId?: string;
    slug?: string;
    name?: string;
  } | null = null;

  if (parsed.data.inviteCode) {
    const codeCheck = joinCodeSchema.safeParse(parsed.data.inviteCode);
    if (!codeCheck.success) {
      groupJoinResult = { outcome: "GROUP_NOT_FOUND" };
    } else {
      try {
        const { data: joinData, error: joinError } = await supabase.rpc("join_group_by_code", {
          p_join_code: codeCheck.data,
        });
        if (!joinError && joinData && typeof joinData === "object") {
          const raw = joinData as {
            outcome?: string;
            group_id?: string;
            slug?: string;
            name?: string;
          };
          if (raw.outcome) {
            groupJoinResult = {
              outcome: raw.outcome,
              ...(raw.group_id ? { groupId: raw.group_id } : {}),
              ...(raw.slug ? { slug: raw.slug } : {}),
              ...(raw.name ? { name: raw.name } : {}),
            };
          }
        }
      } catch {
        // Non-blocking Option A auto-join: account verification remains complete.
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      linkedTickets: typeof linkedCount === "number" ? linkedCount : 0,
      linkedInvites: typeof linkedInvitesCount === "number" ? linkedInvitesCount : 0,
      groupJoinResult,
    },
    { status: 200 },
  );
}
