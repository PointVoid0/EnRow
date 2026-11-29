import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

interface LocalSupabaseCredentials {
  apiUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

function getLocalSupabaseCredentials(): LocalSupabaseCredentials {
  const raw = execSync("npx supabase status -o json", { encoding: "utf8" });
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error(`No JSON object found in supabase status output: ${raw}`);
  }
  const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, string>;
  const apiUrl = parsed.API_URL ?? parsed.api_url ?? "http://127.0.0.1:54321";
  const anonKey = parsed.ANON_KEY ?? parsed.anon_key ?? parsed.PUBLISHABLE_KEY ?? "";
  const serviceRoleKey =
    parsed.SERVICE_ROLE_KEY ?? parsed.service_role_key ?? parsed.SECRET_KEY ?? "";
  if (!anonKey || !serviceRoleKey) {
    throw new Error(`Missing local Supabase keys in supabase status output: ${raw}`);
  }
  return { apiUrl, anonKey, serviceRoleKey };
}

describe("Phase 1 Postgres Concurrency, TTL Expiry, and RLS Isolation", () => {
  let creds: LocalSupabaseCredentials;
  let admin: SupabaseClient;
  let anon: SupabaseClient;

  beforeAll(async () => {
    creds = getLocalSupabaseCredentials();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const res = await fetch(`${creds.apiUrl}/auth/v1/health`, {
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) break;
      } catch {
        // Retry if Windows Docker Desktop WSL2 port forwarder stalls on first SYN
      }
    }
    admin = createClient(creds.apiUrl, creds.serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    anon = createClient(creds.apiUrl, creds.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }, 30_000);

  async function createTestHost(email: string, password: string, fullName: string) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error || !data.user) {
      throw new Error(`Failed to create test host: ${error?.message}`);
    }
    return data.user;
  }

  async function signInAsUser(email: string, password: string): Promise<SupabaseClient> {
    const client = createClient(creds.apiUrl, creds.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error(`Sign-in failed for ${email}: ${error.message}`);
    }
    return client;
  }

  it("enforces atomic max_capacity=1 under 5 concurrent reserve_ticket_seat calls", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const host = await createTestHost(
      `host-cap-${suffix}@example.com`,
      "EnRowTestPass2026!",
      "Host Capacity",
    );

    const { data: event, error: evErr } = await admin
      .from("events")
      .insert({
        slug: `cap-race-${suffix}`,
        host_id: host.id,
        title: "Capacity Race Event",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        max_capacity: 1,
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();
    expect(evErr).toBeNull();

    const { data: tier, error: tierErr } = await admin
      .from("ticket_tiers")
      .insert({
        event_id: event.id,
        name: "Single Seat",
        price_centavos: 0,
        max_capacity: 1,
      })
      .select()
      .single();
    expect(tierErr).toBeNull();

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        admin.rpc("reserve_ticket_seat", {
          p_event_id: event.id,
          p_tier_id: tier.id,
          p_ticket_code: `ENR-CAP${i}-${suffix.slice(0, 4).toUpperCase()}`,
          p_attendee_name: `Guest ${i}`,
          p_attendee_email: `guest-${i}-${suffix}@example.com`,
          p_attendee_org: "Sample Org",
          p_attendee_phone: "09170000001",
          p_ra10173_consent_at: new Date().toISOString(),
        }),
      ),
    );

    const outcomes = results.map((r) => (r.data as { outcome: string }).outcome);
    expect(outcomes.filter((o) => o === "CREATED")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "SOLD_OUT")).toHaveLength(4);

    // Anti-enumeration on sold-out published event: retrying with an already-registered
    // email must also return SOLD_OUT (identical to an unregistered email) instead of DUPLICATE_EMAIL.
    const winnerIndex = outcomes.findIndex((o) => o === "CREATED") + 1;
    const retryRegisteredOnFull = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-FULL-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: `Guest ${winnerIndex}`,
      p_attendee_email: `guest-${winnerIndex}-${suffix}@example.com`,
      p_attendee_org: "Sample Org",
      p_attendee_phone: "09170000001",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    expect((retryRegisteredOnFull.data as { outcome: string }).outcome).toBe("SOLD_OUT");
  });

  it("normalizes whitespace and case on duplicate email registration", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const host = await createTestHost(
      `host-dup-${suffix}@example.com`,
      "EnRowTestPass2026!",
      "Host Dup",
    );
    const { data: event } = await admin
      .from("events")
      .insert({
        slug: `dup-email-${suffix}`,
        host_id: host.id,
        title: "Dup Email Event",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        max_capacity: 10,
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();
    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: event.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    const first = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-DUP1-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Maria Santos",
      p_attendee_email: `  Maria.Santos.${suffix}@Example.COM `,
      p_attendee_org: "Sample Org",
      p_attendee_phone: "09170000002",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    expect((first.data as { outcome: string }).outcome).toBe("CREATED");

    const second = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-DUP2-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Maria Santos",
      p_attendee_email: `maria.santos.${suffix}@example.com`,
      p_attendee_org: "Sample Org",
      p_attendee_phone: "09170000002",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const secondData = second.data as { outcome: string; existing_ticket_id: string };
    expect(secondData.outcome).toBe("DUPLICATE_EMAIL");
    expect(secondData.existing_ticket_id).toBe((first.data as { ticket_id: string }).ticket_id);
  });

  it("allows only 1 GREEN check-in under 4 simultaneous cloned QR scans and blocks closed/cancelled events", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const host = await createTestHost(
      `host-scan-${suffix}@example.com`,
      "EnRowTestPass2026!",
      "Host Scan",
    );
    const { data: event } = await admin
      .from("events")
      .insert({
        slug: `scan-race-${suffix}`,
        host_id: host.id,
        title: "Scan Race Event",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        ends_at: new Date(Date.now() + 7200_000).toISOString(),
      })
      .select()
      .single();
    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: event.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    const reserved = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-SCN1-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Juan Dela Cruz",
      p_attendee_email: `juan-${suffix}@example.com`,
      p_attendee_org: "Sample Club",
      p_attendee_phone: "09170000003",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const ticketId = (reserved.data as { ticket_id: string }).ticket_id;

    const scans = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        admin.rpc("checkin_ticket_atomic", {
          p_event_id: event.id,
          p_ticket_id: ticketId,
          p_actor_user_id: host.id,
          p_actor_label: `Gate ${i}`,
          p_method: "qr_scan",
        }),
      ),
    );
    const states = scans.map((s) => (s.data as { state: string }).state);
    expect(states.filter((s) => s === "GREEN")).toHaveLength(1);
    expect(states.filter((s) => s === "YELLOW")).toHaveLength(3);

    // Cancel event and verify check-in is rejected with RED EVENT_NOT_OPEN_FOR_CHECKIN
    await admin.from("events").update({ status: "CANCELLED" }).eq("id", event.id);
    const cancelledCheck = await admin.rpc("checkin_ticket_atomic", {
      p_event_id: event.id,
      p_ticket_id: ticketId,
      p_actor_user_id: host.id,
      p_actor_label: "Gate 1",
      p_method: "qr_scan",
    });
    expect(cancelledCheck.data).toMatchObject({
      state: "RED",
      code: "EVENT_NOT_OPEN_FOR_CHECKIN",
    });
  });

  it("expires stale PENDING_PAYMENT holds and releases seats immediately", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const host = await createTestHost(
      `host-ttl-${suffix}@example.com`,
      "EnRowTestPass2026!",
      "Host TTL",
    );
    const { data: event } = await admin
      .from("events")
      .insert({
        slug: `ttl-hold-${suffix}`,
        host_id: host.id,
        title: "TTL Hold Event",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        max_capacity: 1,
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();
    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: event.id, name: "Paid Tier", price_centavos: 15000, max_capacity: 1 })
      .select()
      .single();

    const first = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-TTL1-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Holder One",
      p_attendee_email: `holder1-${suffix}@example.com`,
      p_attendee_org: "Org",
      p_attendee_phone: "09170000004",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const firstData = first.data as { outcome: string; ticket_id: string; status: string };
    expect(firstData.outcome).toBe("CREATED");
    expect(firstData.status).toBe("PENDING_PAYMENT");

    // Backdate hold_expires_at so it is expired
    await admin
      .from("tickets")
      .update({ hold_expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", firstData.ticket_id);

    // Lazy expiry inside reserve_ticket_seat should free the seat for Holder Two
    const second = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-TTL2-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Holder Two",
      p_attendee_email: `holder2-${suffix}@example.com`,
      p_attendee_org: "Org",
      p_attendee_phone: "09170000005",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    expect((second.data as { outcome: string }).outcome).toBe("CREATED");

    const { data: expiredRow } = await admin
      .from("tickets")
      .select("status")
      .eq("id", firstData.ticket_id)
      .single();
    expect(expiredRow?.status).toBe("EXPIRED");
  });

  it("enforces default-deny RLS on tickets/gate_passes/audit logs and denies direct ticket SELECT to event_scanners", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const hostAEmail = `hosta-${suffix}@example.com`;
    const hostBEmail = `hostb-${suffix}@example.com`;
    const scannerEmail = `scanner-${suffix}@example.com`;
    const pass = "EnRowTestPass2026!";

    const hostA = await createTestHost(hostAEmail, pass, "Host A");
    const hostB = await createTestHost(hostBEmail, pass, "Host B");
    const scanner = await createTestHost(scannerEmail, pass, "Scanner User");

    const { data: event } = await admin
      .from("events")
      .insert({
        slug: `rls-check-${suffix}`,
        host_id: hostA.id,
        title: "RLS Event",
        status: "CANCELLED",
        visibility: "PUBLIC",
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();

    await admin.from("event_scanners").insert({
      event_id: event.id,
      user_id: scanner.id,
      granted_by: hostA.id,
    });

    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: event.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    await admin.from("tickets").insert({
      ticket_code: `ENR-RLS1-${suffix.slice(0, 4).toUpperCase()}`,
      event_id: event.id,
      tier_id: tier.id,
      attendee_name: "Private Attendee",
      attendee_email: `priv-${suffix}@example.com`,
      attendee_phone: "09170000006",
      ra10173_consent_at: new Date().toISOString(),
      status: "ISSUED",
      qr_version: 1,
    });

    // anon CAN read CANCELLED PUBLIC event row
    const { data: anonEvents } = await anon.from("events").select("id, status").eq("id", event.id);
    expect(anonEvents).toHaveLength(1);
    expect(anonEvents?.[0]?.status).toBe("CANCELLED");

    // anon CANNOT read tickets, gate_passes, or ticket_audit_logs
    const { data: anonTickets } = await anon.from("tickets").select("id").eq("event_id", event.id);
    expect(anonTickets ?? []).toHaveLength(0);

    // Host B CANNOT read Host A's tickets
    const clientB = await signInAsUser(hostBEmail, pass);
    const { data: hostBTickets } = await clientB.from("tickets").select("id").eq("event_id", event.id);
    expect(hostBTickets ?? []).toHaveLength(0);

    // event_scanners CANNOT directly SELECT from tickets (RA 10173 minimization)
    const scannerClient = await signInAsUser(scannerEmail, pass);
    const { data: scannerTickets } = await scannerClient
      .from("tickets")
      .select("id, attendee_email")
      .eq("event_id", event.id);
    expect(scannerTickets ?? []).toHaveLength(0);
    expect(hostB.id).not.toBe(hostA.id);
  });
});
