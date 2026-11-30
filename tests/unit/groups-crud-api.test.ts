// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockRpc = vi.fn();
const mockAdminRpc = vi.fn();

const mockMemberRoleMaybeSingle = vi.fn();
const mockGroupMaybeSingle = vi.fn();
const mockGroupUpdateSingle = vi.fn();
const mockMembersSelectOrder = vi.fn();
const mockEventsOrder = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: vi.fn((table: string) => {
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockMemberRoleMaybeSingle })),
              order: mockMembersSelectOrder,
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
      return {};
    }),
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    rpc: mockAdminRpc,
    from: vi.fn((table: string) => {
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: mockMemberRoleMaybeSingle })),
              order: mockMembersSelectOrder,
            })),
          })),
        };
      }
      if (table === "groups") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockGroupMaybeSingle })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({ single: mockGroupUpdateSingle })),
            })),
          })),
        };
      }
      if (table === "events") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: mockEventsOrder,
            })),
          })),
        };
      }
      if (table === "group_invites" || table === "group_join_requests") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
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

import { POST as createGroupPost } from "@/app/api/groups/route";
import {
  DELETE as deleteGroup,
  GET as getGroupWorkspace,
  PATCH as patchGroup,
} from "@/app/api/groups/[groupId]/route";
import { POST as joinGroupPost } from "@/app/api/groups/join/route";
import {
  DELETE as removeMemberDelete,
  PATCH as patchMemberRole,
} from "@/app/api/groups/[groupId]/members/[userId]/route";
import { POST as transferOwnershipPost } from "@/app/api/groups/[groupId]/transfer-ownership/route";

const GROUP_ID = "55555555-5555-4555-8555-555555555551";
const TARGET_USER_ID = "11111111-1111-4111-8111-111111111113";

