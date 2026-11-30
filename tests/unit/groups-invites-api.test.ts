// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimiterForTests } from "@/lib/server/auth/rate-limit";

const mockGetUser = vi.fn();
const mockRpc = vi.fn();
const mockVerifyOtp = vi.fn();
const mockDispatchGroupInviteEmail = vi.fn();
const mockAfterCallbacks: Array<() => Promise<void> | void> = [];

const mockMemberMaybeSingle = vi.fn();
const mockGroupMaybeSingle = vi.fn();
const mockProfileMaybeSingle = vi.fn();
const mockExistingMemberMaybeSingle = vi.fn();
const mockExistingInviteMaybeSingle = vi.fn();
const mockInviteInsertSingle = vi.fn();
const mockInviteMaybeSingle = vi.fn();
const mockInviteUpdateSingle = vi.fn();
const mockMyInvitesGt = vi.fn();

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: vi.fn((cb: () => Promise<void> | void) => {
      mockAfterCallbacks.push(cb);
    }),
  };
});

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchGroupInviteEmail: (...args: unknown[]) => mockDispatchGroupInviteEmail(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      verifyOtp: mockVerifyOtp,
    },
    rpc: mockRpc,
    from: vi.fn((table: string) => {
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockMemberMaybeSingle })),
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
    from: vi.fn((table: string) => {
      if (table === "groups") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockGroupMaybeSingle })),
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
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockExistingMemberMaybeSingle })),
            })),
          })),
        };
      }
      if (table === "group_invites") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  gt: vi.fn(() => ({ maybeSingle: mockExistingInviteMaybeSingle })),
                  maybeSingle: mockExistingInviteMaybeSingle,
                })),
              })),
              maybeSingle: mockInviteMaybeSingle,
              not: vi.fn(() => ({
                gt: mockMyInvitesGt,
              })),
            })),
            or: vi.fn(() => ({
              eq: vi.fn(() => ({
                not: vi.fn(() => ({
                  gt: mockMyInvitesGt,
                })),
              })),
            })),
          })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({ single: mockInviteInsertSingle })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({ single: mockInviteUpdateSingle })),
              })),
              select: vi.fn(() => ({ single: mockInviteUpdateSingle })),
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

import { POST as postGroupInvite } from "@/app/api/groups/[groupId]/invites/route";
import { POST as approveInvitePost } from "@/app/api/groups/[groupId]/invites/[inviteId]/approve/route";
import { POST as rejectInvitePost } from "@/app/api/groups/[groupId]/invites/[inviteId]/reject/route";
import { GET as listMyInvitesGet } from "@/app/api/groups/invites/mine/route";
import { POST as acceptInvitePost } from "@/app/api/groups/invites/[inviteId]/accept/route";
import { POST as declineInvitePost } from "@/app/api/groups/invites/[inviteId]/decline/route";
import { POST as approveJoinReqPost } from "@/app/api/groups/[groupId]/requests/[requestId]/approve/route";
import { POST as rejectJoinReqPost } from "@/app/api/groups/[groupId]/requests/[requestId]/reject/route";
import { POST as verifyOtpPost } from "@/app/api/auth/verify-otp/route";

const GROUP_ID = "55555555-5555-4555-8555-555555555551";
const INVITE_ID = "66666666-6666-4666-8666-666666666661";
const REQUEST_ID = "77777777-7777-4777-8777-777777777771";
const TARGET_USER_ID = "11111111-1111-4111-8111-111111111113";

