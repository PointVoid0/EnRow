// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockCookiesGet = vi.fn();
const mockAdminRpc = vi.fn();
const mockEventMaybeSingle = vi.fn();
const mockMemberMaybeSingle = vi.fn();
const mockScannerMaybeSingle = vi.fn();
const mockProfileMaybeSingle = vi.fn();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    rpc: mockAdminRpc,
    from: vi.fn((table: string) => {
      if (table === "events") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockEventMaybeSingle,
            })),
          })),
        };
      }
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: mockMemberMaybeSingle,
              })),
            })),
          })),
        };
      }
      if (table === "event_scanners") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  maybeSingle: mockScannerMaybeSingle,
                })),
              })),
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockProfileMaybeSingle,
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

import { createEventSchema } from "@/lib/validation/schemas";
import { requireEventHost } from "@/lib/server/auth/host-auth";
import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";

const EVENT_ID = "22222222-2222-4222-8222-222222222224";
const GROUP_ID = "55555555-5555-4555-8555-555555555551";

describe("Phase 2B Group RBAC, Schemas & Upload URL Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-officer", email: "officer@example.com" } } });
    mockEventMaybeSingle.mockResolvedValue({
      data: {
        id: EVENT_ID,
        host_id: "user-owner",
        group_id: GROUP_ID,
        status: "PUBLISHED",
      },
      error: null,
    });
    mockMemberMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockScannerMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockProfileMaybeSingle.mockResolvedValue({ data: { full_name: "Carlo Mendoza" }, error: null });
    mockAdminRpc.mockResolvedValue({ data: false, error: null });
    mockCookiesGet.mockReturnValue(undefined);
  });

  it("requires groupId when event visibility is GROUP_ONLY", () => {
    const missingGroup = createEventSchema.safeParse({
      title: "Officers Internal Sync",
      slug: "officers-sync",
      visibility: "GROUP_ONLY",
      venueName: "Room 204",
      startsAt: "2027-04-01T09:00:00+08:00",
      endsAt: "2027-04-01T11:00:00+08:00",
      tiers: [{ name: "Member", maxCapacity: 30, priceCentavos: 0 }],
    });
    expect(missingGroup.success).toBe(false);

    const validGroup = createEventSchema.safeParse({
      title: "Officers Internal Sync",
      slug: "officers-sync",
      visibility: "GROUP_ONLY",
      groupId: GROUP_ID,
      venueName: "Room 204",
      startsAt: "2027-04-01T09:00:00+08:00",
      endsAt: "2027-04-01T11:00:00+08:00",
      tiers: [{ name: "Member", maxCapacity: 30, priceCentavos: 0 }],
    });
    expect(validGroup.success).toBe(true);
  });

  it("validates public-media upload URLs strictly to caller's own folder without traversal", () => {
    expect(
      isOwnedPublicMediaUrl(
        "http://127.0.0.1:54321/storage/v1/object/public/public-media/group-avatars/user-1/logo.webp",
        "group-avatars",
        "user-1",
      ),
    ).toBe(true);

    expect(
      isOwnedPublicMediaUrl(
        "http://127.0.0.1:54321/storage/v1/object/public/public-media/event-banners/user-2/b.webp",
        "event-banners",
        "user-1",
      ),
    ).toBe(false);

    expect(
      isOwnedPublicMediaUrl(
        "http://127.0.0.1:54321/storage/v1/object/public/public-media/group-avatars/user-1/../other/x.webp",
        "group-avatars",
        "user-1",
      ),
    ).toBe(false);

    expect(
      isOwnedPublicMediaUrl("https://evil.example.com/public-media/avatars/user-1/x.webp", "avatars", "user-1"),
    ).toBe(false);
  });

  it("grants requireEventHost to group OWNER/ADMIN via can_manage_event and denies STAFF/MEMBER", async () => {
    mockAdminRpc.mockResolvedValueOnce({ data: true, error: null });
    const allowed = await requireEventHost(EVENT_ID);
    expect(allowed.ok).toBe(true);
    expect(mockAdminRpc).toHaveBeenCalledWith("can_manage_event", {
      p_event_id: EVENT_ID,
      p_user_id: "user-officer",
    });

    mockAdminRpc.mockResolvedValueOnce({ data: false, error: null });
    const denied = await requireEventHost(EVENT_ID);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.status).toBe(403);
    }
  });

  it("grants authorizeScannerForEvent to group STAFF (SCANNER), OWNER/ADMIN (HOST), and denies MEMBER", async () => {
    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const adminScan = await authorizeScannerForEvent(EVENT_ID);
    expect(adminScan.ok).toBe(true);
    if (adminScan.ok) {
      expect(adminScan.role).toBe("HOST");
    }

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "STAFF" }, error: null });
    const staffScan = await authorizeScannerForEvent(EVENT_ID);
    expect(staffScan.ok).toBe(true);
    if (staffScan.ok) {
      expect(staffScan.role).toBe("SCANNER");
    }

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "MEMBER" }, error: null });
    const memberDenied = await authorizeScannerForEvent(EVENT_ID);
    expect(memberDenied.ok).toBe(false);
    if (!memberDenied.ok) {
      expect(memberDenied.status).toBe(403);
    }
  });
});
