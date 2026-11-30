import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetServerEnv, mockAdminFrom, mockStorageRemove } = vi.hoisted(() => ({
  mockGetServerEnv: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockStorageRemove: vi.fn(),
}));

vi.mock("@/lib/env.server", () => ({
  getServerEnv: mockGetServerEnv,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: mockAdminFrom,
    storage: {
      from: () => ({
        remove: mockStorageRemove,
      }),
    },
  }),
}));

import { POST as purgeCronPost } from "@/app/api/cron/purge-payment-proofs/route";

describe("Payment Proof Retention Purge Cron API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({
      CRON_SECRET: "super-secret-cron-token-1234567890",
      PAYMENT_PROOF_RETENTION_DAYS: 45,
    });
  });

  it("fails closed with 503 when CRON_SECRET is unset and 401 on wrong bearer token", async () => {
    mockGetServerEnv.mockReturnValueOnce({
      CRON_SECRET: undefined,
      PAYMENT_PROOF_RETENTION_DAYS: 45,
    });
    const unconfiguredRes = await purgeCronPost(
      new Request("http://localhost:3000/api/cron/purge-payment-proofs", {
        method: "POST",
        headers: { Authorization: "Bearer anything" },
      }),
    );
    expect(unconfiguredRes.status).toBe(503);

    const badAuthRes = await purgeCronPost(
      new Request("http://localhost:3000/api/cron/purge-payment-proofs", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-token" },
      }),
    );
    expect(badAuthRes.status).toBe(401);
  });

  it("purges expired Storage payment proofs and clears payment_proof_path with purged timestamp", async () => {
    const updateInMock = vi.fn().mockResolvedValue({ error: null });
    mockStorageRemove.mockResolvedValueOnce({ data: [], error: null });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "events") {
        return {
          select: () => ({
            neq: () => ({
              lt: vi.fn().mockResolvedValue({
                data: [{ id: "22222222-2222-4222-8222-222222222221" }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "tickets") {
        return {
          select: () => ({
            in: () => ({
              not: () => ({
                is: () => ({
                  limit: vi.fn().mockResolvedValue({
                    data: [
                      {
                        id: "44444444-4444-4444-8444-444444444441",
                        payment_proof_path: "evt/tkt/proof.webp",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          update: () => ({
            in: updateInMock,
          }),
        };
      }
      return {};
    });

    const res = await purgeCronPost(
      new Request("http://localhost:3000/api/cron/purge-payment-proofs", {
        method: "POST",
        headers: { Authorization: "Bearer super-secret-cron-token-1234567890" },
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.purgedCount).toBe(1);
    expect(json.checkedCount).toBe(1);
    expect(mockStorageRemove).toHaveBeenCalledWith(["evt/tkt/proof.webp"]);
    expect(updateInMock).toHaveBeenCalledWith("id", ["44444444-4444-4444-8444-444444444441"]);
  });
});
