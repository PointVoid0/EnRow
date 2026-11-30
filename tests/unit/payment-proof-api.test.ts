// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  afterMock,
  mockGetUser,
  mockAdminFrom,
  mockAdminRpc,
  mockStorageRemove,
  mockStorageCreateSignedUrl,
  mockUploadProof,
  mockVerifyStatusToken,
  mockRequireHostForTicket,
  mockDispatchPaymentHoldEmail,
  mockDispatchTicketIssuedEmail,
} = vi.hoisted(() => ({
  afterMock: vi.fn((cb: () => unknown) => cb()),
  mockGetUser: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockAdminRpc: vi.fn(),
  mockStorageRemove: vi.fn().mockResolvedValue({ data: [], error: null }),
  mockStorageCreateSignedUrl: vi.fn(),
  mockUploadProof: vi.fn(),
  mockVerifyStatusToken: vi.fn(),
  mockRequireHostForTicket: vi.fn(),
  mockDispatchPaymentHoldEmail: vi.fn().mockResolvedValue(undefined),
  mockDispatchTicketIssuedEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: afterMock,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: mockAdminFrom,
    rpc: mockAdminRpc,
    storage: {
      from: () => ({
        remove: mockStorageRemove,
        createSignedUrl: mockStorageCreateSignedUrl,
      }),
    },
  }),
}));

vi.mock("@/lib/server/uploads/image-upload", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/uploads/image-upload")>();
  return {
    ...actual,
    uploadPrivatePaymentProof: mockUploadProof,
  };
});

vi.mock("@/lib/server/tickets/status-token", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/tickets/status-token")>();
  return {
    ...actual,
    verifyTicketStatusTokenForTicket: mockVerifyStatusToken,
  };
});

vi.mock("@/lib/server/auth/host-auth", () => ({
  requireEventHostForTicket: mockRequireHostForTicket,
}));

vi.mock("@/lib/server/email/dispatch", () => ({
  dispatchTicketIssuedEmail: mockDispatchTicketIssuedEmail,
  dispatchPendingApprovalEmail: vi.fn().mockResolvedValue(undefined),
  dispatchPaymentHoldEmail: mockDispatchPaymentHoldEmail,
  dispatchRecoveryEmail: vi.fn().mockResolvedValue(undefined),
}));

import { POST as registerPost } from "@/app/api/events/[eventId]/register/route";
import { POST as approvePost } from "@/app/api/tickets/[ticketId]/approve/route";
import { GET as proofSignedUrlGet } from "@/app/api/tickets/[ticketId]/payment-proof-url/route";
import { POST as submitProofPost } from "@/app/api/tickets/payment-proof/route";
import { ImageUploadError } from "@/lib/server/uploads/image-upload";

const EVT_ID = "22222222-2222-4222-8222-222222222226";
const TIER_ID = "33333333-3333-4333-8333-333333333336";
const TKT_ID = "44444444-4444-4444-8444-444444444443";
const CHANNEL_ID = "66666666-6666-4666-8666-666666666661";
const USER_ID = "11111111-1111-4111-8111-111111111112";
const HOST_ID = "11111111-1111-4111-8111-111111111111";

function buildProofForm(overrides?: { fileType?: string; statusToken?: string }) {
  const form = new FormData();
  form.set("ticketId", TKT_ID);
  form.set("payoutChannelId", CHANNEL_ID);
  form.set("paymentReference", "GC-123 456");
  if (overrides?.statusToken) {
    form.set("statusToken", overrides.statusToken);
  }
  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "receipt.png", {
    type: overrides?.fileType ?? "image/png",
  });
  form.set("file", file);
  return form;
}