describe("Phase 2B Groups CRUD, Join Code & Member Role APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-owner" } } });
    mockMemberRoleMaybeSingle.mockResolvedValue({ data: { role: "OWNER" }, error: null });
    mockGroupMaybeSingle.mockResolvedValue({
      data: {
        id: GROUP_ID,
        name: "Sample CS Council",
        slug: "sample-cs-council",
        description: "Campus org",
        avatar_url: null,
        max_members: 50,
        join_mode: "INSTANT",
        join_code: "GRP-DEMO-2026",
        archived_at: null,
      },
      error: null,
    });
    mockMembersSelectOrder.mockResolvedValue({ data: [], error: null });
    mockEventsOrder.mockResolvedValue({ data: [], error: null });
  });

  it("rejects unauthenticated requests with 401", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const res = await createGroupPost(
      new Request("http://localhost/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Test", slug: "test-grp" }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("validates avatarUrl, maps slug collision (23505) to 409, and creates group via RPC (201)", async () => {
    const badAvatar = await createGroupPost(
      new Request("http://localhost/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "CS Council",
          slug: "cs-council",
          avatarUrl: "https://evil.example.com/pixel.png",
        }),
      }),
    );
    expect(badAvatar.status).toBe(400);

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "23505", message: "duplicate key value" },
    });
    const conflict = await createGroupPost(
      new Request("http://localhost/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "CS Council",
          slug: "cs-council",
        }),
      }),
    );
    expect(conflict.status).toBe(409);

    mockRpc.mockResolvedValueOnce({
      data: { ok: true, group_id: GROUP_ID, slug: "cs-council", join_code: "GRP-ABCD-1234" },
      error: null,
    });
    const created = await createGroupPost(
      new Request("http://localhost/api/groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "CS Council",
          slug: "cs-council",
          avatarUrl:
            "http://127.0.0.1:54321/storage/v1/object/public/public-media/group-avatars/user-owner/logo.webp",
        }),
      }),
    );
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.slug).toBe("cs-council");
  });

  it("denies ADMIN from PATCH and DELETE /api/groups/[groupId], and lets OWNER rotate joinCode or archive", async () => {
    mockMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const adminPatch = await patchGroup(
      new Request(`http://localhost/api/groups/${GROUP_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(adminPatch.status).toBe(403);

    mockMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const adminDel = await deleteGroup(new Request(`http://localhost/api/groups/${GROUP_ID}`), {
      params: Promise.resolve({ groupId: GROUP_ID }),
    });
    expect(adminDel.status).toBe(403);

    mockGroupUpdateSingle.mockResolvedValueOnce({
      data: {
        id: GROUP_ID,
        name: "Sample CS Council",
        slug: "sample-cs-council",
        description: "Campus org",
        avatar_url: null,
        max_members: 50,
        join_mode: "INSTANT",
        join_code: "GRP-NEW1-2233",
        archived_at: null,
      },
      error: null,
    });
    const ownerRotate = await patchGroup(
      new Request(`http://localhost/api/groups/${GROUP_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rotateJoinCode: true }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(ownerRotate.status).toBe(200);

    mockRpc.mockResolvedValueOnce({ data: { outcome: "OK", mode: "ARCHIVED" }, error: null });
    const ownerArchive = await deleteGroup(new Request(`http://localhost/api/groups/${GROUP_ID}`), {
      params: Promise.resolve({ groupId: GROUP_ID }),
    });
    expect(ownerArchive.status).toBe(200);
    expect(await ownerArchive.json()).toEqual({ ok: true, mode: "ARCHIVED" });
  });

  it("omits joinCode and DRAFT events for MEMBER/STAFF on GET /api/groups/[groupId] and includes them for OWNER/ADMIN", async () => {
    mockEventsOrder.mockResolvedValue({
      data: [
        { id: "ev-draft", title: "Secret Draft", status: "DRAFT" },
        { id: "ev-pub", title: "Public Event", status: "PUBLISHED" },
      ],
      error: null,
    });

    mockMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "MEMBER" }, error: null });
    const memberRes = await getGroupWorkspace(new Request(`http://localhost/api/groups/${GROUP_ID}`), {
      params: Promise.resolve({ groupId: GROUP_ID }),
    });
    expect(memberRes.status).toBe(200);
    const memberBody = await memberRes.json();
    expect(memberBody.group.joinCode).toBeNull();
    expect(memberBody.events.map((e: { id: string }) => e.id)).toEqual(["ev-pub"]);

    mockMemberRoleMaybeSingle.mockResolvedValueOnce({ data: { role: "ADMIN" }, error: null });
    const adminRes = await getGroupWorkspace(new Request(`http://localhost/api/groups/${GROUP_ID}`), {
      params: Promise.resolve({ groupId: GROUP_ID }),
    });
    expect(adminRes.status).toBe(200);
    const adminBody = await adminRes.json();
    expect(adminBody.group.joinCode).toBe("GRP-DEMO-2026");
    expect(adminBody.events.map((e: { id: string }) => e.id)).toEqual(["ev-draft", "ev-pub"]);
  });

  it("maps member role RBAC errors (FORBIDDEN 403, SOLE_OWNER_CANNOT_LEAVE 409) and join codes cleanly", async () => {
    mockRpc.mockResolvedValueOnce({ data: { outcome: "FORBIDDEN" }, error: null });
    const roleForbidden = await patchMemberRole(
      new Request(`http://localhost/api/groups/${GROUP_ID}/members/${TARGET_USER_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "ADMIN" }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID, userId: TARGET_USER_ID }) },
    );
    expect(roleForbidden.status).toBe(403);

    mockRpc.mockResolvedValueOnce({ data: { outcome: "SOLE_OWNER_CANNOT_LEAVE" }, error: null });
    const soleLeave = await removeMemberDelete(
      new Request(`http://localhost/api/groups/${GROUP_ID}/members/${TARGET_USER_ID}`),
      { params: Promise.resolve({ groupId: GROUP_ID, userId: TARGET_USER_ID }) },
    );
    expect(soleLeave.status).toBe(409);

    mockRpc.mockResolvedValueOnce({
      data: { outcome: "JOINED", group_id: GROUP_ID, slug: "sample-cs-council", name: "Sample CS Council" },
      error: null,
    });
    const joined = await joinGroupPost(
      new Request("http://localhost/api/groups/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ joinCode: "GRP-DEMO-2026" }),
      }),
    );
    expect(joined.status).toBe(200);
    expect((await joined.json()).outcome).toBe("JOINED");

    mockRpc.mockResolvedValueOnce({ data: { outcome: "TRANSFERRED", new_owner_id: TARGET_USER_ID }, error: null });
    const transferred = await transferOwnershipPost(
      new Request(`http://localhost/api/groups/${GROUP_ID}/transfer-ownership`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newOwnerId: TARGET_USER_ID }),
      }),
      { params: Promise.resolve({ groupId: GROUP_ID }) },
    );
    expect(transferred.status).toBe(200);
    expect((await transferred.json()).newOwnerId).toBe(TARGET_USER_ID);
  });
});
