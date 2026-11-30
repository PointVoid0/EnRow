// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockProfileSelectSingle = vi.fn();
const mockProfileUpdateSingle = vi.fn();
const mockRpc = vi.fn();

const mockFrom = vi.fn(() => ({
  select: vi.fn(() => ({
    eq: vi.fn(() => ({
      single: mockProfileSelectSingle,
    })),
  })),
  update: vi.fn(() => ({
    eq: vi.fn(() => ({
      select: vi.fn(() => ({
        single: mockProfileUpdateSingle,
      })),
    })),
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
    rpc: mockRpc,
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

import { GET as getProfile, PATCH as patchProfile } from "@/app/api/profile/route";
import { GET as getPublicProfile } from "@/app/api/profiles/[username]/route";
import { GET as searchDirectory } from "@/app/api/search/route";

describe("Phase 2A profile & directory search APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "maria@example.com" } },
    });
    mockProfileSelectSingle.mockResolvedValue({
      data: {
        id: "user-1",
        full_name: "Maria Santos",
        email: "maria@example.com",
        username: "maria_santos",
        avatar_url: null,
        show_events_attended: false,
        show_groups_joined: false,
      },
      error: null,
    });
    mockProfileUpdateSingle.mockResolvedValue({
      data: {
        id: "user-1",
        full_name: "Maria Santos",
        email: "maria@example.com",
        username: "maria_updated",
        avatar_url: "http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/user-1/a.webp",
        show_events_attended: true,
        show_groups_joined: false,
      },
      error: null,
    });
  });

  it("rejects unauthenticated GET and PATCH /api/profile with 401", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const getRes = await getProfile();
    expect(getRes.status).toBe(401);

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const patchRes = await patchProfile(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Maria",
          username: "maria_santos",
          avatarUrl: null,
          showEventsAttended: false,
          showGroupsJoined: false,
        }),
      }),
    );
    expect(patchRes.status).toBe(401);
  });

  it("normalizes username, enforces public-media avatar URLs, and maps 23505 to 409", async () => {
    const badAvatarRes = await patchProfile(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Maria Santos",
          username: "Maria_Updated",
          avatarUrl: "https://tracker.example.net/pixel.png",
          showEventsAttended: true,
          showGroupsJoined: false,
        }),
      }),
    );
    expect(badAvatarRes.status).toBe(400);

    const otherUserAvatarRes = await patchProfile(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Maria Santos",
          username: "Maria_Updated",
          avatarUrl:
            "http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/other-user/a.webp",
          showEventsAttended: true,
          showGroupsJoined: false,
        }),
      }),
    );
    expect(otherUserAvatarRes.status).toBe(400);

    mockProfileUpdateSingle.mockResolvedValueOnce({
      data: null,
      error: { code: "23505", message: "duplicate key value violates unique constraint" },
    });

    const conflictRes = await patchProfile(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Maria Santos",
          username: "Alex_Rivera",
          avatarUrl: null,
          showEventsAttended: false,
          showGroupsJoined: false,
        }),
      }),
    );
    expect(conflictRes.status).toBe(409);

    const okRes = await patchProfile(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Maria Santos",
          username: "Maria_Updated",
          avatarUrl:
            "http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/user-1/a.webp",
          showEventsAttended: true,
          showGroupsJoined: false,
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.username).toBe("maria_updated");
    expect(body.showEventsAttended).toBe(true);
  });

  it("returns 404 when public profile RPC returns null or URI is malformed, and omits email on 200", async () => {
    const malformed = await getPublicProfile(
      new Request("http://localhost/api/profiles/%ZZ"),
      { params: Promise.resolve({ username: "%ZZ" }) },
    );
    expect(malformed.status).toBe(404);

    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    const missing = await getPublicProfile(new Request("http://localhost/api/profiles/nobody"), {
      params: Promise.resolve({ username: "nobody" }),
    });
    expect(missing.status).toBe(404);

    mockRpc.mockResolvedValueOnce({
      data: {
        id: "user-1",
        username: "maria_santos",
        full_name: "Maria Santos",
        avatar_url: null,
        show_events_attended: false,
        show_groups_joined: false,
        hosted_events: [],
        attended_events: [],
        groups: [],
      },
      error: null,
    });
    const found = await getPublicProfile(
      new Request("http://localhost/api/profiles/Maria_Santos"),
      { params: Promise.resolve({ username: "Maria_Santos" }) },
    );
    expect(found.status).toBe(200);
    const profileBody = await found.json();
    expect(profileBody.email).toBeUndefined();
    expect(profileBody.attended_events).toEqual([]);
    expect(mockRpc).toHaveBeenLastCalledWith("get_public_profile", {
      p_username: "maria_santos",
    });
  });

  it("short-circuits queries shorter than 2 chars and forwards sanitized queries to search_public_directory", async () => {
    const shortRes = await searchDirectory(new Request("http://localhost/api/search?q=a"));
    expect(shortRes.status).toBe(200);
    expect(await shortRes.json()).toEqual({ events: [], organizers: [], groups: [] });
    expect(mockRpc).not.toHaveBeenCalled();

    mockRpc.mockResolvedValueOnce({
      data: {
        events: [{ id: "evt-1", slug: "tech-talk", title: "Tech Talk" }],
        organizers: [{ id: "user-1", username: "alex_rivera", full_name: "Alex Rivera" }],
        groups: [],
      },
      error: null,
    });

    const longInput = `  ${"tech ".repeat(25)}  `;
    const okRes = await searchDirectory(
      new Request(`http://localhost/api/search?q=${encodeURIComponent(longInput)}`),
    );
    expect(okRes.status).toBe(200);
    const searchBody = await okRes.json();
    expect(searchBody.events).toHaveLength(1);
    expect(searchBody.organizers).toHaveLength(1);
    expect(mockRpc).toHaveBeenCalledWith("search_public_directory", {
      p_query: longInput.trim().slice(0, 80),
      p_limit: 12,
    });
  });
});
