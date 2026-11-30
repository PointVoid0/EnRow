import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type ServerSupabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/**
 * Checks whether an authenticated user manages an already-fetched event row
 * via the caller's SSR Supabase client without requiring admin credentials.
 */
export async function hasEventManagementAccess(
  supabase: ServerSupabase,
  userId: string,
  eventRow: { host_id: string; group_id?: string | null },
): Promise<boolean> {
  if (!eventRow.group_id) {
    return eventRow.host_id === userId;
  }

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", eventRow.group_id)
    .eq("user_id", userId)
    .maybeSingle();

  return membership?.role === "OWNER" || membership?.role === "ADMIN";
}

type TicketRow = Database["public"]["Tables"]["tickets"]["Row"];
type EventRow = Database["public"]["Tables"]["events"]["Row"];

export type HostEventAuth =
  | { ok: true; userId: string; actorLabel: string; event: EventRow }
  | { ok: false; status: 401 | 403 | 404; error: string };

export async function requireEventHost(eventId: string): Promise<HostEventAuth> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const admin = createAdminSupabaseClient();
  const { data: eventRow } = await admin
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    return { ok: false, status: 404, error: "Event not found" };
  }

  if (eventRow.group_id) {
    const { data: canManage } = await admin.rpc("can_manage_event", {
      p_event_id: eventRow.id,
      p_user_id: user.id,
    });
    if (!canManage) {
      return { ok: false, status: 403, error: "Only the event host or group admin can perform this action" };
    }
  } else if (eventRow.host_id !== user.id) {
    return { ok: false, status: 403, error: "Only the event host can perform this action" };
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  return {
    ok: true,
    userId: user.id,
    actorLabel: profile?.full_name ?? user.email ?? "Event Host",
    event: eventRow,
  };
}

export type HostTicketAuth =
  | {
      ok: true;
      userId: string;
      actorLabel: string;
      eventId: string;
      eventStatus: EventRow["status"];
      ticket: TicketRow;
    }
  | { ok: false; status: 401 | 403 | 404; error: string };

export async function requireEventHostForTicket(
  ticketId: string,
): Promise<HostTicketAuth> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const admin = createAdminSupabaseClient();
  const { data: ticketRow } = await admin
    .from("tickets")
    .select("*")
    .eq("id", ticketId)
    .maybeSingle();

  if (!ticketRow) {
    return { ok: false, status: 404, error: "Ticket not found" };
  }

  const { data: eventRow } = await admin
    .from("events")
    .select("id, host_id, group_id, status")
    .eq("id", ticketRow.event_id)
    .maybeSingle();

  if (!eventRow) {
    return { ok: false, status: 403, error: "Only the event host can perform this action" };
  }

  if (eventRow.group_id) {
    const { data: canManage } = await admin.rpc("can_manage_event", {
      p_event_id: eventRow.id,
      p_user_id: user.id,
    });
    if (!canManage) {
      return { ok: false, status: 403, error: "Only the event host or group admin can perform this action" };
    }
  } else if (eventRow.host_id !== user.id) {
    return { ok: false, status: 403, error: "Only the event host can perform this action" };
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  return {
    ok: true,
    userId: user.id,
    actorLabel: profile?.full_name ?? user.email ?? "Event Host",
    eventId: ticketRow.event_id,
    eventStatus: eventRow.status,
    ticket: ticketRow,
  };
}
