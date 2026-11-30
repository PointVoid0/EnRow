import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GuestCheckoutForm } from "@/components/events/GuestCheckoutForm";
import { TicketRecoveryModal } from "@/components/events/TicketRecoveryModal";

describe("Guest Checkout Form & Self-Service Recovery UI", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const tiers = [
    {
      tier_id: "33333333-3333-4333-8333-333333333331",
      name: "Student Pass",
      description: "Free student admission",
      remaining_seats: 12,
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("omits residential Address field, requires RA 10173 consent, and shows neutral confirmation after submit", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          message:
            "Check your email — we've sent your registration confirmation or ticket recovery link.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <GuestCheckoutForm
        eventId={eventId}
        tiers={tiers}
        requiresApproval={false}
      />,
    );

    expect(screen.queryByLabelText(/^(street|home|residential)?\s*address$/i)).not.toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /reserve seat/i });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: "Maria Santos" },
    });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "maria@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/organization/i), {
      target: { value: "PUP Computer Society" },
    });
    fireEvent.change(screen.getByLabelText(/contact number/i), {
      target: { value: "09171234567" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /data privacy act/i }));

    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("allows opening self-service ticket recovery modal even when registration is closed or sold out", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          message: "If an active registration matches that email, a recovery link is on its way.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<TicketRecoveryModal eventId={eventId} />);

    fireEvent.click(screen.getByRole("button", { name: /lost your ticket\? resend link/i }));
    fireEvent.change(screen.getByLabelText(/registered email/i), {
      target: { value: "maria@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send recovery link/i }));

    await waitFor(() => {
      expect(screen.getByText(/recovery link is on its way/i)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/events/${eventId}/recover`,
      expect.objectContaining({ method: "POST" }),
    );
  });
});
