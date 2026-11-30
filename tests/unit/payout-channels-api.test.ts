import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockAdminFrom,
  mockServerFrom,
  mockIsOwnedUrl,
  mockHasActivePayout,
  mockHasLivePaidOrHolds,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockServerFrom: vi.fn(),
  mockIsOwnedUrl: vi.fn(),
  mockHasActivePayout: vi.fn(),
  mockHasLivePaidOrHolds: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockServerFrom,
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: mockAdminFrom,
  }),
}));

vi.mock("@/lib/server/uploads/url-guard", () => ({
  isOwnedPublicMediaUrl: mockIsOwnedUrl,
}));

vi.mock("@/lib/server/payouts/channels", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/payouts/channels")>();
  return {
    ...actual,
    hasLivePaidEventsOrHolds: mockHasLivePaidOrHolds,
    hasActivePayoutChannel: mockHasActivePayout,
  };
});

import { GET as listChannelsGet, POST as createChannelPost } from "@/app/api/payout-channels/route";
import {
  DELETE as deactivateChannelDelete,
  PATCH as updateChannelPatch,
} from "@/app/api/payout-channels/[channelId]/route";

const USER_OWNER = "11111111-1111-4111-8111-111111111111";
const USER_ADMIN = "11111111-1111-4111-8111-111111111113";
const GROUP_ID = "55555555-5555-4555-8555-555555555551";
const CHANNEL_ID = "66666666-6666-4666-8666-666666666661";

describe("Owner-Only Payout Channels CRUD & Audit APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsOwnedUrl.mockReturnValue(true);
    mockHasLivePaidOrHolds.mockResolvedValue(false);
    mockHasActivePayout.mockResolvedValue(true);
  });

  it("rejects unauthenticated requests (401) and Group ADMIN creating payout channels (403)", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const unauthRes = await listChannelsGet(new Request("http://localhost:3000/api/payout-channels"));
    expect(unauthRes.status).toBe(401);

    mockGetUser.mockResolvedValueOnce({ data: { user: { id: USER_ADMIN } } });
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "group_members") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { role: "ADMIN" }, error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const adminRes = await createChannelPost(
      new Request("http://localhost:3000/api/payout-channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GROUP_ID,
          provider: "GCASH",
          label: "Council GCash",
          accountName: "Sample Org",
          accountNumber: "09170000000",
          qrImageUrl: "http://127.0.0.1:54321/storage/v1/object/public/public-media/payout-qrs/a/qr.png",
        }),
      }),
    );
    expect(adminRes.status).toBe(403);
  });

  it("creates payout channel for Group OWNER and logs CREATED audit entry", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_OWNER } } });
    mockIsOwnedUrl.mockReturnValue(true);
    const auditInsert = vi.fn().mockResolvedValue({ error: null });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "group_members") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { role: "OWNER" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "payout_channels") {
        return {
          insert: () => ({
            select: () => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: CHANNEL_ID,
                  group_id: GROUP_ID,
                  owner_user_id: null,
                  provider: "GCASH",
                  label: "Council GCash",
                  account_name: "Alex Rivera",
                  account_number: "09170000000",
                  qr_image_url:
                    "http://127.0.0.1:54321/storage/v1/object/public/public-media/payout-qrs/1/qr.png",
                  is_active: true,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "payout_audit_logs") {
        return { insert: auditInsert };
      }
      return {};
    });

    const res = await createChannelPost(
      new Request("http://localhost:3000/api/payout-channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GROUP_ID,
          provider: "GCASH",
          label: "Council GCash",
          accountName: "Alex Rivera",
          accountNumber: "09170000000",
          qrImageUrl:
            "http://127.0.0.1:54321/storage/v1/object/public/public-media/payout-qrs/1/qr.png",
        }),
      }),
    );

    expect(res.status).toBe(201);
    expect(auditInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        payout_channel_id: CHANNEL_ID,
        action: "CREATED",
        actor_user_id: USER_OWNER,
        new_snapshot: expect.objectContaining({
          qr_image_url:
            "http://127.0.0.1:54321/storage/v1/object/public/public-media/payout-qrs/1/qr.png",
        }),
      }),
    );
  });

  it("blocks deactivating the last active channel when live paid events exist (409) and allows when inactive/other active exists", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_OWNER } } });
    const auditInsert = vi.fn().mockResolvedValue({ error: null });

    const existingChannel = {
      id: CHANNEL_ID,
      owner_user_id: USER_OWNER,
      group_id: null,
      provider: "GCASH",
      label: "Solo GCash",
      account_name: "Alex Rivera",
      account_number: "09170000000",
      qr_image_url: "/demo/mock-ewallet-qr.png",
      is_active: true,
    };

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "payout_channels") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: existingChannel, error: null }),
              neq: () => ({
                eq: () => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({
                  data: { ...existingChannel, is_active: false },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "payout_audit_logs") {
        return { insert: auditInsert };
      }
      return {};
    });

    // Live paid event exists + zero other active channels -> 409
    mockHasLivePaidOrHolds.mockResolvedValueOnce(true);
    const blockedRes = await deactivateChannelDelete(
      new Request(`http://localhost:3000/api/payout-channels/${CHANNEL_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ channelId: CHANNEL_ID }) },
    );
    expect(blockedRes.status).toBe(409);

    // No live paid events -> soft-deactivate allowed + DEACTIVATED audit log
    mockHasLivePaidOrHolds.mockResolvedValueOnce(false);
    const okRes = await deactivateChannelDelete(
      new Request(`http://localhost:3000/api/payout-channels/${CHANNEL_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ channelId: CHANNEL_ID }) },
    );
    expect(okRes.status).toBe(200);
    expect(auditInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        payout_channel_id: CHANNEL_ID,
        action: "DEACTIVATED",
      }),
    );

    // PATCH keeping existing seeded qrImageUrl skips url-guard and writes UPDATED audit log
    mockIsOwnedUrl.mockReturnValue(false);
    const patchRes = await updateChannelPatch(
      new Request(`http://localhost:3000/api/payout-channels/${CHANNEL_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: "Updated Solo GCash",
          qrImageUrl: "/demo/mock-ewallet-qr.png",
        }),
      }),
      { params: Promise.resolve({ channelId: CHANNEL_ID }) },
    );
    expect(patchRes.status).toBe(200);
    expect(mockIsOwnedUrl).not.toHaveBeenCalled();
  });
});
