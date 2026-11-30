import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();
const mockResetPasswordForEmail = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockGetUser = vi.fn();
const mockRpc = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: mockRefresh,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createBrowserSupabaseClient: () => ({
    auth: {
      resetPasswordForEmail: mockResetPasswordForEmail,
      signInWithPassword: mockSignInWithPassword,
      getUser: mockGetUser,
    },
    rpc: mockRpc,
  }),
}));

import ForgotPasswordPage from "@/app/(auth)/forgot-password/page";
import { HomeLandingClient } from "@/components/auth/HomeLandingClient";

describe("QA fixes — Welcome landing, slide-in AuthDrawer & ForgotPassword reload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: null } });
  });

  it("renders plain non-jargon copy and opens/switches/closes right-side AuthDrawer when signed out", async () => {
    render(<HomeLandingClient signedInUser={null} />);

    expect(screen.getByText(/digital ticket preview/i)).toBeInTheDocument();
    expect(screen.getByText(/your event pass/i)).toBeInTheDocument();
    expect(screen.queryByText(/hmac-sha256/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/v1\.22222222/i)).not.toBeInTheDocument();

    const logoLink = screen.getByRole("link", { name: /^enrow$/i });
    expect(logoLink).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /browse upcoming events/i })).toHaveAttribute(
      "href",
      "/events",
    );

    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/organizer sign in/i);

    fireEvent.click(within(dialog).getByRole("button", { name: /create account/i }));
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows @username -> /dashboard without Profile button on welcome header when signed in", () => {
    render(
      <HomeLandingClient
        signedInUser={{
          id: "user-maria",
          username: "maria_santos",
          fullName: "Maria Santos",
          email: "attendee@example.com",
        }}
      />,
    );

    const logoLink = screen.getByRole("link", { name: /^enrow$/i });
    expect(logoLink).toHaveAttribute("href", "/dashboard");

    const userLink = screen.getByRole("link", { name: /@maria_santos/i });
    expect(userLink).toHaveAttribute("href", "/dashboard");

    expect(screen.getByRole("link", { name: /ticket wallet/i })).toHaveAttribute(
      "href",
      "/dashboard?tab=wallet",
    );
    expect(screen.queryByRole("link", { name: /^profile$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^profile$/i })).not.toBeInTheDocument();
  });

  it("redirects ForgotPasswordPage to / when reloaded after requesting a reset", async () => {
    const { unmount } = render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "maria@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    await waitFor(() => {
      expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem("enrow_reset_requested")).toBe("1");
    });

    unmount();
    render(<ForgotPasswordPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/");
    });
  });
});
