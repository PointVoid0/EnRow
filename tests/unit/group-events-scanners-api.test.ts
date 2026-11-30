// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimiterForTests } from "@/lib/server/auth/rate-limit";

const mockGetUser = vi.fn();
const mockAdminRpc = vi.fn();
const mockRequireEventHost = vi.fn();

const mockGroupMemberRoleMaybeSingle = vi.fn();
const mockGroupMaybeSingle = vi.fn();
const mockEventInsertSingle = vi.fn();
const mockEventSelectMaybeSingle = vi.fn();
const mockEventUpdateSingle = vi.fn();
const mockProfileMaybeSingle = vi.fn();
const mockScannerListOrder = vi.fn();
const mockScannerExistingMaybeSingle = vi.fn();
const mockScannerInsertSingle = vi.fn();
const mockScannerRevokeIs = vi.fn();

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: vi.fn((cb: () => unknown) => cb()) };
});

vi.mock("@/lib/server/auth/host-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/auth/host-auth")>();
  return {
    ...actual,
    requireEventHost: (...args: unknown[]) => mockRequireEventHost(...args),
  };
});

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchTicketIssuedEmail: vi.fn().mockResolvedValue(undefined),
  dispatchPendingApprovalEmail: vi.fn().mockResolvedValue(undefined),
  dispatchRecoveryEmail: vi.fn().mockResolvedValue(undefined),
  dispatchBulkEventNotice: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/server/tickets/status-token", () => ({
  createTicketStatusToken: vi.fn().mockResolvedValue("rec-token"),
  hasRecentRecoveryToken: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: vi.fn((table: string) => {
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockGroupMemberRoleMaybeSingle })),
            })),
          })),
        };
      }
      if (table === "groups") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockGroupMaybeSingle })),
          })),
        };
      }
      if (table === "events") {
        return {
          insert: vi.fn(() => ({
            select: vi.fn(() => ({ single: mockEventInsertSingle })),
          })),
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockEventSelectMaybeSingle })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({ single: mockEventUpdateSingle })),
            })),
          })),
        };
      }
      if (table === "ticket_tiers") {
        return {
          insert: vi.fn(() => ({
            select: vi.fn().mockResolvedValue({ data: [{ id: "tier-1", name: "General" }], error: null }),
          })),
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            })),
          })),
        };
      }
      return {};
    }),
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    rpc: mockAdminRpc,
    from: vi.fn((table: string) => {
      if (table === "events") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockEventSelectMaybeSingle })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            ilike: vi.fn(() => ({ maybeSingle: mockProfileMaybeSingle })),
          })),
        };
      }
      if (table === "event_scanners") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockScannerExistingMaybeSingle })),
              is: vi.fn(() => ({ order: mockScannerListOrder })),
            })),
          })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({ single: mockScannerInsertSingle })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ is: mockScannerRevokeIs })),
            })),
          })),
        };
      }
      return {};
    }),
  })),
}));

vi.mock("@/lib/env", () => ({
  getPublicEnv: vi.fn(() => ({
    NEXT_PUBLIC_APP_NAME: "EnRow",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-demo-key",
  })),
}));

import { POST as createEventPost } from "@/app/api/events/route";
import { PATCH as patchEvent } from "@/app/api/events/[eventId]/route";
import { POST as registerEventPost } from "@/app/api/events/[eventId]/register/route";
import { GET as listScannersGet, POST as addScannerPost } from "@/app/api/events/[eventId]/scanners/route";
import { DELETE as removeScannerDelete } from "@/app/api/events/[eventId]/scanners/[scannerUserId]/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SCANNER_USER_ID = "11111111-1111-4111-8111-111111111113";
const GROUP_ID = "55555555-5555-4555-8555-555555555551";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const TIER_ID = "33333333-3333-4333-8333-333333333333";

