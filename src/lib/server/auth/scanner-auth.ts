import "server-only";
import { cookies } from "next/headers";
import {
  GATE_SESSION_COOKIE_NAME,
  verifyGateSessionCookie,
} from "@/lib/server/crypto/gate-pass";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ScannerAuthResult =
  | {
      ok: true;
      actorUserId: string | null;
      actorLabel: string;
      role: "HOST" | "SCANNER" | "GATE_PASS";
    }
  | {
      ok: false;
      status: 401 | 403;
      reason: string;
    };

export async function authorizeScannerForEvent(
  activeEventId: string,
): Promise<ScannerAuthResult> {
  // 1. Check authenticated Supabase user (Event Host or active event_scanners member)
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const admin = createAdminSupabaseClient();

  if (user) {
    const { data: eventRow } = await admin
      .from("events")
      .select("id, host_id, group_id")
      .eq("id", activeEventId)
      .maybeSingle();

    if (!eventRow) {
      return { ok: false, status: 403, reason: "Event not found or access denied" };
    }

    if (!eventRow.group_id && eventRow.host_id === user.id) {
      const { data: profile } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();

      return {
        ok: true,
        actorUserId: user.id,
        actorLabel: profile?.full_name ?? user.email ?? "Event Host",
        role: "HOST",
      };
    }

    if (eventRow.group_id) {
      const { data: member } = await admin
        .from("group_members")
        .select("role")
        .eq("group_id", eventRow.group_id)
        .eq("user_id", user.id)
        .maybeSingle();

      if (member && (member.role === "OWNER" || member.role === "ADMIN" || member.role === "STAFF")) {
        const { data: profile } = await admin
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle();

        return {
          ok: true,
          actorUserId: user.id,
          actorLabel: profile?.full_name ?? user.email ?? "Event Staff",
          role: member.role === "STAFF" ? "SCANNER" : "HOST",
        };
      }
    }

    const { data: scannerGrant } = await admin
      .from("event_scanners")
      .select("id")
      .eq("event_id", activeEventId)
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .maybeSingle();

    if (scannerGrant) {
      const { data: profile } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();

      return {
        ok: true,
        actorUserId: user.id,
        actorLabel: profile?.full_name ?? user.email ?? "Event Scanner",
        role: "SCANNER",
      };
    }
  }

  // 2. Check revocable time-bound Gate Pass session cookie
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(GATE_SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) {
    return {
      ok: false,
      status: user ? 403 : 401,
      reason: "Scanner authorization required",
    };
  }

  const gateSession = verifyGateSessionCookie(rawCookie);
  if (!gateSession || gateSession.eventId !== activeEventId) {
    return {
      ok: false,
      status: 403,
      reason: "Gate session is invalid or not authorized for this event",
    };
  }

  const { data: passRow } = await admin
    .from("gate_passes")
    .select("id, event_id, valid_from, valid_until, revoked_at")
    .eq("id", gateSession.gatePassId)
    .eq("event_id", activeEventId)
    .maybeSingle();

  const nowMs = Date.now();
  if (
    !passRow ||
    passRow.revoked_at !== null ||
    nowMs < new Date(passRow.valid_from).getTime() ||
    nowMs > new Date(passRow.valid_until).getTime()
  ) {
    return {
      ok: false,
      status: 403,
      reason: "Gate pass has been revoked or expired",
    };
  }

  return {
    ok: true,
    actorUserId: null,
    actorLabel: gateSession.volunteerLabel,
    role: "GATE_PASS",
  };
}
