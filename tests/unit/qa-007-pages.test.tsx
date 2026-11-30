import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRedirect, mockNotFound, mockAuthGetUser, mockRpc, mockAdminFrom, mockServerFrom } =
  vi.hoisted(() => ({
    mockRedirect: vi.fn((target: string) => {
      throw new Error(`NEXT_REDIRECT:${target}`);
    }),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockAuthGetUser: vi.fn(),
    mockRpc: vi.fn(),
    mockAdminFrom: vi.fn(),
    mockServerFrom: vi.fn(),
  }));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  notFound: mockNotFound,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: { getUser: mockAuthGetUser },
    rpc: mockRpc,
    from: mockServerFrom,
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    from: mockAdminFrom,
  })),
}));

vi.mock("@/components/maps/VenueMap", () => ({
  VenueMap: () => <div data-testid="venue-map" />,
}));

vi.mock("@/components/groups/GroupWorkspaceClient", () => ({
  GroupWorkspaceClient: ({ initialGroup }: { initialGroup: { slug: string; name: string } }) => (
    <div data-testid="group-workspace" data-slug={initialGroup.slug}>
      {initialGroup.name}
    </div>
  ),
}));

import PublicProfilePage from "@/app/u/[username]/page";
import PublicEventPage from "@/app/e/[slug]/page";
import SearchPage from "@/app/search/page";
import GroupWorkspacePage from "@/app/dashboard/groups/[groupSlug]/page";

const GROUP_UUID = "55555555-5555-4555-8555-555555555551";

describe("QA-P1+P2-007 Server Pages: public Sign-in links & group slug routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthGetUser.mockResolvedValue({ data: { user: null } });
  });

  it("renders a Sign in link on /u/[username], /search, and /e/[slug] when signed out", async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        id: "user-1",
        username: "alex_rivera",
        full_name: "Alex Rivera",
        avatar_url: null,
        show_events_attended: false,
        show_groups_joined: false,
        hosted_events: [],
        attended_events: [],
        groups: [],
      },
      error: null,
    });

    const profileTree = await PublicProfilePage({
      params: Promise.resolve({ username: "alex_rivera" }),
    });
    const { unmount: unmountProfile } = render(profileTree);
    expect(screen.getByRole("link", { name: /^sign in$/i })).toHaveAttribute(
      "href",
      "/login?next=%2Fu%2Falex_rivera",
    );
    unmountProfile();

    const searchTree = await SearchPage({ searchParams: Promise.resolve({}) });
    const { unmount: unmountSearch } = render(searchTree);
    expect(screen.getByRole("link", { name: /^sign in$/i })).toHaveAttribute(
      "href",
      "/login?next=%2Fsearch",
    );
    unmountSearch();

    mockServerFrom.mockImplementation((table: string) => {
      if (table === "events") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              in: vi.fn(() => ({
                in: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: "22222222-2222-4222-8222-222222222222",
                      slug: "arctic-summit",
                      title: "Arctic Summit",
                      description: "Test",
                      status: "PUBLISHED",
                      visibility: "PUBLIC",
                      group_id: null,
                      banner_url: null,
                      requires_approval: false,
                      venue_name: "Hall A",
                      venue_address: "Manila",
                      venue_lat: null,
                      venue_lng: null,
                      timezone: "Asia/Manila",
                      starts_at: "2027-03-10T09:00:00.000Z",
                      ends_at: "2027-03-10T17:00:00.000Z",
                    },
                    error: null,
                  }),
                })),
              })),
            })),
          })),
        };
      }
      return {};
    });

    mockRpc.mockResolvedValueOnce({
      data: { remaining_seats: 10, is_sold_out: false, tiers: [] },
      error: null,
    });

    const eventTree = await PublicEventPage({
      params: Promise.resolve({ slug: "arctic-summit" }),
    });
    const { unmount: unmountEvent } = render(eventTree);
    expect(screen.getByRole("link", { name: /^sign in$/i })).toHaveAttribute(
      "href",
      "/login?next=%2Fe%2Farctic-summit",
    );
    unmountEvent();
  });

  it("renders GroupWorkspacePage via human-readable slug and redirects legacy UUID URLs to the slug URL", async () => {
    mockAuthGetUser.mockResolvedValue({ data: { user: { id: "owner-1" } } });

    const groupRecord = {
      id: GROUP_UUID,
      name: "Sample CS Student Council",
      slug: "sample-cs-student-council",
      description: "Council",
      avatar_url: null,
      max_members: 100,
      join_mode: "APPROVAL_REQUIRED",
      join_code: "GRP-DEMO-2026",
      archived_at: null,
    };

    mockServerFrom.mockImplementation((table: string) => {
      if (table === "group_members") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { role: "OWNER" }, error: null }),
              })),
            })),
          })),
        };
      }
      return {};
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "groups") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((col: string) => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: col === "id" ? { id: GROUP_UUID, slug: "sample-cs-student-council" } : groupRecord,
                error: null,
              }),
            })),
          })),
        };
      }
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
    });

    await expect(
      GroupWorkspacePage({ params: Promise.resolve({ groupSlug: GROUP_UUID }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/dashboard/groups/sample-cs-student-council");

    const workspaceTree = await GroupWorkspacePage({
      params: Promise.resolve({ groupSlug: "sample-cs-student-council" }),
    });
    render(workspaceTree);
    expect(screen.getByTestId("group-workspace")).toHaveAttribute(
      "data-slug",
      "sample-cs-student-council",
    );
  });
});
