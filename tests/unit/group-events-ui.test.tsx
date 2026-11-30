import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("@/components/maps/VenueMap", () => ({
  VenueMap: () => <div data-testid="venue-map" />,
}));

import { EventEditorForm } from "@/components/events/EventEditorForm";
import { AccountScannersManager } from "@/components/scanner/AccountScannersManager";
import { GuestCheckoutForm } from "@/components/events/GuestCheckoutForm";
import { DirectorySearchClient } from "@/components/search/DirectorySearchClient";

const GROUP_ID = "55555555-5555-4555-8555-555555555551";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const SCANNER_USER_ID = "11111111-1111-4111-8111-111111111113";

describe("Phase 2B Event Editor, Account Scanners, Group-Only Checkout & Live Group Search", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    mockRefresh.mockReset();
  });

  it("EventEditorForm supports selecting a group host, GROUP_ONLY visibility, and submitting groupId + bannerUrl", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ event: { id: EVENT_ID } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <EventEditorForm
        managedGroups={[
          { id: GROUP_ID, name: "Sample CS Student Council", slug: "sample-cs-council" },
        ]}
      />,
    );

    const hostSelect = screen.getByLabelText(/host account/i);
    const visSelect = screen.getByLabelText(/visibility/i);

    // GROUP_ONLY should not be selectable under Personal account
    expect(screen.queryByRole("option", { name: /group members only/i })).not.toBeInTheDocument();

    fireEvent.change(hostSelect, { target: { value: GROUP_ID } });
    expect(screen.getByRole("option", { name: /group members only/i })).toBeInTheDocument();

    fireEvent.change(visSelect, { target: { value: "GROUP_ONLY" } });
    fireEvent.change(screen.getByLabelText(/event title/i), {
      target: { value: "Officers Assembly" },
    });
    fireEvent.change(screen.getByLabelText(/venue name/i), { target: { value: "Hall 2B" } });

    fireEvent.click(screen.getByRole("button", { name: /create draft/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/events",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining(`"groupId":"${GROUP_ID}"`),
        }),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/events",
        expect.objectContaining({
          body: expect.stringContaining('"visibility":"GROUP_ONLY"'),
        }),
      );
    });
  });

  it("AccountScannersManager adds @username scanner and revokes existing scanner", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            scanner: {
              id: "scan-1",
              scannerUserId: SCANNER_USER_ID,
              createdAt: "2026-11-30T00:00:00Z",
              username: "jamie_cruz",
              fullName: "Jamie Cruz",
              avatarUrl: null,
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(<AccountScannersManager eventId={EVENT_ID} isGroupHosted={true} initialScanners={[]} />);

    expect(screen.getByText(/Group Staff members can already scan/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/scanner username/i), {
      target: { value: "@jamie_cruz" },
    });
    fireEvent.click(screen.getByRole("button", { name: /assign scanner/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/events/${EVENT_ID}/scanners`,
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByText("@jamie_cruz")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /remove scanner/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/events/${EVENT_ID}/scanners/${SCANNER_USER_ID}`,
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(screen.queryByText("@jamie_cruz")).not.toBeInTheDocument();
    });
  });

  it("GuestCheckoutForm locks attendeeEmail when lockedEmail is supplied for GROUP_ONLY", async () => {
    render(
      <GuestCheckoutForm
        eventId={EVENT_ID}
        tiers={[{ tier_id: "tier-1", name: "Member Pass", description: "Free", remaining_seats: 10 }]}
        requiresApproval={false}
        lockedEmail="officer@example.com"
      />,
    );

    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    expect(emailInput.value).toBe("officer@example.com");
    expect(emailInput.readOnly).toBe(true);
  });

  it("DirectorySearchClient renders live Groups links and omits PR 2B placeholder copy", () => {
    render(
      <DirectorySearchClient
        initialQuery="CS"
        initialResults={{
          events: [],
          organizers: [],
          groups: [
            {
              id: GROUP_ID,
              slug: "sample-cs-council",
              name: "Sample CS Student Council",
              description: "Official campus developer chapter.",
              avatar_url: null,
            },
          ],
        }}
      />,
    );

    const groupLink = screen.getByRole("link", { name: /Sample CS Student Council/i });
    expect(groupLink).toHaveAttribute("href", "/groups/sample-cs-council");
    expect(screen.queryByText(/launch in PR 2B/i)).not.toBeInTheDocument();
  });
});