describe("Phase 2C Paid Checkout, Proof Upload, Signed URL & Approve APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID, email: "maria@example.com" } } });
    mockVerifyStatusToken.mockResolvedValue(false);
    mockUploadProof.mockResolvedValue({ path: `${EVT_ID}/${TKT_ID}/proof.webp` });
    mockRequireHostForTicket.mockResolvedValue({
      ok: true,
      userId: HOST_ID,
      eventId: EVT_ID,
      eventStatus: "PUBLISHED",
      actorLabel: "Alex Rivera",
    });
  });

  it("schedules dispatchPaymentHoldEmail and returns neutral confirmation on paid checkout without leaking ticketId", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "events") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: EVT_ID, visibility: "PUBLIC", group_id: null },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });
    mockAdminRpc.mockResolvedValueOnce({
      data: {
        outcome: "CREATED",
        ticket_id: TKT_ID,
        status: "PENDING_PAYMENT",
      },
      error: null,
    });

    const res = await registerPost(
      new Request(`http://localhost:3000/api/events/${EVT_ID}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tierId: TIER_ID,
          attendeeName: "Maria Santos",
          attendeeEmail: "maria@example.com",
          attendeeOrg: "UP Diliman",
          attendeePhone: "09170000001",
          ra10173Consent: true,
        }),
      }),
      { params: Promise.resolve({ eventId: EVT_ID }) },
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ticketId).toBeUndefined();
    expect(mockDispatchPaymentHoldEmail).toHaveBeenCalledWith(TKT_ID);
  });

  it("authorizes guest via statusToken, blocks SVG via sharp helper (400), and removes orphaned Storage file on failed RPC (409)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockVerifyStatusToken.mockResolvedValue(true);

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "tickets") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: TKT_ID,
                  event_id: EVT_ID,
                  user_id: null,
                  status: "PENDING_PAYMENT",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    // SVG rejected by sharp magic-byte guard
    mockUploadProof.mockRejectedValueOnce(
      new ImageUploadError("SVG images are not allowed.", 400),
    );
    const svgRes = await submitProofPost(
      new Request("http://localhost:3000/api/tickets/payment-proof", {
        method: "POST",
        body: buildProofForm({ fileType: "image/svg+xml", statusToken: "valid-guest-status-token-123456" }),
      }),
    );
    expect(svgRes.status).toBe(400);

    // Duplicate reference RPC failure MUST clean up uploaded Storage object
    mockUploadProof.mockResolvedValueOnce({ path: `${EVT_ID}/${TKT_ID}/orphan.webp` });
    mockAdminRpc.mockResolvedValueOnce({
      data: { outcome: "DUPLICATE_REFERENCE" },
      error: null,
    });
    const dupRes = await submitProofPost(
      new Request("http://localhost:3000/api/tickets/payment-proof", {
        method: "POST",
        body: buildProofForm({ statusToken: "valid-guest-status-token-123456" }),
      }),
    );
    expect(dupRes.status).toBe(409);
    expect(mockStorageRemove).toHaveBeenCalledWith([`${EVT_ID}/${TKT_ID}/orphan.webp`]);

    // Concurrent status transition (INVALID_STATUS) maps cleanly to 409 and deletes orphan
    mockUploadProof.mockResolvedValueOnce({ path: `${EVT_ID}/${TKT_ID}/race.webp` });
    mockAdminRpc.mockResolvedValueOnce({
      data: { outcome: "INVALID_STATUS" },
      error: null,
    });
    const raceRes = await submitProofPost(
      new Request("http://localhost:3000/api/tickets/payment-proof", {
        method: "POST",
        body: buildProofForm({ statusToken: "valid-guest-status-token-123456" }),
      }),
    );
    expect(raceRes.status).toBe(409);
    expect(mockStorageRemove).toHaveBeenCalledWith([`${EVT_ID}/${TKT_ID}/race.webp`]);

    // Successful submission returns 200 and keeps file
    mockUploadProof.mockResolvedValueOnce({ path: `${EVT_ID}/${TKT_ID}/ok.webp` });
    mockAdminRpc.mockResolvedValueOnce({
      data: { outcome: "SUBMITTED", payment_ref_normalized: "GC123456" },
      error: null,
    });
    const okRes = await submitProofPost(
      new Request("http://localhost:3000/api/tickets/payment-proof", {
        method: "POST",
        body: buildProofForm({ statusToken: "valid-guest-status-token-123456" }),
      }),
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.paymentRefNormalized).toBe("GC123456");
  });

  it("returns snapshotted expectedAmountCentavos and short-lived Signed URL on GET payment-proof-url", async () => {
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "tickets") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: TKT_ID,
                  expected_amount_centavos: 25000,
                  payout_channel_id: CHANNEL_ID,
                  payment_ref_normalized: "GC123456",
                  payment_proof_path: `${EVT_ID}/${TKT_ID}/ok.webp`,
                  payment_proof_uploaded_at: "2026-11-30T10:00:00Z",
                  payment_proof_purged_at: null,
                  status: "PENDING_VERIFICATION",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "payout_channels") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: CHANNEL_ID,
                  provider: "GCASH",
                  label: "Sample CS Council",
                  account_name: "Sample CS Council",
                  account_number: "0917 000 0000",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    mockStorageCreateSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example.local/signed-proof" },
      error: null,
    });

    const res = await proofSignedUrlGet(
      new Request(`http://localhost:3000/api/tickets/${TKT_ID}/payment-proof-url`),
      { params: Promise.resolve({ ticketId: TKT_ID }) },
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.expectedAmountCentavos).toBe(25000);
    expect(json.paymentRefNormalized).toBe("GC123456");
    expect(json.payoutChannel).toEqual({
      id: CHANNEL_ID,
      provider: "GCASH",
      label: "Sample CS Council",
      accountName: "Sample CS Council",
      accountNumber: "0917 000 0000",
    });
    expect(json.signedUrl).toBe("https://storage.example.local/signed-proof");
    expect(mockStorageCreateSignedUrl).toHaveBeenCalledWith(`${EVT_ID}/${TKT_ID}/ok.webp`, 300);
  });

  it("approves PENDING_VERIFICATION ticket to ISSUED and triggers QR email dispatch", async () => {
    const auditInsert = vi.fn().mockResolvedValue({ error: null });
    const statusInMock = vi.fn(() => ({
      select: () => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: { id: TKT_ID, status: "ISSUED", qr_version: 1 },
          error: null,
        }),
      }),
    }));

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "tickets") {
        return {
          update: () => ({
            eq: () => ({
              in: statusInMock,
            }),
          }),
        };
      }
      if (table === "ticket_audit_logs") {
        return { insert: auditInsert };
      }
      return {};
    });

    const res = await approvePost(
      new Request(`http://localhost:3000/api/tickets/${TKT_ID}/approve`, { method: "POST" }),
      { params: Promise.resolve({ ticketId: TKT_ID }) },
    );

    expect(res.status).toBe(200);
    expect(statusInMock).toHaveBeenCalledWith("status", ["PENDING_APPROVAL", "PENDING_VERIFICATION"]);
    expect(mockDispatchTicketIssuedEmail).toHaveBeenCalledWith(TKT_ID);
  });
});