describe("Phase 2B Group Invites, Referrals, Join Requests & Option A OTP Auto-Join APIs", () => {
  beforeEach(() => {
    resetRateLimiterForTests();
    vi.clearAllMocks();
    mockAfterCallbacks.length = 0;
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-actor", email: "actor@example.com", email_confirmed_at: "2026-11-30T00:00:00Z" } },
    });
    mockMemberMaybeSingle.mockResolvedValue({ data: { role: "OWNER" }, error: null });
    mockGroupMaybeSingle.mockResolvedValue({
      data: { id: GROUP_ID, name: "Sample CS Council", slug: "sample-cs-council", archived_at: null },
      error: null,
    });
    mockProfileMaybeSingle.mockResolvedValue({ data: { id: TARGET_USER_ID, username: "jamie_cruz" }, error: null });
    mockExistingMemberMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockExistingInviteMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockInviteInsertSingle.mockResolvedValue({ data: { id: INVITE_ID }, error: null });
    mockInviteMaybeSingle.mockResolvedValue({
      data: {
        id: INVITE_ID,
        group_id: GROUP_ID,
        target_user_id: null,
        target_email_normalized: "newmember@example.com",
        invited_role: "MEMBER",
        is_member_referral: true,
        admin_approved_at: null,
        status: "PENDING",
        groups: { name: "Sample CS Council" },
      },
      error: null,
    });
    mockInviteUpdateSingle.mockResolvedValue({ data: { id: INVITE_ID, status: "PENDING" }, error: null });
    mockMyInvitesGt.mockResolvedValue({ data: [], error: null });
  });

  it("enforces RBAC on invites: STAFF blocked (403), ADMIN cannot invite ADMIN (403), MEMBER can only refer MEMBER", async () => {
    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "STAFF" }, error: null });
    const staffRes = await postGroupInvite(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5" },
        body: JSON.stringify({ mode: "username", username: "@jamie_cruz", invitedRole: "MEMBER" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(staffRes.status).toBe(403);

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const adminOverreach = await postGroupInvite(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5" },
        body: JSON.stringify({ mode: "username", username: "@jamie_cruz", invitedRole: "ADMIN" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(adminOverreach.status).toBe(403);

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "MEMBER" }, error: null });
    const memberRoleOverreach = await postGroupInvite(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5" },
        body: JSON.stringify({ mode: "username", username: "@jamie_cruz", invitedRole: "STAFF" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(memberRoleOverreach.status).toBe(403);

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "MEMBER" }, error: null });
    const memberReferral = await postGroupInvite(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5" },
        body: JSON.stringify({ mode: "username", username: "@jamie_cruz", invitedRole: "MEMBER" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(memberReferral.status).toBe(201);
    expect(await memberReferral.json()).toMatchObject({ ok: true, pendingAdminApproval: true });
    expect(mockDispatchGroupInviteEmail).not.toHaveBeenCalled();
  });

  it("returns neutral 200 anti-enumeration response for email invites and dispatches email async when approved", async () => {
    const emailRes = await postGroupInvite(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.6" },
        body: JSON.stringify({ mode: "email", email: "newbie@example.com", invitedRole: "STAFF" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(emailRes.status).toBe(200);
    const body = await emailRes.json();
    expect(body.ok).toBe(true);
    expect(body.message).toBeDefined();

    for (const cb of mockAfterCallbacks) {
      await cb();
    }
    expect(mockDispatchGroupInviteEmail).toHaveBeenCalledWith({
      toEmail: "newbie@example.com",
      groupName: "Sample CS Council",
      invitedRole: "STAFF",
    });
  });

  it("lets OWNER/ADMIN approve or reject member referrals and triggers email on approval", async () => {
    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "MEMBER" }, error: null });
    const forbiddenApprove = await approveInvitePost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites/${INVITE_ID}/approve`, { method: "POST" }),
      { params: Promise.resolve({ groupId: GROUP_ID, inviteId: INVITE_ID }) },
    );
    expect(forbiddenApprove.status).toBe(403);

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const approved = await approveInvitePost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites/${INVITE_ID}/approve`, { method: "POST" }),
      { params: Promise.resolve({ groupId: GROUP_ID, inviteId: INVITE_ID }) },
    );
    expect(approved.status).toBe(200);
    for (const cb of mockAfterCallbacks) {
      await cb();
    }
    expect(mockDispatchGroupInviteEmail).toHaveBeenCalledWith({
      toEmail: "newmember@example.com",
      groupName: "Sample CS Council",
      invitedRole: "MEMBER",
    });

    mockMemberMaybeSingle.mockResolvedValueOnce({ data: { role: "OWNER" }, error: null });
    const rejected = await rejectInvitePost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/invites/${INVITE_ID}/reject`, { method: "POST" }),
      { params: Promise.resolve({ groupId: GROUP_ID, inviteId: INVITE_ID }) },
    );
    expect(rejected.status).toBe(200);
  });

  it("lists my invites and proxies accept/decline and join request approve/reject RPCs cleanly", async () => {
    mockMyInvitesGt.mockResolvedValueOnce({
      data: [{ id: INVITE_ID, invited_role: "STAFF", groups: { id: GROUP_ID, name: "CS Council", slug: "cs", avatar_url: null } }],
      error: null,
    });
    const mine = await listMyInvitesGet();
    expect(mine.status).toBe(200);
    expect((await mine.json()).invites).toHaveLength(1);

    mockRpc.mockResolvedValueOnce({
      data: { outcome: "ACCEPTED", group_id: GROUP_ID, slug: "cs", name: "CS Council" },
      error: null,
    });
    const accepted = await acceptInvitePost(
      new Request(`http://localhost/api/groups/invites/${INVITE_ID}/accept`, { method: "POST" }),
      { params: Promise.resolve({ inviteId: INVITE_ID }) },
    );
    expect(accepted.status).toBe(200);

    mockRpc.mockResolvedValueOnce({ data: { outcome: "DECLINED" }, error: null });
    const declined = await declineInvitePost(
      new Request(`http://localhost/api/groups/invites/${INVITE_ID}/decline`, { method: "POST" }),
      { params: Promise.resolve({ inviteId: INVITE_ID }) },
    );
    expect(declined.status).toBe(200);

    mockRpc.mockResolvedValueOnce({ data: { outcome: "APPROVED", group_id: GROUP_ID }, error: null });
    const reqApprove = await approveJoinReqPost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/requests/${REQUEST_ID}/approve`, { method: "POST" }),
      { params: Promise.resolve({ groupId: GROUP_ID, requestId: REQUEST_ID }) },
    );
    expect(reqApprove.status).toBe(200);

    mockRpc.mockResolvedValueOnce({ data: { outcome: "FORBIDDEN" }, error: null });
    const reqReject = await rejectJoinReqPost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/requests/${REQUEST_ID}/reject`, { method: "POST" }),
      { params: Promise.resolve({ groupId: GROUP_ID, requestId: REQUEST_ID }) },
    );
    expect(reqReject.status).toBe(403);
  });

  it("links guest tickets, group invites, and non-blocking Option A inviteCode on verify-otp", async () => {
    mockVerifyOtp.mockResolvedValueOnce({
      data: { user: { id: "user-new" }, session: { access_token: "tok" } },
      error: null,
    });
    mockRpc
      .mockResolvedValueOnce({ data: 1, error: null })
      .mockResolvedValueOnce({ data: 2, error: null })
      .mockResolvedValueOnce({
        data: { outcome: "JOINED", group_id: GROUP_ID, slug: "sample-cs-council", name: "Sample CS Council" },
        error: null,
      });

    const okOtp = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.50" },
        body: JSON.stringify({
          email: "newuser@example.com",
          token: "123456",
          inviteCode: "GRP-DEMO-2026",
        }),
      }),
    );
    expect(okOtp.status).toBe(200);
    expect(await okOtp.json()).toEqual({
      ok: true,
      linkedTickets: 1,
      linkedInvites: 2,
      groupJoinResult: {
        outcome: "JOINED",
        groupId: GROUP_ID,
        slug: "sample-cs-council",
        name: "Sample CS Council",
      },
    });

    // Non-blocking behavior if join code does not resolve
    mockVerifyOtp.mockResolvedValueOnce({
      data: { user: { id: "user-new-2" }, session: { access_token: "tok2" } },
      error: null,
    });
    mockRpc
      .mockResolvedValueOnce({ data: 0, error: null })
      .mockResolvedValueOnce({ data: 0, error: null })
      .mockResolvedValueOnce({ data: { outcome: "GROUP_NOT_FOUND" }, error: null });

    const nonBlockingOtp = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.51" },
        body: JSON.stringify({
          email: "newuser2@example.com",
          token: "654321",
          inviteCode: "GRP-NONE-9999",
        }),
      }),
    );
    expect(nonBlockingOtp.status).toBe(200);
    expect(await nonBlockingOtp.json()).toEqual({
      ok: true,
      linkedTickets: 0,
      linkedInvites: 0,
      groupJoinResult: { outcome: "GROUP_NOT_FOUND" },
    });

    // Critical #4: malformed optional inviteCode does NOT block OTP verification
    mockVerifyOtp.mockResolvedValueOnce({
      data: { user: { id: "user-new-3" }, session: { access_token: "tok3" } },
      error: null,
    });
    mockRpc
      .mockResolvedValueOnce({ data: 0, error: null })
      .mockResolvedValueOnce({ data: 0, error: null });
    const typoOtp = await verifyOtpPost(
      new Request("http://localhost/api/auth/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.52" },
        body: JSON.stringify({
          email: "newuser3@example.com",
          token: "111222",
          inviteCode: "GRP-DEVCON-01",
        }),
      }),
    );
    expect(typoOtp.status).toBe(200);
    expect(await typoOtp.json()).toEqual({
      ok: true,
      linkedTickets: 0,
      linkedInvites: 0,
      groupJoinResult: { outcome: "GROUP_NOT_FOUND" },
    });
  });
});
