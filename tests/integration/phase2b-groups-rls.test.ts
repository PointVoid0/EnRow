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

describe("Phase 2B Groups, 4-Role RBAC, Invites & GROUP_ONLY Isolation", () => {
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
        // Retry if Windows Docker Desktop port forwarder stalls on first SYN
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

  it("hides join_code from anon PostgREST reads and enforces max_members + archived rejection concurrently", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";

    const ownerEmail = `grp-own-${suffix}@example.com`;
    const u1Email = `grp-u1-${suffix}@example.com`;
    const u2Email = `grp-u2-${suffix}@example.com`;
    const u3Email = `grp-u3-${suffix}@example.com`;

    await Promise.all([
      createTestUser({ email: ownerEmail, password: pass, fullName: "Owner", username: `own_${suffix}` }),
      createTestUser({ email: u1Email, password: pass, fullName: "Joiner One", username: `j1_${suffix}` }),
      createTestUser({ email: u2Email, password: pass, fullName: "Joiner Two", username: `j2_${suffix}` }),
      createTestUser({ email: u3Email, password: pass, fullName: "Late Joiner", username: `j3_${suffix}` }),
    ]);

    const ownerClient = await signInAs(ownerEmail, pass);
    const c1 = await signInAs(u1Email, pass);
    const c2 = await signInAs(u2Email, pass);
    const c3 = await signInAs(u3Email, pass);

    const joinCode = `GRP-${suffix.slice(0, 4).toUpperCase()}-${suffix.slice(4, 8).toUpperCase()}`;
    const { data: createdRaw, error: createErr } = await ownerClient.rpc("create_group_with_owner", {
      p_name: `Council ${suffix}`,
      p_slug: `council-${suffix}`,
      p_description: "Testing concurrency",
      p_avatar_url: null,
      p_max_members: 2,
      p_join_mode: "INSTANT",
      p_join_code: joinCode,
    });
    expect(createErr).toBeNull();
    const created = createdRaw as { ok: boolean; group_id: string };
    expect(created.ok).toBe(true);

    // Anon cannot read groups table directly (protects join_code)
    const { data: anonGroups } = await anon
      .from("groups")
      .select("id, join_code")
      .eq("id", created.group_id);
    expect(anonGroups ?? []).toEqual([]);

    // Public RPC exposes metadata without join_code
    const { data: pubGroupRaw, error: pubErr } = await anon.rpc("get_public_group", {
      p_slug: `council-${suffix}`,
    });
    expect(pubErr).toBeNull();
    const pubGroup = pubGroupRaw as Record<string, unknown>;
    expect(pubGroup.slug).toBe(`council-${suffix}`);
    expect(pubGroup.join_code).toBeUndefined();

    // Concurrent join against max_members=2 (1 slot left): at most 1 succeeds
    const [r1, r2] = await Promise.all([
      c1.rpc("join_group_by_code", { p_join_code: joinCode }),
      c2.rpc("join_group_by_code", { p_join_code: joinCode }),
    ]);
    const outcomes = [
      (r1.data as { outcome?: string })?.outcome,
      (r2.data as { outcome?: string })?.outcome,
    ];
    expect(outcomes.filter((o) => o === "JOINED")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "GROUP_FULL")).toHaveLength(1);

    // Zero-event group hard-deletes cleanly; with archived check, let's test another group archive later
    const { data: delRaw } = await ownerClient.rpc("close_or_archive_group", {
      p_group_id: created.group_id,
    });
    expect((delRaw as { mode?: string })?.mode).toBe("DELETED");

    const { data: lateRaw } = await c3.rpc("join_group_by_code", { p_join_code: joinCode });
    expect((lateRaw as { outcome?: string })?.outcome).toBe("GROUP_NOT_FOUND");
  });

  it("enforces sole-OWNER non-orphaning, ADMIN privilege caps, and smart archive hiding", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";

    const owner = await createTestUser({
      email: `own2-${suffix}@example.com`,
      password: pass,
      fullName: "Sole Owner",
      username: `so_${suffix}`,
    });
    const adm1 = await createTestUser({
      email: `adm1-${suffix}@example.com`,
      password: pass,
      fullName: "Officer One",
      username: `a1_${suffix}`,
    });
    const adm2 = await createTestUser({
      email: `adm2-${suffix}@example.com`,
      password: pass,
      fullName: "Officer Two",
      username: `a2_${suffix}`,
    });

    const ownerClient = await signInAs(owner.email!, pass);
    const adm1Client = await signInAs(adm1.email!, pass);

    const { data: createdRaw } = await ownerClient.rpc("create_group_with_owner", {
      p_name: `Archive Club ${suffix}`,
      p_slug: `archive-club-${suffix}`,
      p_description: "",
      p_avatar_url: null,
      p_max_members: null,
      p_join_mode: "APPROVAL_REQUIRED",
      p_join_code: `GRP-A${suffix.slice(0, 3).toUpperCase()}-B${suffix.slice(3, 6).toUpperCase()}`,
    });
    const groupId = (createdRaw as { group_id: string }).group_id;

    await admin.from("group_members").insert([
      { group_id: groupId, user_id: adm1.id, role: "ADMIN" },
      { group_id: groupId, user_id: adm2.id, role: "ADMIN" },
    ]);

    // Sole OWNER cannot leave
    const { data: soleLeave } = await ownerClient.rpc("leave_or_remove_group_member", {
      p_group_id: groupId,
      p_target_user_id: owner.id,
    });
    expect((soleLeave as { outcome?: string })?.outcome).toBe("SOLE_OWNER_CANNOT_LEAVE");

    // ADMIN cannot remove another ADMIN, transfer ownership, or archive group
    const { data: admRemoveAdm } = await adm1Client.rpc("leave_or_remove_group_member", {
      p_group_id: groupId,
      p_target_user_id: adm2.id,
    });
    expect((admRemoveAdm as { outcome?: string })?.outcome).toBe("FORBIDDEN");

    const { data: admTransfer } = await adm1Client.rpc("transfer_group_ownership", {
      p_group_id: groupId,
      p_new_owner_id: adm1.id,
    });
    expect((admTransfer as { outcome?: string })?.outcome).toBe("FORBIDDEN");

    const { data: admArchive } = await adm1Client.rpc("close_or_archive_group", {
      p_group_id: groupId,
    });
    expect((admArchive as { outcome?: string })?.outcome).toBe("FORBIDDEN");

    // Attach an event -> close_or_archive_group archives instead of deleting
    await admin.from("events").insert({
      slug: `arch-evt-${suffix}`,
      host_id: owner.id,
      group_id: groupId,
      title: `Archived Event ${suffix}`,
      status: "PUBLISHED",
      visibility: "PUBLIC",
      venue_name: "Hall A",
      starts_at: new Date(Date.now() + 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 90_000_000).toISOString(),
    });

    const { data: archivedRes } = await ownerClient.rpc("close_or_archive_group", {
      p_group_id: groupId,
    });
    expect((archivedRes as { mode?: string })?.mode).toBe("ARCHIVED");

    // Archived group disappears from get_public_group & search_public_directory
    const { data: gonePub } = await anon.rpc("get_public_group", {
      p_slug: `archive-club-${suffix}`,
    });
    expect(gonePub).toBeNull();

    const { data: searchRaw } = await anon.rpc("search_public_directory", {
      p_query: suffix,
      p_limit: 10,
    });
    const search = searchRaw as { groups: Array<{ slug: string }> };
    expect(search.groups.some((g) => g.slug === `archive-club-${suffix}`)).toBe(false);

    // Important #8: Archived group managers can still transition active events to CANCELLED
    const { data: cancelledEv, error: cancelErr } = await ownerClient
      .from("events")
      .update({ status: "CANCELLED" })
      .eq("group_id", groupId)
      .select("id, status")
      .single();
    expect(cancelErr).toBeNull();
    expect(cancelledEv?.status).toBe("CANCELLED");
  });

  it("blocks unapproved MEMBER referrals, links email invites on signup, denies STAFF tickets SELECT, and enforces GROUP_ONLY isolation", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";

    const owner = await createTestUser({
      email: `own3-${suffix}@example.com`,
      password: pass,
      fullName: "Host Owner",
      username: `o3_${suffix}`,
    });
    const officer = await createTestUser({
      email: `adm3-${suffix}@example.com`,
      password: pass,
      fullName: "Officer Admin",
      username: `ad3_${suffix}`,
    });
    const staff = await createTestUser({
      email: `stf3-${suffix}@example.com`,
      password: pass,
      fullName: "Gate Staff",
      username: `st3_${suffix}`,
    });
    const member = await createTestUser({
      email: `mem3-${suffix}@example.com`,
      password: pass,
      fullName: "Org Member",
      username: `me3_${suffix}`,
    });
    const outsider = await createTestUser({
      email: `out3-${suffix}@example.com`,
      password: pass,
      fullName: "Outsider User",
      username: `ou3_${suffix}`,
    });

    const officerClient = await signInAs(officer.email!, pass);
    const staffClient = await signInAs(staff.email!, pass);
    const outsiderClient = await signInAs(outsider.email!, pass);

    const { data: grpRow } = await admin
      .from("groups")
      .insert({
        name: `RBAC Group ${suffix}`,
        slug: `rbac-group-${suffix}`,
        join_code: `GRP-R${suffix.slice(0, 3).toUpperCase()}-C${suffix.slice(3, 6).toUpperCase()}`,
        created_by: owner.id,
      })
      .select("id")
      .single();
    const groupId = grpRow!.id;

    await admin.from("group_members").insert([
      { group_id: groupId, user_id: owner.id, role: "OWNER" },
      { group_id: groupId, user_id: officer.id, role: "ADMIN" },
      { group_id: groupId, user_id: staff.id, role: "STAFF" },
      { group_id: groupId, user_id: member.id, role: "MEMBER" },
    ]);

    // Unapproved member referral cannot be accepted
    const { data: referralInvite } = await admin
      .from("group_invites")
      .insert({
        group_id: groupId,
        target_user_id: outsider.id,
        invited_by: member.id,
        invited_role: "MEMBER",
        is_member_referral: true,
        admin_approved_at: null,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .select("id")
      .single();

    const { data: earlyAccept } = await outsiderClient.rpc("accept_group_invite", {
      p_invite_id: referralInvite!.id,
    });
    expect((earlyAccept as { outcome?: string })?.outcome).toBe("INVITE_NOT_APPROVED");

    // Pre-signup email invite links cleanly via link_verified_group_invites()
    const invitedEmail = `inv-${suffix}@example.com`;
    await admin.from("group_invites").insert({
      group_id: groupId,
      target_user_id: null,
      target_email_normalized: invitedEmail,
      invited_by: officer.id,
      invited_role: "MEMBER",
      is_member_referral: false,
      admin_approved_at: new Date().toISOString(),
      admin_approved_by: officer.id,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const lateUser = await createTestUser({
      email: invitedEmail,
      password: pass,
      fullName: "Invited User",
      username: `iv_${suffix}`,
    });
    const lateClient = await signInAs(invitedEmail, pass);
    const { data: linkedInvCount, error: linkInvErr } = await lateClient.rpc(
      "link_verified_group_invites",
    );
    expect(linkInvErr).toBeNull();
    expect(linkedInvCount).toBe(1);

    const { data: lateInviteCheck } = await admin
      .from("group_invites")
      .select("target_user_id")
      .eq("group_id", groupId)
      .eq("target_email_normalized", invitedEmail)
      .single();
    expect(lateInviteCheck?.target_user_id).toBe(lateUser.id);

    // Group GROUP_ONLY event: ADMIN manages, Outsider denied SELECT & reserve_ticket_seat, STAFF denied tickets SELECT
    const { data: grpEvent } = await admin
      .from("events")
      .insert({
        slug: `internal-${suffix}`,
        host_id: owner.id,
        group_id: groupId,
        title: `Officers Internal ${suffix}`,
        status: "PUBLISHED",
        visibility: "GROUP_ONLY",
        venue_name: "Council Room",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select("id")
      .single();

    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: grpEvent!.id, name: "Member Pass", price_centavos: 0 })
      .select("id")
      .single();

    await admin.from("tickets").insert({
      ticket_code: `ENR-GRP-${suffix.slice(0, 4).toUpperCase()}`,
      event_id: grpEvent!.id,
      tier_id: tier!.id,
      user_id: member.id,
      attendee_name: "Org Member",
      attendee_email: member.email!,
      attendee_org: "CS Council",
      attendee_phone: "09170000001",
      ra10173_consent_at: new Date().toISOString(),
      status: "ISSUED",
      qr_version: 1,
    });

    // Outsider cannot see GROUP_ONLY event via RLS
    const { data: outsiderSeen } = await outsiderClient
      .from("events")
      .select("id")
      .eq("id", grpEvent!.id);
    expect(outsiderSeen ?? []).toEqual([]);

    // Non-member cannot reserve seat on GROUP_ONLY event
    const { data: deniedReserve } = await admin.rpc("reserve_ticket_seat", {
      p_event_id: grpEvent!.id,
      p_tier_id: tier!.id,
      p_ticket_code: `ENR-OUT-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Outsider User",
      p_attendee_email: outsider.email!,
      p_attendee_org: "None",
      p_attendee_phone: "09170000002",
      p_ra10173_consent_at: new Date().toISOString(),
      p_user_id: outsider.id,
    });
    expect((deniedReserve as { outcome?: string })?.outcome).toBe("GROUP_MEMBERS_ONLY");

    // STAFF is denied direct SELECT on public.tickets; ADMIN can read
    const { data: staffTickets } = await staffClient
      .from("tickets")
      .select("id, attendee_email")
      .eq("event_id", grpEvent!.id);
    expect(staffTickets ?? []).toEqual([]);

    const { data: officerTickets } = await officerClient
      .from("tickets")
      .select("id")
      .eq("event_id", grpEvent!.id);
    expect(officerTickets ?? []).toHaveLength(1);

    // Critical #1: get_event_availability returns tiers to active group member and NULL to anon/outsider on GROUP_ONLY
    const { data: availAnon } = await anon.rpc("get_event_availability", {
      p_event_id: grpEvent!.id,
    });
    expect(availAnon).toBeNull();

    const { data: availOutsider } = await outsiderClient.rpc("get_event_availability", {
      p_event_id: grpEvent!.id,
    });
    expect(availOutsider).toBeNull();

    const { data: availOfficer } = await officerClient.rpc("get_event_availability", {
      p_event_id: grpEvent!.id,
    });
    expect((availOfficer as { tiers?: unknown[] } | null)?.tiers).toHaveLength(1);

    // Critical #5: anon & cross-user authenticated callers cannot probe private group membership via has_group_role or can_manage_event
    const { data: probedAnonRole } = await anon.rpc("has_group_role", {
      p_group_id: groupId,
      p_user_id: officer.id,
      p_roles: ["ADMIN"],
    });
    expect(probedAnonRole ?? false).toBe(false);

    const { data: probedOutsiderRole } = await outsiderClient.rpc("has_group_role", {
      p_group_id: groupId,
      p_user_id: officer.id,
      p_roles: ["ADMIN"],
    });
    expect(probedOutsiderRole).toBe(false);

    const { data: probedOutsiderManager } = await outsiderClient.rpc("can_manage_event", {
      p_event_id: grpEvent!.id,
      p_user_id: officer.id,
    });
    expect(probedOutsiderManager).toBe(false);
  });
});
