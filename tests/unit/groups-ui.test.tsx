import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();
let mockSearchParams = new URLSearchParams("");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: mockRefresh }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/supabase/client", () => ({
  createBrowserSupabaseClient: () => ({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
    },
  }),
}));

import SignupPage from "@/app/(auth)/signup/page";
import VerifyOtpPage from "@/app/(auth)/verify-otp/page";
import { GroupsHubClient } from "@/components/groups/GroupsHubClient";
import { CreateGroupForm } from "@/components/groups/CreateGroupForm";
import { GroupWorkspaceClient } from "@/components/groups/GroupWorkspaceClient";
import { GroupJoinClient } from "@/components/groups/GroupJoinClient";

const GROUP_ID = "55555555-5555-4555-8555-555555555551";

describe("Phase 2B Groups UI & Option A OTP Flow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    mockSearchParams = new URLSearchParams("");
  });

  it("SignupPage prefills ?inviteCode and forwards inviteCode to /verify-otp", async () => {
    mockSearchParams = new URLSearchParams("inviteCode=GRP-DEMO-2026&email=member@example.com");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, requiresOtp: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<SignupPage />);
    expect(screen.getByLabelText(/group invite code/i)).toHaveValue("GRP-DEMO-2026");

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Carlo Mendoza" } });
    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: "carlo_m" } });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "maple river autumn cloud 2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/signup", expect.objectContaining({ method: "POST" }));
      expect(mockReplace).toHaveBeenCalledWith(
        "/verify-otp?email=member%40example.com&inviteCode=GRP-DEMO-2026",
      );
    });
  });

  it("VerifyOtpPage submits inviteCode and renders groupJoinResult & linkedInvites", async () => {
    mockSearchParams = new URLSearchParams("email=member@example.com&inviteCode=GRP-DEMO-2026");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          linkedTickets: 0,
          linkedInvites: 1,
          groupJoinResult: {
            outcome: "JOINED",
            groupId: GROUP_ID,
            slug: "sample-cs-council",
            name: "Sample CS Student Council",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<VerifyOtpPage />);
    fireEvent.change(screen.getByLabelText(/verification code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /verify account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/verify-otp",
        expect.objectContaining({
          body: JSON.stringify({
            email: "member@example.com",
            token: "123456",
            inviteCode: "GRP-DEMO-2026",
          }),
        }),
      );
      expect(screen.getByText(/Joined Sample CS Student Council!/i)).toBeInTheDocument();
      expect(screen.getByText(/1 pending group invite/i)).toBeInTheDocument();
    });
  });

  it("GroupsHubClient joins via code, hides member joinCode, and accepts invites", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, outcome: "JOINED", name: "Sample CS Student Council" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, outcome: "ACCEPTED", name: "DevClub" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <GroupsHubClient
        initialGroups={[
          {
            id: GROUP_ID,
            name: "Member View Org",
            slug: "member-view-org",
            description: "Campus crew",
            avatarUrl: null,
            maxMembers: 50,
            joinMode: "INSTANT",
            joinCode: null,
            archivedAt: null,
            myRole: "MEMBER",
          },
          {
            id: "55555555-5555-4555-8555-555555555552",
            name: "Owner Org",
            slug: "owner-org",
            description: "Leads",
            avatarUrl: null,
            maxMembers: null,
            joinMode: "APPROVAL_REQUIRED",
            joinCode: "GRP-OWNR-1122",
            archivedAt: null,
            myRole: "OWNER",
          },
        ]}
        initialInvites={[
          {
            id: "inv-1",
            invitedRole: "STAFF",
            isMemberReferral: false,
            expiresAt: "2026-12-15T00:00:00Z",
            group: { id: "grp-inv", name: "DevClub", slug: "devclub", avatarUrl: null },
            invitedBy: { username: "alex_rivera", fullName: "Alex Rivera" },
          },
        ]}
      />,
    );

    expect(screen.getByText("GRP-OWNR-1122")).toBeInTheDocument();
    expect(screen.getByText("Member View Org")).toBeInTheDocument();
    const workspaceLinks = screen.getAllByRole("link", { name: /open workspace/i });
    expect(workspaceLinks[0]).toHaveAttribute("href", "/dashboard/groups/member-view-org");
    expect(workspaceLinks[1]).toHaveAttribute("href", "/dashboard/groups/owner-org");

    fireEvent.change(screen.getByLabelText(/join code/i), { target: { value: "GRP-DEMO-2026" } });
    fireEvent.click(screen.getByRole("button", { name: /^join group$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/groups/join",
        expect.objectContaining({ method: "POST" }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /accept invite/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/groups/invites/inv-1/accept",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  it("CreateGroupForm submits POST /api/groups and redirects to new workspace", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, groupId: GROUP_ID, slug: "robotics-ph", joinCode: "GRP-ROBO-1010" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<CreateGroupForm />);
    fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: "Robotics PH" } });
    fireEvent.change(screen.getByLabelText(/group handle/i), { target: { value: "robotics-ph" } });
    fireEvent.click(screen.getByRole("button", { name: /create group/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/groups", expect.objectContaining({ method: "POST" }));
      expect(mockPush).toHaveBeenCalledWith("/dashboard/groups/robotics-ph");
    });
  });

  it("GroupWorkspaceClient restricts ADMIN from settings/archive and allows approving referrals", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, outcome: "APPROVED" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <GroupWorkspaceClient
        currentUserId="user-admin"
        initialGroup={{
          id: GROUP_ID,
          name: "Sample CS Student Council",
          slug: "sample-cs-council",
          description: "Council",
          avatarUrl: null,
          maxMembers: 100,
          joinMode: "APPROVAL_REQUIRED",
          joinCode: "GRP-DEMO-2026",
          archivedAt: null,
          myRole: "ADMIN",
        }}
        initialMembers={[
          {
            userId: "user-owner",
            role: "OWNER",
            joinedAt: "2026-11-30T00:00:00Z",
            username: "alex_rivera",
            fullName: "Alex Rivera",
            avatarUrl: null,
          },
          {
            userId: "user-admin",
            role: "ADMIN",
            joinedAt: "2026-11-30T00:00:00Z",
            username: "carlo_mendoza",
            fullName: "Carlo Mendoza",
            avatarUrl: null,
          },
        ]}
        initialEvents={[]}
        initialInvites={[
          {
            id: "inv-ref-1",
            targetEmail: "peer@example.com",
            targetUsername: null,
            targetFullName: null,
            invitedRole: "MEMBER",
            isMemberReferral: true,
            adminApprovedAt: null,
            inviterUsername: "jamie_cruz",
            expiresAt: "2026-12-15T00:00:00Z",
          },
        ]}
        initialJoinRequests={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: /archive group/i })).not.toBeInTheDocument();
    expect(screen.getByText("GRP-DEMO-2026")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /invites & requests/i }));
    fireEvent.click(screen.getByRole("button", { name: /approve referral/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/groups/${GROUP_ID}/invites/inv-ref-1/approve`,
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  it("GroupJoinClient shows guest signup CTA with ?inviteCode and signed-in instant join", async () => {
    const { rerender } = render(
      <GroupJoinClient
        joinCode="GRP-DEMO-2026"
        signedIn={false}
        group={{
          id: GROUP_ID,
          name: "Sample CS Student Council",
          slug: "sample-cs-council",
          description: "Campus builders",
          avatarUrl: null,
          joinMode: "INSTANT",
          memberCount: 12,
          maxMembers: 100,
        }}
      />,
    );

    const signupLink = screen.getByRole("link", { name: /sign up to join/i });
    expect(signupLink).toHaveAttribute("href", "/signup?inviteCode=GRP-DEMO-2026");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, outcome: "JOINED", groupId: GROUP_ID }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    rerender(
      <GroupJoinClient
        joinCode="GRP-DEMO-2026"
        signedIn={true}
        group={{
          id: GROUP_ID,
          name: "Sample CS Student Council",
          slug: "sample-cs-council",
          description: "Campus builders",
          avatarUrl: null,
          joinMode: "INSTANT",
          memberCount: 12,
          maxMembers: 100,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /join group/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/groups/join", expect.objectContaining({ method: "POST" }));
    });
  });
});
