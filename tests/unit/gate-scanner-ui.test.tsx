import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { scannerStartMock, scannerStopMock, playAudioMock, pushMock } = vi.hoisted(() => ({
  scannerStartMock: vi.fn().mockResolvedValue(undefined),
  scannerStopMock: vi.fn().mockResolvedValue(undefined),
  playAudioMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("html5-qrcode", () => ({
  Html5Qrcode: class {
    isScanning = false;
    start = scannerStartMock;
    stop = scannerStopMock;
    clear = vi.fn();
  },
}));

vi.mock("@/components/scanner/AudioFeedback", () => ({
  playScannerTone: playAudioMock,
}));

import { GateScannerClient } from "@/components/scanner/GateScannerClient";

describe("Mobile Gate Scanner UI (3-State, Debounce & Code Fallback)", () => {
  const eventId = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    vi.restoreAllMocks();
    scannerStartMock.mockReset().mockResolvedValue(undefined);
    scannerStopMock.mockReset().mockResolvedValue(undefined);
    playAudioMock.mockClear();
    pushMock.mockReset();
  });

  it("renders Green, Yellow, and Red states and submits fallback ticketCode mode", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: "GREEN",
            code: "VALID",
            ticket: {
              id: "44444444-4444-4444-8444-444444444444",
              ticket_code: "ENR-8F3K-29QW",
              attendee_name: "Maria Santos",
              attendee_org: "PUP Computer Society",
              tier_name: "Student Pass",
              checked_in_at: "2026-11-29T06:05:00Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: "YELLOW",
            code: "ALREADY_CHECKED_IN",
            ticket: {
              id: "44444444-4444-4444-8444-444444444444",
              ticket_code: "ENR-8F3K-29QW",
              attendee_name: "Maria Santos",
              attendee_org: "PUP Computer Society",
              tier_name: "Student Pass",
              checked_in_at: "2026-11-29T06:05:00Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            state: "RED",
            code: "INVALID_SIGNATURE",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={41}
        totalIssued={100}
        actorLabel="Gate 1 - Maria"
      />,
    );

    const codeInput = screen.getByLabelText(/fallback ticket code/i);
    const verifyBtn = screen.getByRole("button", { name: /verify code/i });

    // 1. GREEN
    fireEvent.change(codeInput, { target: { value: "ENR-8F3K-29QW" } });
    fireEvent.click(verifyBtn);
    await waitFor(() => {
      expect(screen.getByText(/valid — checked in/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/maria santos/i)).toBeInTheDocument();
    expect(playAudioMock).toHaveBeenLastCalledWith("GREEN");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tickets/checkin",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          mode: "code",
          activeEventId: eventId,
          ticketCode: "ENR-8F3K-29QW",
        }),
      }),
    );

    // 2. YELLOW
    fireEvent.change(codeInput, { target: { value: "ENR-8F3K-29QW" } });
    fireEvent.click(verifyBtn);
    await waitFor(() => {
      expect(screen.getByText(/already checked in/i)).toBeInTheDocument();
    });
    expect(playAudioMock).toHaveBeenLastCalledWith("YELLOW");

    // 3. RED
    fireEvent.change(codeInput, { target: { value: "ENR-BAD1-9999" } });
    fireEvent.click(verifyBtn);
    await waitFor(() => {
      expect(screen.getByText(/invalid or tampered/i)).toBeInTheDocument();
    });
    expect(playAudioMock).toHaveBeenLastCalledWith("RED");
  });

  it("debounces identical decoded QR payloads within 2.5 seconds to a single network call", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          state: "GREEN",
          code: "VALID",
          ticket: {
            id: "44444444-4444-4444-8444-444444444444",
            ticket_code: "ENR-8F3K-29QW",
            attendee_name: "Maria Santos",
            attendee_org: "Sample Org",
            tier_name: "Student Pass",
            checked_in_at: "2026-11-29T06:05:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={0}
        totalIssued={10}
        actorLabel="Gate 1 - Maria"
        testOnlySimulateQr={(trigger) => {
          // Expose synchronous simulate button only in test harness
          return (
            <button
              type="button"
              onClick={() => trigger(`v1.${eventId}.44444444-4444-4444-8444-444444444444.sig`)}
            >
              Simulate QR
            </button>
          );
        }}
      />,
    );

    const simBtn = screen.getByRole("button", { name: /simulate qr/i });
    fireEvent.click(simBtn);
    fireEvent.click(simBtn);

    await waitFor(() => {
      expect(screen.getByText(/valid — checked in/i)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not throw DOM removeChild when Html5Qrcode.start clears #enrow-qr-reader before state flips", async () => {
    scannerStartMock.mockImplementationOnce(async () => {
      const container = document.getElementById("enrow-qr-reader");
      if (container) {
        container.innerHTML = '<video id="mock-qr-video"></video>';
      }
    });

    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={0}
        totalIssued={10}
        actorLabel="Gate 1 - Maria"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /start camera/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /pause camera/i })).toBeInTheDocument();
    });
    expect(document.getElementById("mock-qr-video")).toBeInTheDocument();
  });

  it("displays specific operator copy for WRONG_EVENT and EVENT_NOT_OPEN_FOR_CHECKIN RED outcomes", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ state: "RED", code: "WRONG_EVENT" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ state: "RED", code: "EVENT_NOT_OPEN_FOR_CHECKIN" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={0}
        totalIssued={10}
        actorLabel="Gate 1 - Maria"
      />,
    );

    const codeInput = screen.getByLabelText(/fallback ticket code/i);
    const verifyBtn = screen.getByRole("button", { name: /verify code/i });

    fireEvent.change(codeInput, { target: { value: "ENR-AAA1-BBB1" } });
    fireEvent.click(verifyBtn);
    await waitFor(() => {
      expect(screen.getByText(/wrong event/i)).toBeInTheDocument();
    });

    fireEvent.change(codeInput, { target: { value: "ENR-AAA1-BBB2" } });
    fireEvent.click(verifyBtn);
    await waitFor(() => {
      expect(screen.getByText(/event closed or cancelled/i)).toBeInTheDocument();
    });
  });

  it("shows scanner session expired headline instead of invalid ticket on 403 revoked gate pass", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Gate pass has been revoked or expired" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={0}
        totalIssued={10}
        actorLabel="Gate 1 - Maria"
      />,
    );

    fireEvent.change(screen.getByLabelText(/fallback ticket code/i), {
      target: { value: "ENR-AAA1-BBB3" },
    });
    fireEvent.click(screen.getByRole("button", { name: /verify code/i }));

    await waitFor(() => {
      expect(screen.getByText(/scanner session expired or revoked/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/gate pass has been revoked or expired/i)).toBeInTheDocument();
  });

  it("stops active camera stream and navigates to backHref when tapping Back (QA-P1-001)", async () => {
    render(
      <GateScannerClient
        eventId={eventId}
        eventTitle="Metro Campus Tech Summit 2026"
        initialCheckedIn={1}
        totalIssued={10}
        actorLabel="Alex Rivera"
        backHref={`/dashboard/events/${eventId}`}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /start camera/i }));
    await waitFor(() => {
      expect(scannerStartMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    await waitFor(() => {
      expect(scannerStopMock).toHaveBeenCalled();
      expect(pushMock).toHaveBeenCalledWith(`/dashboard/events/${eventId}`);
    });
  });
});