const validCreatePayload = {
  title: "Officers Sync",
  slug: "officers-sync-2026",
  description: "Internal officers planning",
  visibility: "GROUP_ONLY",
  groupId: GROUP_ID,
  bannerUrl: `http://127.0.0.1:54321/storage/v1/object/public/public-media/event-banners/${USER_ID}/hero.webp`,
  requiresApproval: false,
  maxCapacity: 50,
  venueName: "Room 302",
  venueAddress: "Quezon City",
  timezone: "Asia/Manila",
  startsAt: "2026-12-10T10:00:00+08:00",
  endsAt: "2026-12-10T12:00:00+08:00",
  tiers: [{ name: "Member Pass", description: "Entry", maxCapacity: 50 }],
};

describe("Phase 2B Group-Hosted Events, GROUP_ONLY Registration, Banners & @username Scanners", () => {
  beforeEach(() => {
    resetRateLimiterForTests();
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: USER_ID, email: "officer@example.com" } },
    });
    mockGroupMemberRoleMaybeSingle.mockResolvedValue({ data: { role: "ADMIN" }, error: null });
    mockGroupMaybeSingle.mockResolvedValue({ data: { id: GROUP_ID, archived_at: null }, error: null });
    mockEventInsertSingle.mockResolvedValue({
      data: { id: EVENT_ID, group_id: GROUP_ID, visibility: "GROUP_ONLY", banner_url: validCreatePayload.bannerUrl },
      error: null,
    });
    mockEventSelectMaybeSingle.mockResolvedValue({
      data: {
        id: EVENT_ID,
        host_id: USER_ID,
        group_id: GROUP_ID,
        visibility: "GROUP_ONLY",
        status: "PUBLISHED",
        starts_at: "2026-12-10T10:00:00+08:00",
        ends_at: "2026-12-10T12:00:00+08:00",
        venue_name: "Room 302",
      },
      error: null,
    });
    mockEventUpdateSingle.mockResolvedValue({
      data: { id: EVENT_ID, group_id: GROUP_ID, visibility: "GROUP_ONLY", banner_url: validCreatePayload.bannerUrl, status: "PUBLISHED" },
      error: null,
    });
    mockRequireEventHost.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      event: { id: EVENT_ID, host_id: USER_ID, group_id: GROUP_ID },
    });
    mockProfileMaybeSingle.mockResolvedValue({
      data: { id: SCANNER_USER_ID, username: "jamie_cruz", full_name: "Jamie Cruz" },
      error: null,
    });
    mockScannerListOrder.mockResolvedValue({ data: [], error: null });
    mockScannerExistingMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockScannerInsertSingle.mockResolvedValue({
      data: { id: "scan-row-1", event_id: EVENT_ID, user_id: SCANNER_USER_ID, created_at: "2026-11-30T00:00:00Z" },
      error: null,
    });
    mockScannerRevokeIs.mockResolvedValue({ error: null });
  });

  it("validates group OWNER/ADMIN role, non-archived group, and event-banners URL on POST /api/events", async () => {
    mockGroupMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "STAFF" }, error: null });
    const staffBlocked = await createEventPost(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validCreatePayload),
      }),
    );
    expect(staffBlocked.status).toBe(403);

    mockGroupMaybeSingle.mockResolvedValueOnce({ data: { id: GROUP_ID, archived_at: "2026-11-30T00:00:00Z" }, error: null });
    const archivedBlocked = await createEventPost(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validCreatePayload),
      }),
    );
    expect(archivedBlocked.status).toBe(409);

    const badBanner = await createEventPost(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...validCreatePayload, bannerUrl: "https://evil.example.com/x.png" }),
      }),
    );
    expect(badBanner.status).toBe(400);

    const created = await createEventPost(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validCreatePayload),
      }),
    );
    expect(created.status).toBe(201);
  });

  it("blocks GROUP_ONLY visibility on personal events and validates bannerUrl on PATCH /api/events/[eventId]", async () => {
    mockEventSelectMaybeSingle.mockResolvedValueOnce({
      data: {
        id: EVENT_ID,
        host_id: USER_ID,
        group_id: null,
        visibility: "PUBLIC",
        status: "PUBLISHED",
        starts_at: "2026-12-10T10:00:00+08:00",
        ends_at: "2026-12-10T12:00:00+08:00",
        venue_name: "Hall A",
      },
      error: null,
    });
    const personalGroupOnly = await patchEvent(
      new Request(`http://localhost/api/events/${EVENT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ visibility: "GROUP_ONLY" }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(personalGroupOnly.status).toBe(400);

    const badBanner = await patchEvent(
      new Request(`http://localhost/api/events/${EVENT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bannerUrl: "https://evil.example.com/banner.png" }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(badBanner.status).toBe(400);

    const okPatch = await patchEvent(
      new Request(`http://localhost/api/events/${EVENT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bannerUrl: validCreatePayload.bannerUrl }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(okPatch.status).toBe(200);

    // Important #1 & #2: co-manager keeping existing teammate-uploaded banner succeeds; unrelated user gets 403
    const teammateBanner =
      "http://127.0.0.1:54321/storage/v1/object/public/public-media/event-banners/other-owner/shared.webp";
    mockEventSelectMaybeSingle.mockResolvedValueOnce({
      data: {
        id: EVENT_ID,
        host_id: "other-owner",
        group_id: GROUP_ID,
        banner_url: teammateBanner,
        visibility: "GROUP_ONLY",
        status: "PUBLISHED",
        starts_at: "2026-12-10T10:00:00+08:00",
        ends_at: "2026-12-10T12:00:00+08:00",
        venue_name: "Room 302",
      },
      error: null,
    });
    const keepSharedBanner = await patchEvent(
      new Request(`http://localhost/api/events/${EVENT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bannerUrl: teammateBanner }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(keepSharedBanner.status).toBe(200);

    mockGroupMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "STAFF" }, error: null });
    const staffPatch = await patchEvent(
      new Request(`http://localhost/api/events/${EVENT_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Hijack" }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(staffPatch.status).toBe(403);
  });

  it("enforces auth, member check, and locked email on GROUP_ONLY registration", async () => {
    const regBody = {
      tierId: TIER_ID,
      attendeeName: "Officer User",
      attendeeEmail: "spoofed@example.com",
      attendeeOrg: "CS Council",
      attendeePhone: "09171234567",
      ra10173Consent: true,
    };

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const unauth = await registerEventPost(
      new Request(`http://localhost/api/events/${EVENT_ID}/register`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.60" },
        body: JSON.stringify(regBody),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(unauth.status).toBe(401);

    mockAdminRpc.mockResolvedValueOnce({ data: { outcome: "GROUP_MEMBERS_ONLY" }, error: null });
    const nonMember = await registerEventPost(
      new Request(`http://localhost/api/events/${EVENT_ID}/register`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.61" },
        body: JSON.stringify(regBody),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(nonMember.status).toBe(403);
    expect(mockAdminRpc).toHaveBeenCalledWith(
      "reserve_ticket_seat",
      expect.objectContaining({
        p_attendee_email: "officer@example.com",
        p_user_id: USER_ID,
      }),
    );
  });

  it("manages @username account scanners via GET/POST/DELETE with requireEventHost", async () => {
    mockRequireEventHost.mockResolvedValueOnce({ ok: false, status: 403, error: "Forbidden" });
    const forbidden = await listScannersGet(new Request(`http://localhost/api/events/${EVENT_ID}/scanners`), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(forbidden.status).toBe(403);

    mockProfileMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const missingUser = await addScannerPost(
      new Request(`http://localhost/api/events/${EVENT_ID}/scanners`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "@nobody_here" }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(missingUser.status).toBe(404);

    const added = await addScannerPost(
      new Request(`http://localhost/api/events/${EVENT_ID}/scanners`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "@jamie_cruz" }),
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(added.status).toBe(201);

    const listed = await listScannersGet(new Request(`http://localhost/api/events/${EVENT_ID}/scanners`), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(listed.status).toBe(200);

    const removed = await removeScannerDelete(
      new Request(`http://localhost/api/events/${EVENT_ID}/scanners/${SCANNER_USER_ID}`),
      { params: Promise.resolve({ eventId: EVENT_ID, scannerUserId: SCANNER_USER_ID }) },
    );
    expect(removed.status).toBe(200);
  });
});
