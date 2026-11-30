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

describe("Phase 2A Accounts, Guest Linking, Storage RLS & Privacy Profiles", () => {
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

  async function createTestUser(opts: {
    email: string;
    password: string;
    fullName: string;
    username?: string;
    emailConfirm?: boolean;
  }) {
    const { data, error } = await admin.auth.admin.createUser({
      email: opts.email,
      password: opts.password,
      email_confirm: opts.emailConfirm ?? true,
      user_metadata: {
        full_name: opts.fullName,
        ...(opts.username ? { username: opts.username } : {}),
      },
    });
    if (error || !data.user) {
      throw new Error(`Failed to create user: ${error?.message}`);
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

  it("retroactively links unowned guest tickets matching confirmed email and never overwrites existing user_id", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const host = await createTestUser({
      email: `host-link-${suffix}@example.com`,
      password: pass,
      fullName: "Host Link",
      username: `host_link_${suffix}`,
    });
    const otherUser = await createTestUser({
      email: `other-${suffix}@example.com`,
      password: pass,
      fullName: "Other Owner",
      username: `other_${suffix}`,
    });

    const { data: ev } = await admin
      .from("events")
      .insert({
        slug: `link-ev-${suffix}`,
        host_id: host.id,
        title: "Link Test Event",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();

    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: ev.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    const guestEmail = `guest-link-${suffix}@example.com`;
    // 1. Unowned guest ticket
    const r1 = await admin.rpc("reserve_ticket_seat", {
      p_event_id: ev.id,
      p_tier_id: tier.id,
      p_ticket_code: `ENR-LNK1-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Guest One",
      p_attendee_email: `  GUEST-LINK-${suffix}@Example.COM `,
      p_attendee_org: "Org",
      p_attendee_phone: "09170000101",
      p_ra10173_consent_at: new Date().toISOString(),
    });
    const unownedId = (r1.data as { ticket_id: string }).ticket_id;

    // 2. Second event ticket owned by another user with same email (must NOT be overwritten)
    const { data: ev2 } = await admin
      .from("events")
      .insert({
        slug: `link-ev2-${suffix}`,
        host_id: host.id,
        title: "Link Test Event 2",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Test Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      })
      .select()
      .single();
    const { data: tier2 } = await admin
      .from("ticket_tiers")
      .insert({ event_id: ev2.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    const r2 = await admin.rpc("reserve_ticket_seat", {
      p_event_id: ev2.id,
      p_tier_id: tier2.id,
      p_ticket_code: `ENR-LNK2-${suffix.slice(0, 4).toUpperCase()}`,
      p_attendee_name: "Guest Two",
      p_attendee_email: guestEmail,
      p_attendee_org: "Org",
      p_attendee_phone: "09170000102",
      p_ra10173_consent_at: new Date().toISOString(),
      p_user_id: otherUser.id,
    });
    const alreadyOwnedId = (r2.data as { ticket_id: string }).ticket_id;

    // 3. Unconfirmed user cannot call link_verified_guest_tickets via anon (or unconfirmed)
    const anonCall = await anon.rpc("link_verified_guest_tickets");
    expect(anonCall.error).not.toBeNull();

    // 4. Create & sign in confirmed user matching guestEmail
    const attendee = await createTestUser({
      email: guestEmail,
      password: pass,
      fullName: "Verified Attendee",
      username: `att_${suffix}`,
      emailConfirm: true,
    });
    const attClient = await signInAsUser(guestEmail, pass);
    const { data: linkedCount, error: linkErr } = await attClient.rpc(
      "link_verified_guest_tickets",
    );
    expect(linkErr).toBeNull();
    expect(linkedCount).toBe(1);

    const { data: t1 } = await admin.from("tickets").select("user_id").eq("id", unownedId).single();
    const { data: t2 } = await admin
      .from("tickets")
      .select("user_id")
      .eq("id", alreadyOwnedId)
      .single();
    expect(t1?.user_id).toBe(attendee.id);
    expect(t2?.user_id).toBe(otherUser.id);

    // 5. Idempotent second call returns 0
    const { data: secondCount } = await attClient.rpc("link_verified_guest_tickets");
    expect(secondCount).toBe(0);
  });

  it("enforces privacy-first public profiles (no email, private attended events unless opted in, solo-only hosted)", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const orgEmail = `priv-org-${suffix}@example.com`;
    const orgUser = await createTestUser({
      email: orgEmail,
      password: pass,
      fullName: "Private Organizer",
      username: `org_${suffix}`,
    });

    const { data: realGroup } = await admin
      .from("groups")
      .insert({
        name: `Solo Privacy Group ${suffix}`,
        slug: `solo-prv-${suffix}`,
        join_code: `GRP-P${suffix.slice(0, 3).toUpperCase()}-V${suffix.slice(3, 6).toUpperCase()}`,
        created_by: orgUser.id,
      })
      .select("id")
      .single();

    // Solo public event vs Group-hosted public event
    await admin.from("events").insert([
      {
        slug: `solo-pub-${suffix}`,
        host_id: orgUser.id,
        group_id: null,
        title: "Solo Public Summit",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Rizal Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      },
      {
        slug: `grp-pub-${suffix}`,
        host_id: orgUser.id,
        group_id: realGroup!.id,
        title: "Group Hosted Hidden From Solo Profile",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Council Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      },
    ]);

    const { data: soloEvent } = await admin
      .from("events")
      .select("id")
      .eq("slug", `solo-pub-${suffix}`)
      .single();
    const { data: tier } = await admin
      .from("ticket_tiers")
      .insert({ event_id: soloEvent!.id, name: "GA", price_centavos: 0 })
      .select()
      .single();

    await admin.from("tickets").insert({
      ticket_code: `ENR-PRV1-${suffix.slice(0, 4).toUpperCase()}`,
      event_id: soloEvent!.id,
      tier_id: tier!.id,
      user_id: orgUser.id,
      attendee_name: "Private Organizer",
      attendee_email: orgEmail,
      attendee_phone: "09170000201",
      ra10173_consent_at: new Date().toISOString(),
      status: "ISSUED",
      qr_version: 1,
    });

    // Default private attended_events + zero email
    const { data: profileJson, error: profErr } = await anon.rpc("get_public_profile", {
      p_username: `ORG_${suffix.toUpperCase()}`,
    });
    expect(profErr).toBeNull();
    const profile = profileJson as {
      email?: string;
      username: string;
      show_events_attended: boolean;
      hosted_events: Array<{ slug: string }>;
      attended_events: Array<{ slug: string }>;
    };
    expect(profile.email).toBeUndefined();
    expect(JSON.stringify(profile)).not.toContain(orgEmail);
    expect(profile.show_events_attended).toBe(false);
    expect(profile.hosted_events.map((e) => e.slug)).toEqual([`solo-pub-${suffix}`]);
    expect(profile.attended_events).toEqual([]);

    // Opt-in reveals attended_events
    await admin.from("profiles").update({ show_events_attended: true }).eq("id", orgUser.id);
    const { data: optedInJson } = await anon.rpc("get_public_profile", {
      p_username: `org_${suffix}`,
    });
    const optedIn = optedInJson as typeof profile;
    expect(optedIn.show_events_attended).toBe(true);
    expect(optedIn.attended_events.map((e) => e.slug)).toEqual([`solo-pub-${suffix}`]);
  });

  it("enforces case-insensitive username uniqueness and email-free directory search", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const u1Email = `u1-${suffix}@example.com`;
    const u2Email = `u2-${suffix}@example.com`;
    const u1 = await createTestUser({
      email: u1Email,
      password: pass,
      fullName: `Searchable Org ${suffix}`,
      username: `alpha_${suffix}`,
    });
    const u2 = await createTestUser({
      email: u2Email,
      password: pass,
      fullName: "Second User",
    });

    const { error: dupErr } = await admin
      .from("profiles")
      .update({ username: `ALPHA_${suffix}` })
      .eq("id", u2.id);
    expect(dupErr).not.toBeNull();

    await admin.from("events").insert([
      {
        slug: `pub-dir-${suffix}`,
        host_id: u1.id,
        title: `SearchHit Summit ${suffix}`,
        status: "PUBLISHED",
        visibility: "PUBLIC",
        venue_name: "Open Hall",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      },
      {
        slug: `unlisted-dir-${suffix}`,
        host_id: u1.id,
        title: `SearchHit Unlisted ${suffix}`,
        status: "PUBLISHED",
        visibility: "UNLISTED",
        venue_name: "Private Room",
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      },
    ]);

    const { data: searchJson, error: searchErr } = await anon.rpc("search_public_directory", {
      p_query: suffix,
      p_limit: 10,
    });
    expect(searchErr).toBeNull();
    const search = searchJson as {
      events: Array<{ slug: string }>;
      organizers: Array<{ username: string; email?: string }>;
    };
    expect(search.events.map((e) => e.slug)).toEqual([`pub-dir-${suffix}`]);
    expect(search.organizers.some((o) => o.username === `alpha_${suffix}`)).toBe(true);
    expect(JSON.stringify(search)).not.toContain(u1Email);

    const { data: handleJson, error: handleErr } = await anon.rpc("search_public_directory", {
      p_query: `@alpha_${suffix}`,
      p_limit: 10,
    });
    expect(handleErr).toBeNull();
    const handleSearch = handleJson as {
      organizers: Array<{ username: string }>;
    };
    expect(handleSearch.organizers.some((o) => o.username === `alpha_${suffix}`)).toBe(true);

    const { data: underscoreJson, error: underscoreErr } = await anon.rpc(
      "search_public_directory",
      {
        p_query: `alpha_${suffix}`,
        p_limit: 10,
      },
    );
    expect(underscoreErr).toBeNull();
    const underscoreSearch = underscoreJson as {
      organizers: Array<{ username: string }>;
    };
    expect(underscoreSearch.organizers.some((o) => o.username === `alpha_${suffix}`)).toBe(true);
    expect(JSON.stringify(handleSearch)).not.toContain(u1Email);
  });

  it("blocks direct client writes to public-media and all direct reads/writes on private payment-proofs", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const userEmail = `stor-${suffix}@example.com`;
    await createTestUser({ email: userEmail, password: pass, fullName: "Storage User" });
    const authed = await signInAsUser(userEmail, pass);

    const sampleBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    const anonPubUpload = await anon.storage
      .from("public-media")
      .upload(`avatars/${suffix}.png`, sampleBytes, { contentType: "image/png" });
    expect(anonPubUpload.error).not.toBeNull();

    const authPubUpload = await authed.storage
      .from("public-media")
      .upload(`avatars/${suffix}.png`, sampleBytes, { contentType: "image/png" });
    expect(authPubUpload.error).not.toBeNull();

    const authPrivUpload = await authed.storage
      .from("payment-proofs")
      .upload(`proofs/${suffix}.png`, sampleBytes, { contentType: "image/png" });
    expect(authPrivUpload.error).not.toBeNull();

    // Admin upload succeeds; anon/authed cannot download from private payment-proofs
    const adminPrivUpload = await admin.storage
      .from("payment-proofs")
      .upload(`proofs/${suffix}.png`, sampleBytes, { contentType: "image/png" });
    expect(adminPrivUpload.error).toBeNull();

    const anonDownload = await anon.storage.from("payment-proofs").download(`proofs/${suffix}.png`);
    expect(anonDownload.error).not.toBeNull();

    const authDownload = await authed.storage
      .from("payment-proofs")
      .download(`proofs/${suffix}.png`);
    expect(authDownload.error).not.toBeNull();
  });

  it("blocks direct PostgREST profile updates to unowned avatar_url or spoofed email", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const pass = "EnRowTestPass2026!";
    const userEmail = `profguard-${suffix}@example.com`;
    const createdUser = await createTestUser({
      email: userEmail,
      password: pass,
      fullName: "Profile Guard User",
      username: `pg_${suffix}`,
      emailConfirm: true,
    });
    const authed = await signInAsUser(userEmail, pass);

    // 1. Direct external avatar pixel via PostgREST MUST fail
    const evilAvatarRes = await authed
      .from("profiles")
      .update({ avatar_url: "https://evil.example.com/tracker.png" })
      .eq("id", createdUser.id);
    expect(evilAvatarRes.error).not.toBeNull();

    // 2. Direct email spoofing via PostgREST MUST fail
    const spoofEmailRes = await authed
      .from("profiles")
      .update({ email: `victim-${suffix}@example.com` })
      .eq("id", createdUser.id);
    expect(spoofEmailRes.error).not.toBeNull();

    // 3. Owned public-media avatar URL succeeds
    const validAvatarUrl = `http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/${createdUser.id}/avatar.webp`;
    const validRes = await authed
      .from("profiles")
      .update({ avatar_url: validAvatarUrl })
      .eq("id", createdUser.id);
    expect(validRes.error).toBeNull();
  });
});
