import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TicketWalletClient } from "@/components/wallet/TicketWalletClient";
import { DirectorySearchClient } from "@/components/search/DirectorySearchClient";
import type { WalletTicketItem } from "@/lib/server/tickets/wallet";

function makeWalletItem(overrides: Partial<WalletTicketItem>): WalletTicketItem {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    ticketCode: "ENR-TEST-0001",
    status: "ISSUED",
    attendeeName: "Maria Santos",
    attendeeOrg: "UP Diliman",
    tierName: "General Admission",
    priceCentavos: 0,
    holdExpiresAt: null,
    checkedInAt: null,
    rejectionReason: null,
    revocationReason: null,
    qrPayload: "v1.evt.tkt.sig",
    event: {
      id: "22222222-2222-4222-8222-222222222222",
      slug: "campus-tech-summit-2026",
      title: "Campus Tech Summit 2026",
      status: "PUBLISHED",
      venueName: "UP Engineering Theater",
      venueAddress: "Quezon City",
      venueLat: 14.65,
      venueLng: 121.06,
      timezone: "Asia/Manila",
      startsAt: "2027-03-10T09:00:00.000Z",
      endsAt: "2027-03-10T17:00:00.000Z",
    },
    ...overrides,
  };
}

describe("Phase 2A Ticket Wallet & Directory Search UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("TicketWalletClient shows Upcoming badges by default, switches to Past Events, and links to pass details", () => {
    const upcoming: WalletTicketItem[] = [
      makeWalletItem({
        id: "aaaa0001-1111-4111-8111-111111111111",
        ticketCode: "ENR-ISSU-0001",
        status: "ISSUED",
      }),
      makeWalletItem({
        id: "aaaa0002-1111-4111-8111-111111111112",
        ticketCode: "ENR-PEND-0002",
        status: "PENDING_PAYMENT",
        qrPayload: null,
        holdExpiresAt: "2027-03-09T10:25:00.000Z",
        event: {
          ...makeWalletItem({}).event,
          title: "Pending Payment Workshop",
        },
      }),
      makeWalletItem({
        id: "aaaa0003-1111-4111-8111-111111111113",
        ticketCode: "ENR-VERF-0003",
        status: "PENDING_VERIFICATION",
        qrPayload: null,
        event: {
          ...makeWalletItem({}).event,
          title: "Pending Verification Meetup",
        },
      }),
      makeWalletItem({
        id: "aaaa0004-1111-4111-8111-111111111114",
        ticketCode: "ENR-APPR-0004",
        status: "PENDING_APPROVAL",
        qrPayload: null,
        event: {
          ...makeWalletItem({}).event,
          title: "Pending Approval Forum",
        },
      }),
    ];

    const past: WalletTicketItem[] = [
      makeWalletItem({
        id: "bbbb0001-1111-4111-8111-111111111111",
        ticketCode: "ENR-PAST-0001",
        status: "CHECKED_IN",
        qrPayload: null,
        checkedInAt: "2025-11-20T09:15:00.000Z",
        event: {
          ...makeWalletItem({}).event,
          slug: "campus-hackathon-2025",
          title: "Campus Hackathon 2025",
          status: "COMPLETED",
          startsAt: "2025-11-20T09:00:00.000Z",
          endsAt: "2025-11-20T18:00:00.000Z",
        },
      }),
    ];

    render(<TicketWalletClient upcoming={upcoming} past={past} />);

    expect(screen.getByText("Campus Tech Summit 2026")).toBeInTheDocument();
    expect(screen.getByText("Issued")).toBeInTheDocument();
    expect(screen.getByText("Pending Payment")).toBeInTheDocument();
    expect(screen.getByText("Pending Verification")).toBeInTheDocument();
    expect(screen.getByText("Pending Approval")).toBeInTheDocument();
    expect(screen.queryByText("Campus Hackathon 2025")).not.toBeInTheDocument();

    const links = screen.getAllByRole("link", { name: /view pass/i });
    expect(links[0]).toHaveAttribute(
      "href",
      "/wallet/tickets/aaaa0001-1111-4111-8111-111111111111",
    );

    fireEvent.click(screen.getByRole("tab", { name: /past events/i }));
    expect(screen.getByText("Campus Hackathon 2025")).toBeInTheDocument();
    expect(screen.getByText("Checked In")).toBeInTheDocument();
  });

  it("DirectorySearchClient queries /api/search, links organizers to /u/[username], and shows empty state", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            events: [
              {
                id: "evt-1",
                slug: "campus-tech-summit-2026",
                title: "Campus Tech Summit 2026",
                status: "PUBLISHED",
                venue_name: "UP Theater",
                timezone: "Asia/Manila",
                starts_at: "2027-03-10T09:00:00.000Z",
                ends_at: "2027-03-10T17:00:00.000Z",
              },
            ],
            organizers: [
              {
                id: "org-1",
                username: "alex_rivera",
                full_name: "Alex Rivera",
                avatar_url: null,
              },
            ],
            groups: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ events: [], organizers: [], groups: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <DirectorySearchClient
        initialQuery=""
        initialResults={{ events: [], organizers: [], groups: [] }}
      />,
    );

    const input = screen.getByRole("searchbox", { name: /search/i });
    fireEvent.change(input, { target: { value: "campus" } });
    fireEvent.click(screen.getByRole("button", { name: /^search$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/search?q=campus",
        expect.any(Object),
      );
      expect(screen.getByText("Campus Tech Summit 2026")).toBeInTheDocument();
      const orgLink = screen.getByRole("link", { name: /alex rivera/i });
      expect(orgLink).toHaveAttribute("href", "/u/alex_rivera");
    });

    fireEvent.change(input, { target: { value: "zzzznone" } });
    fireEvent.click(screen.getByRole("button", { name: /^search$/i }));

    await waitFor(() => {
      expect(screen.getByText(/no matching public events or organizers/i)).toBeInTheDocument();
    });
  });
});
