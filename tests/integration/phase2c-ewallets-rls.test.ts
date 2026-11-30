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

describe("Phase 2C PH E-Wallets, Owner Payout RLS, Expected Price & Proof RPC", () => {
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
        // Retry if Docker Desktop port forwarder warms up slowly
      }
    }
    admin = createClient(creds.apiUrl, creds.serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    anon = createClient(creds.apiUrl, creds.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }, 30_000);

  async function createTestUser(params: {
    email: string;
    password: string;
    fullName: string;
    username: string;
  }) {
    const { data, error } = await admin.auth.admin.createUser({
      email: params.email,
      password: params.password,
      email_confirm: true,
      user_metadata: {
        full_name: params.fullName,
        username: params.username,
      },
    });
    if (error || !data.user) {
      throw new Error(`Failed to create user ${params.email}: ${error?.message}`);
    }
    return data.user;
  }

  async function signInAs(email: string, password: string): Promise<SupabaseClient> {
    const client = createClient(creds.apiUrl, creds.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error(`Sign-in failed for ${email}: ${error.message}`);
    }
    return client;
  }

  it("enforces Owner-only payout_channels RLS (blocking ADMIN/STAFF writes & audit log SELECT)", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const owner = await createTestUser({
      email: `owner-2c-${suffix}@example.com`,
      password: pass,
      fullName: "Owner 2C",
      username: `owner_2c_${suffix}`,
    });
    const officer = await createTestUser({
      email: `admin-2c-${suffix}@example.com`,
      password: pass,
      fullName: "Admin 2C",
      username: `admin_2c_${suffix}`,
    });
    const staff = await createTestUser({
      email: `staff-2c-${suffix}@example.com`,
      password: pass,
      fullName: "Staff 2C",
      username: `staff_2c_${suffix}`,
    });

    const ownerClient = await signInAs(owner.email!, pass);
    const adminClient = await signInAs(officer.email!, pass);
    const staffClient = await signInAs(staff.email!, pass);

    const { data: grpRaw } = await ownerClient.rpc("create_group_with_owner", {
      p_name: `Pay Org ${suffix}`,
      p_slug: `pay-org-${suffix}`,
      p_description: "Test payout group",
      p_avatar_url: null,
      p_max_members: 50,
      p_join_mode: "APPROVAL_REQUIRED",
      p_join_code: `GRP-${suffix.slice(0, 4).toUpperCase()}-2C01`,
    });
    const groupId = (grpRaw as { group_id: string }).group_id;

    await admin.from("group_members").insert([
      { group_id: groupId, user_id: officer.id, role: "ADMIN", invited_by: owner.id },
      { group_id: groupId, user_id: staff.id, role: "STAFF", invited_by: owner.id },
    ]);

    const { data: createdChannel, error: ownerInsertErr } = await ownerClient
      .from("payout_channels")
      .insert({
        group_id: groupId,
        provider: "GCASH",
        label: "Council GCash",
        account_name: "Owner 2C",
        account_number: "09170001111",
        qr_image_url: "https://example.com/qr.png",
        created_by: owner.id,
      })
      .select("*")
      .single();

    expect(ownerInsertErr).toBeNull();
    expect(createdChannel?.provider).toBe("GCASH");

    // Seed an audit row as admin (service_role)
    await admin.from("payout_audit_logs").insert({
      payout_channel_id: createdChannel!.id,
      group_id: groupId,
      actor_user_id: owner.id,
      action: "CREATED",
      new_snapshot: { provider: "GCASH" },
    });

    // ADMIN can read payout_channels but cannot INSERT/UPDATE/DELETE or read payout_audit_logs
    const { data: adminChannels } = await adminClient
      .from("payout_channels")
      .select("id")
      .eq("group_id", groupId);
    expect(adminChannels?.length).toBe(1);

    const { error: adminInsertErr } = await adminClient.from("payout_channels").insert({
      group_id: groupId,
      provider: "MAYA",
      label: "Rogue Admin Maya",
      account_name: "Admin 2C",
      account_number: "09180002222",
      qr_image_url: "https://example.com/rogue.png",
      created_by: officer.id,
    });
    expect(adminInsertErr).not.toBeNull();

    const { data: adminUpdateData } = await adminClient
      .from("payout_channels")
      .update({ account_number: "09990009999" })
      .eq("id", createdChannel!.id)
      .select();
    expect(adminUpdateData).toEqual([]);

    const { data: adminAuditLogs } = await adminClient
      .from("payout_audit_logs")
      .select("id")
      .eq("group_id", groupId);
    expect(adminAuditLogs).toEqual([]);

    // STAFF and anon see zero payout_channels
    const { data: staffChannels } = await staffClient
      .from("payout_channels")
      .select("id")
      .eq("group_id", groupId);
    expect(staffChannels).toEqual([]);

    const { data: anonChannels } = await anon
      .from("payout_channels")
      .select("id")
      .eq("group_id", groupId);
    expect(anonChannels).toEqual([]);
  });

  it("snapshots expected_amount_centavos, pauses hold on valid proof, and rejects dupes/expired/foreign channels", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const host = await createTestUser({
      email: `host-pay-${suffix}@example.com`,
      password: "EnRowTestPass2026!",
      fullName: "Solo Host",
      username: `host_pay_${suffix}`,
    });
    const otherHost = await createTestUser({
      email: `other-pay-${suffix}@example.com`,
      password: "EnRowTestPass2026!",
      fullName: "Other Host",
      username: `other_pay_${suffix}`,
    });

    const { data: channel } = await admin
      .from("payout_channels")
      .insert({
        owner_user_id: host.id,
        provider: "GCASH",
        label: "Solo GCash",
        account_name: "Solo Host",
        account_number: "09171112222",
        qr_image_url: "/demo/mock-ewallet-qr.png",
        created_by: host.id,
      })
      .select("*")
      .single();

    const { data: inactiveChannel } = await admin
      .from("payout_channels")
      .insert({
        owner_user_id: host.id,
        provider: "MAYA",
        label: "Inactive Maya",
        account_name: "Solo Host",
        account_number: "09171113333",
        qr_image_url: "/demo/mock-ewallet-qr.png",
        is_active: false,
        created_by: host.id,
      })
      .select("*")
      .single();

    const { data: foreignChannel } = await admin
      .from("payout_channels")
      .insert({
        owner_user_id: otherHost.id,
        provider: "GOTYME",
        label: "Foreign GoTyme",
        account_name: "Other Host",
        account_number: "09179998888",
        qr_image_url: "/demo/mock-ewallet-qr.png",
        created_by: otherHost.id,
      })
      .select("*")
      .single();

    const { data: event } = await admin
      .from("events")
      .insert({
        host_id: host.id,
        slug: `paid-summit-${suffix}`,
        title: `Paid Summit ${suffix}`,
        status: "PUBLISHED",
        visibility: "PUBLIC",
        seat_hold_minutes: 20,
        venue_name: "Manila Hall",
        starts_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 7 * 86_400_000 + 7_200_000).toISOString(),
      })
      .select("*")
      .single();

    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({
        event_id: event!.id,
        name: "Workshop Pass",
        price_centavos: 25000,
        max_capacity: 50,
      })
      .select("*")
      .single();

    // Reserve ticket #1 at ₱250 (25000 centavos)
    const { data: res1 } = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event!.id,
      p_tier_id: tier!.id,
      p_ticket_code: `ENR-P1${suffix.slice(0, 2).toUpperCase()}-1001`,
      p_attendee_name: "Ana Reyes",
      p_attendee_email: `ana-${suffix}@example.com`,
      p_attendee_org: "UP",
      p_attendee_phone: "09170001001",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const t1 = (res1 as { outcome: string; ticket_id: string; status: string });
    expect(t1.outcome).toBe("CREATED");
    expect(t1.status).toBe("PENDING_PAYMENT");

    // Mutate tier price mid-hold -> ticket snapshot must remain 25000
    await admin.from("ticket_tiers").update({ price_centavos: 35000 }).eq("id", tier!.id);

    const { data: t1Row } = await admin
      .from("tickets")
      .select("payment_method, expected_amount_centavos, hold_expires_at")
      .eq("id", t1.ticket_id)
      .single();
    expect(t1Row?.payment_method).toBe("EWALLET");
    expect(t1Row?.expected_amount_centavos).toBe(25000);
    expect(t1Row?.hold_expires_at).not.toBeNull();

    // Reject inactive and cross-host channels
    const { data: badInactive } = await admin.rpc("submit_payment_proof", {
      p_ticket_id: t1.ticket_id,
      p_payout_channel_id: inactiveChannel!.id,
      p_payment_ref_raw: "GC-123 456",
      p_proof_path: `${event!.id}/${t1.ticket_id}/proof.png`,
    });
    expect((badInactive as { outcome: string }).outcome).toBe("INVALID_PAYOUT_CHANNEL");

    const { data: badForeign } = await admin.rpc("submit_payment_proof", {
      p_ticket_id: t1.ticket_id,
      p_payout_channel_id: foreignChannel!.id,
      p_payment_ref_raw: "GC-123 456",
      p_proof_path: `${event!.id}/${t1.ticket_id}/proof.png`,
    });
    expect((badForeign as { outcome: string }).outcome).toBe("INVALID_PAYOUT_CHANNEL");

    // Move event to REGISTRATION_CLOSED -> active hold STILL allowed to upload proof
    await admin.from("events").update({ status: "REGISTRATION_CLOSED" }).eq("id", event!.id);

    const { data: okProof } = await admin.rpc("submit_payment_proof", {
      p_ticket_id: t1.ticket_id,
      p_payout_channel_id: channel!.id,
      p_payment_ref_raw: "gc-123 456",
      p_proof_path: `${event!.id}/${t1.ticket_id}/proof.png`,
    });
    expect((okProof as { outcome: string; status: string }).outcome).toBe("SUBMITTED");
    expect((okProof as { status: string }).status).toBe("PENDING_VERIFICATION");

    const { data: t1After } = await admin
      .from("tickets")
      .select("status, hold_expires_at, payment_ref_normalized, payment_proof_path, expected_amount_centavos")
      .eq("id", t1.ticket_id)
      .single();
    expect(t1After?.status).toBe("PENDING_VERIFICATION");
    expect(t1After?.hold_expires_at).toBeNull();
    expect(t1After?.payment_ref_normalized).toBe("GC123456");
    expect(t1After?.expected_amount_centavos).toBe(25000);

    // Reopen event and reserve ticket #2 -> submitting normalized duplicate ref fails with DUPLICATE_REFERENCE
    await admin.from("events").update({ status: "PUBLISHED" }).eq("id", event!.id);
    const { data: res2 } = await admin.rpc("reserve_ticket_seat", {
      p_event_id: event!.id,
      p_tier_id: tier!.id,
      p_ticket_code: `ENR-P2${suffix.slice(0, 2).toUpperCase()}-1002`,
      p_attendee_name: "Ben Cruz",
      p_attendee_email: `ben-${suffix}@example.com`,
      p_attendee_org: "DLSU",
      p_attendee_phone: "09170001002",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const t2 = res2 as { ticket_id: string };

    const { data: dupeProof } = await admin.rpc("submit_payment_proof", {
      p_ticket_id: t2.ticket_id,
      p_payout_channel_id: channel!.id,
      p_payment_ref_raw: "GC123456",
      p_proof_path: `${event!.id}/${t2.ticket_id}/proof2.png`,
    });
    expect((dupeProof as { outcome: string }).outcome).toBe("DUPLICATE_REFERENCE");

    // Force ticket #2 hold to expire -> submit_payment_proof returns HOLD_EXPIRED and transitions status to EXPIRED
    await admin
      .from("tickets")
      .update({ hold_expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", t2.ticket_id);

    const { data: expProof } = await admin.rpc("submit_payment_proof", {
      p_ticket_id: t2.ticket_id,
      p_payout_channel_id: channel!.id,
      p_payment_ref_raw: "GC999888",
      p_proof_path: `${event!.id}/${t2.ticket_id}/proof2-exp.png`,
    });
    expect((expProof as { outcome: string }).outcome).toBe("HOLD_EXPIRED");
  });
});
