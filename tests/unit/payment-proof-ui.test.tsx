import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuestCheckoutForm } from "@/components/events/GuestCheckoutForm";
import { PaymentProofPanel } from "@/components/tickets/PaymentProofPanel";

const CHANNEL = {
  id: "66666666-6666-4666-8666-666666666661",
  provider: "GCASH" as const,
  label: "Sample CS Council",
  accountName: "Sample CS Council",
  accountNumber: "0917 000 0000",
  qrImageUrl: "/demo/mock-ewallet-qr.png",
};

describe("Phase 2C Paid Checkout & Payment Proof Upload UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis.URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(() => "blob:mock-receipt-preview"),
    });
    Object.defineProperty(globalThis.URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  it("displays formatted tier prices and paid hold copy in GuestCheckoutForm", () => {
    render(
      <GuestCheckoutForm
        eventId="22222222-2222-4222-8222-222222222226"
        requiresApproval={false}
        seatHoldMinutes={25}
        tiers={[
          {
            tier_id: "33333333-3333-4333-8333-333333333336",
            name: "Workshop Pass",
            description: "Paid workshop ticket",
            remaining_seats: 15,
            price_centavos: 25000,
          },
        ]}
      />,
    );

    expect(screen.getByText(/Workshop Pass · ₱250/)).toBeInTheDocument();
    expect(screen.getByText(/25 minutes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reserve seat & pay ₱250/i })).toBeInTheDocument();
  });

  it("submits proof FormData, surfaces 409 error, and transitions to Pending Verification summary", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "That e-wallet reference number has already been submitted." }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "PENDING_VERIFICATION",
            paymentRefNormalized: "GC123456",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );

    render(
      <PaymentProofPanel
        ticketId="44444444-4444-4444-8444-444444444443"
        status="PENDING_PAYMENT"
        expectedAmountCentavos={25000}
        holdExpiresAt={new Date(Date.now() + 15 * 60 * 1000).toISOString()}
        paymentRefNormalized={null}
        paymentProofUploadedAt={null}
        payoutChannels={[CHANNEL]}
        statusToken="mock-status-token-placeholder"
        timezone="Asia/Manila"
        isEventClosedOrCancelled={false}
      />,
    );

    expect(screen.getAllByText("₱250").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("0917 000 0000")).toBeInTheDocument();
    expect(screen.getByText(/Time left to submit proof/i)).toBeInTheDocument();

    const refInput = screen.getByLabelText(/e-wallet reference number/i);
    fireEvent.change(refInput, { target: { value: "GC-123 456" } });

    const fileInput = screen.getByLabelText(/payment receipt screenshot/i);
    const receipt = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "receipt.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [receipt] } });

    fireEvent.click(screen.getByRole("button", { name: /submit payment proof/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/already been submitted/i);
    });

    fireEvent.click(screen.getByRole("button", { name: /submit payment proof/i }));

    await waitFor(() => {
      expect(screen.getByText(/pending organizer verification/i)).toBeInTheDocument();
    });
    expect(screen.getByText("GC123456")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const lastInit = fetchMock.mock.calls[1]?.[1];
    expect(lastInit?.body).toBeInstanceOf(FormData);
    const submittedForm = lastInit?.body as FormData;
    expect(submittedForm.get("statusToken")).toBe("mock-status-token-placeholder");
  });

  it("locks proof submission cleanly when holdExpiresAt has expired", () => {
    render(
      <PaymentProofPanel
        ticketId="44444444-4444-4444-8444-444444444443"
        status="PENDING_PAYMENT"
        expectedAmountCentavos={25000}
        holdExpiresAt={new Date(Date.now() - 60 * 1000).toISOString()}
        paymentRefNormalized={null}
        paymentProofUploadedAt={null}
        payoutChannels={[CHANNEL]}
        timezone="Asia/Manila"
        isEventClosedOrCancelled={false}
      />,
    );

    expect(screen.getByText(/seat hold has expired/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit payment proof/i })).not.toBeInTheDocument();
  });
});
