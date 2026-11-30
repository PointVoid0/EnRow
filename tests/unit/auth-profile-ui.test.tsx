import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();
let mockSearchParams = new URLSearchParams("email=maria@example.com");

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
import { ProfileSettingsForm } from "@/components/profile/ProfileSettingsForm";

describe("Phase 2A OTP Auth UI & Profile Settings Form", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    mockSearchParams = new URLSearchParams("email=maria@example.com");
  });

  it("SignupPage collects @username and optional inviteCode and navigates to /verify-otp", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, requiresOtp: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<SignupPage />);

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: "Maria Santos" },
    });
    fireEvent.change(screen.getByLabelText(/username/i), {
      target: { value: "Maria_Santos" },
    });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "Maria@Example.com" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "maple river autumn cloud 2026" },
    });
    fireEvent.change(screen.getByLabelText(/group invite code/i), {
      target: { value: "GRP-DEVCON-01" },
    });

    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/signup",
        expect.objectContaining({ method: "POST" }),
      );
      expect(mockReplace).toHaveBeenCalledWith(
        "/verify-otp?email=maria%40example.com&inviteCode=GRP-DEVCON-01",
      );
    });
  });

  it("VerifyOtpPage handles resend before verification and shows linked guest ticket count after verifying", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, linkedTickets: 3 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(<VerifyOtpPage />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/resend-otp",
        expect.objectContaining({ method: "POST" }),
      );
    });

    fireEvent.change(screen.getByLabelText(/verification code/i), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /verify account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/verify-otp",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByText(/3 prior guest tickets/i)).toBeInTheDocument();
    });
  });

  it("ProfileSettingsForm shows private-by-default toggles, uploads avatar, and saves profile", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            path: "avatars/user-1/pic.webp",
            publicUrl:
              "http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/user-1/pic.webp",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "user-1",
            fullName: "Maria Santos",
            email: "maria@example.com",
            username: "maria_santos",
            avatarUrl:
              "http://127.0.0.1:54321/storage/v1/object/public/public-media/avatars/user-1/pic.webp",
            showEventsAttended: true,
            showGroupsJoined: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <ProfileSettingsForm
        initialProfile={{
          id: "user-1",
          fullName: "Maria Santos",
          email: "maria@example.com",
          username: "maria_santos",
          avatarUrl: null,
          showEventsAttended: false,
          showGroupsJoined: false,
        }}
      />,
    );

    expect(screen.getByText(/private by default/i)).toBeInTheDocument();
    const eventsToggle = screen.getByLabelText(/show public events attended/i) as HTMLInputElement;
    expect(eventsToggle.checked).toBe(false);

    const fileInput = screen.getByLabelText(/profile avatar/i);
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "avatar.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/uploads/image",
        expect.objectContaining({ method: "POST" }),
      );
    });

    fireEvent.click(eventsToggle);
    fireEvent.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/profile",
        expect.objectContaining({ method: "PATCH" }),
      );
    });
  });
});
