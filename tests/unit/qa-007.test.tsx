import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSignOut, mockGetUser, mockRpc, mockTicketsUpdateIs } = vi.hoisted(() => ({
  mockSignOut: vi.fn().mockResolvedValue({ error: null }),
  mockGetUser: vi.fn(),
  mockRpc: vi.fn().mockResolvedValue({ data: 1, error: null }),
  mockTicketsUpdateIs: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: vi.fn((cb: () => unknown) => Promise.resolve(cb())),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({
    auth: {
      signOut: mockSignOut,
      getUser: mockGetUser,
    },
    rpc: mockRpc,
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      })),
    })),
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(() => ({
    rpc: mockRpc,
    from: vi.fn((table: string) => {
      if (table === "events") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: "22222222-2222-4222-8222-222222222222", visibility: "PUBLIC", group_id: null },
                error: null,
              }),
            })),
          })),
        };
      }
      if (table === "tickets") {
        return {
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              is: mockTicketsUpdateIs,
            })),
          })),
        };
      }
      return {};
    }),
  })),
}));

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchTicketIssuedEmail: vi.fn().mockResolvedValue(undefined),
  dispatchPendingApprovalEmail: vi.fn().mockResolvedValue(undefined),
  dispatchRecoveryEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/server/tickets/status-token", () => ({
  createTicketStatusToken: vi.fn().mockResolvedValue("rec-tok"),
  hasRecentRecoveryToken: vi.fn().mockResolvedValue(true),
}));

import { POST as signoutPost } from "@/app/auth/signout/route";
import { POST as registerPost } from "@/app/api/events/[eventId]/register/route";
import { DashboardTabsClient } from "@/components/dashboard/DashboardTabsClient";
import { GuestCheckoutForm } from "@/components/events/GuestCheckoutForm";
import { TicketWalletClient } from "@/components/wallet/TicketWalletClient";
import { getUserWalletTickets } from "@/lib/server/tickets/wallet";
import { resetRateLimiterForTests } from "@/lib/server/auth/rate-limit";

describe("QA-P1+P2-007: signout home, events link, checkout autofill & wallet ticket linking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterForTests();
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "maria@example.com" } },
    });
  });

  it("redirects signout POST cleanly to the welcome page / instead of /login", async () => {
    const req = new NextRequest("http://localhost:3000/auth/signout", { method: "POST" });
    const res = await signoutPost(req);
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/");
  });

  it("links TicketWalletClient 'Browse public events' CTA to /events instead of /search", () => {
    render(<TicketWalletClient upcoming={[]} past={[]} />);
    const browseLink = screen.getByRole("link", { name: /browse public events/i });
    expect(browseLink).toHaveAttribute("href", "/events");
  });

  it("autofills signed-in user Full Name + Email only and links to /wallet on confirmation", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          message: "Confirmation sent.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <GuestCheckoutForm
        eventId="22222222-2222-4222-8222-222222222222"
        tiers={[{ tier_id: "33333333-3333-4333-8333-333333333331", name: "GA", description: "", remaining_seats: 10 }]}
        requiresApproval={false}
        initialFullName="Maria Santos"
        initialEmail="maria@example.com"
        isSignedIn={true}
      />,
    );

    expect(screen.getByLabelText(/full name/i)).toHaveValue("Maria Santos");
    expect(screen.getByLabelText(/email address/i)).toHaveValue("maria@example.com");
    expect(screen.getByLabelText(/organization/i)).toHaveValue("");
    expect(screen.getByLabelText(/contact number/i)).toHaveValue("");

    fireEvent.change(screen.getByLabelText(/contact number/i), {
      target: { value: "09171234567" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /reserve seat/i }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /open ticket wallet/i })).toHaveAttribute(
        "href",
        "/dashboard?tab=wallet",
      );
    });
  });

  it("switches dashboard view cleanly between Your Events and Ticket Wallet tabs in-place", () => {
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    render(
      <DashboardTabsClient
        initialTab="events"
        events={[
          {
            id: "22222222-2222-4222-8222-222222222222",
            slug: "arctic-summit-2026",
            title: "Arctic Summit 2026",
            status: "PUBLISHED",
            visibility: "PUBLIC",
            groupName: "Sample CS Student Council",
            startsAt: "2027-03-10T09:00:00.000Z",
            endsAt: "2027-03-10T17:00:00.000Z",
            timezone: "Asia/Manila",
            venueName: "Manila Ice Hall",
          },
        ]}
        upcomingTickets={[
          {
            id: "44444444-4444-4444-8444-444444444444",
            ticketCode: "ENR-TEST-1001",
            status: "ISSUED",
            attendeeName: "Maria Santos",
            attendeeOrg: "UP",
            tierName: "General Admission",
            priceCentavos: 0,
            holdExpiresAt: null,
            checkedInAt: null,
            rejectionReason: null,
            revocationReason: null,
            qrPayload: "v1.evt.tkt.sig",
            event: {
              id: "22222222-2222-4222-8222-222222222222",
              slug: "arctic-summit-2026",
              title: "Arctic Wallet Pass Event",
              status: "PUBLISHED",
              venueName: "Manila Ice Hall",
              venueAddress: "Manila",
              venueLat: null,
              venueLng: null,
              timezone: "Asia/Manila",
              startsAt: "2027-03-10T09:00:00.000Z",
              endsAt: "2027-03-10T17:00:00.000Z",
            },
          },
        ]}
        pastTickets={[]}
      />,
    );

    expect(screen.getByText("Arctic Summit 2026")).toBeInTheDocument();
    expect(screen.queryByText("Arctic Wallet Pass Event")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /ticket wallet/i }));
    expect(screen.getByText("Arctic Wallet Pass Event")).toBeInTheDocument();
    expect(screen.queryByText("Arctic Summit 2026")).not.toBeInTheDocument();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/dashboard?tab=wallet");

    fireEvent.click(screen.getByRole("tab", { name: /your events/i }));
    expect(screen.getByText("Arctic Summit 2026")).toBeInTheDocument();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/dashboard");
  });

  it("runs link_verified_guest_tickets when loading wallet and links user_id on DUPLICATE_EMAIL", async () => {
    await getUserWalletTickets("user-1");
    expect(mockRpc).toHaveBeenCalledWith("link_verified_guest_tickets");

    mockRpc.mockResolvedValueOnce({
      data: {
        outcome: "DUPLICATE_EMAIL",
        existing_ticket_id: "44444444-4444-4444-8444-444444444444",
        existing_status: "ISSUED",
      },
      error: null,
    });

    const regRes = await registerPost(
      new Request("http://localhost:3000/api/events/22222222-2222-4222-8222-222222222222/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.9" },
        body: JSON.stringify({
          tierId: "33333333-3333-4333-8333-333333333331",
          attendeeName: "Maria Santos",
          attendeeEmail: "maria@example.com",
          attendeeOrg: "UP",
          attendeePhone: "09171234567",
          ra10173Consent: true,
        }),
      }),
      { params: Promise.resolve({ eventId: "22222222-2222-4222-8222-222222222222" }) },
    );
    expect(regRes.status).toBe(200);
    await waitFor(() => {
      expect(mockTicketsUpdateIs).toHaveBeenCalledWith("user_id", null);
    });
  });
});
