import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/maps/VenueMap", () => ({
  VenueMap: () => <div data-testid="venue-map" />,
}));

import { AttendeeCommandCenter } from "@/components/attendees/AttendeeCommandCenter";
import { EventEditorForm } from "@/components/events/EventEditorForm";
import { PayoutChannelsManager } from "@/components/payouts/PayoutChannelsManager";

describe("Phase 2C Organizer Payout Settings, Paid Tiers & Expected-Price Verification UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("PayoutChannelsManager uploads payout QR, creates channel, toggles active status, and renders audit logs", async () => {
    const createdChannel = {
      id: "66666666-6666-4666-8666-666666666661",
      provider: "GCASH" as const,
      label: "Council GCash",
      account_name: "Sample CS Council",
      account_number: "0917 000 0000",
      qr_image_url: "http://127.0.0.1:54321/storage/v1/object/public/public-media/payout-qrs/1/qr.png",
      is_active: true,
      created_at: "2026-11-30T10:00:00Z",
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ publicUrl: createdChannel.qr_image_url }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ channel: createdChannel }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ channel: { ...createdChannel, is_active: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <PayoutChannelsManager
        groupId={null}
        canManage={true}
        initialChannels={[]}
        initialAuditLogs={[
          {
            id: "audit-0",
            payout_channel_id: "66666666-6666-4666-8666-666666666660",
            actor_user_id: "11111111-1111-4111-8111-111111111111",
            action: "CREATED",
            created_at: "2026-11-29T09:00:00Z",
            new_snapshot: { label: "Legacy Maya" },
          },
        ]}
      />,
    );

    expect(screen.getByText(/CREATED/i)).toBeInTheDocument();

    const qrInput = screen.getByLabelText(/payout qr image/i);
    const qrFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "qr.png", {
      type: "image/png",
    });
    fireEvent.change(qrInput, { target: { files: [qrFile] } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/uploads/image",
        expect.objectContaining({ method: "POST" }),
      );
    });
    const uploadForm = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(uploadForm.get("kind")).toBe("payout_qr");

    fireEvent.change(screen.getByLabelText(/channel label/i), {
      target: { value: "Council GCash" },
    });
    fireEvent.change(screen.getByLabelText(/account name/i), {
      target: { value: "Sample CS Council" },
    });
    fireEvent.change(screen.getByLabelText(/account number/i), {
      target: { value: "0917 000 0000" },
    });

    fireEvent.click(screen.getByRole("button", { name: /add payout channel/i }));

    await waitFor(() => {
      expect(screen.getByText("Council GCash")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /deactivate/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/payout-channels/${createdChannel.id}`,
        expect.objectContaining({ method: "DELETE" }),
      );
    });
  });

  it("EventEditorForm submits custom paid tier (₱250 -> 25000 centavos) and seatHoldMinutes=25", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ event: { id: "22222222-2222-4222-8222-222222222226" } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<EventEditorForm />);

    fireEvent.change(screen.getByLabelText(/event title/i), {
      target: { value: "Paid Tech Workshop" },
    });
    fireEvent.change(screen.getByLabelText(/venue name/i), {
      target: { value: "Bulwagang Rizal" },
    });
    fireEvent.change(screen.getByLabelText(/seat hold window/i), {
      target: { value: "25" },
    });
    fireEvent.change(screen.getByLabelText(/tier 1 price/i), {
      target: { value: "250.05" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create draft event/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/events",
        expect.objectContaining({ method: "POST" }),
      );
    });

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.seatHoldMinutes).toBe(25);
    expect(sentBody.tiers[0].priceCentavos).toBe(25005);
  });

  it("AttendeeCommandCenter filters Pending Verification, opens Expected-Price Verify Receipt modal, and approves", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            expectedAmountCentavos: 25000,
            paymentRefNormalized: "GC123456",
            signedUrl: "https://storage.example.local/signed-receipt",
            payoutChannel: {
              id: "66666666-6666-4666-8666-666666666661",
              provider: "GCASH",
              label: "Council GCash",
              accountName: "Sample CS Council",
              accountNumber: "0917 000 0000",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ticket: { id: "tkt-paid", status: "ISSUED" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <AttendeeCommandCenter
        eventId="22222222-2222-4222-8222-222222222226"
        attendees={[
          {
            id: "tkt-free",
            ticketCode: "ENR-FREE-0001",
            attendeeName: "Juan Free",
            attendeeEmail: "juan@example.com",
            attendeeOrg: "Org A",
            attendeePhone: "09170000001",
            tierName: "Free Pass",
            status: "ISSUED",
            emailStatus: "SENT",
            checkedInAt: null,
          },
          {
            id: "tkt-paid",
            ticketCode: "ENR-PAID-0002",
            attendeeName: "Maria Paid",
            attendeeEmail: "maria@example.com",
            attendeeOrg: "Org B",
            attendeePhone: "09170000002",
            tierName: "Workshop Pass",
            status: "PENDING_VERIFICATION",
            emailStatus: "SENT",
            checkedInAt: null,
            expectedAmountCentavos: 25000,
            paymentRefNormalized: "GC123456",
          },
        ]}
      />,
    );

    fireEvent.change(screen.getByLabelText(/filter ticket status/i), {
      target: { value: "PENDING_VERIFICATION" },
    });

    expect(screen.queryByText("Juan Free")).not.toBeInTheDocument();
    expect(screen.getByText("Maria Paid")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /verify receipt/i }));

    await waitFor(() => {
      expect(screen.getByAltText(/payment receipt screenshot/i)).toHaveAttribute(
        "src",
        "https://storage.example.local/signed-receipt",
      );
    });
    expect(screen.getByText("₱250")).toBeInTheDocument();
    expect(screen.getAllByText("GC123456").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Council GCash/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /approve & issue qr/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tickets/tkt-paid/approve",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });
});
