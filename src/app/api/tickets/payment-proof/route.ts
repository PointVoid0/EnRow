import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyTicketStatusTokenForTicket } from "@/lib/server/tickets/status-token";
import {
  ImageUploadError,
  uploadPrivatePaymentProof,
} from "@/lib/server/uploads/image-upload";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { submitPaymentProofSchema } from "@/lib/validation/schemas";

interface SubmitProofRpcResult {
  outcome:
    | "SUBMITTED"
    | "NOT_FOUND"
    | "TICKET_NOT_FOUND"
    | "INVALID_STATE"
    | "INVALID_STATUS"
    | "EVENT_CLOSED"
    | "HOLD_EXPIRED"
    | "INVALID_PAYOUT_CHANNEL"
    | "INVALID_REFERENCE"
    | "DUPLICATE_REFERENCE";
  payment_ref_normalized?: string;
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const rawTicketId = formData.get("ticketId");
  const rawChannelId = formData.get("payoutChannelId");
  const rawReference = formData.get("paymentReference");
  const rawStatusToken = formData.get("statusToken");
  const fileEntry = formData.get("file");

  const parsed = submitPaymentProofSchema.safeParse({
    ticketId: typeof rawTicketId === "string" ? rawTicketId : "",
    payoutChannelId: typeof rawChannelId === "string" ? rawChannelId : "",
    paymentReference: typeof rawReference === "string" ? rawReference : "",
    statusToken:
      typeof rawStatusToken === "string" && rawStatusToken.trim().length > 0
        ? rawStatusToken
        : undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  if (
    !fileEntry ||
    typeof fileEntry === "string" ||
    typeof (fileEntry as { arrayBuffer?: unknown }).arrayBuffer !== "function"
  ) {
    return NextResponse.json(
      { error: "Payment receipt screenshot image is required" },
      { status: 400 },
    );
  }

  const rawBuffer = Buffer.from(
    await (fileEntry as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer(),
  );
  if (rawBuffer.length === 0) {
    return NextResponse.json(
      { error: "Payment receipt screenshot image is required" },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const admin = createAdminSupabaseClient();
  const { data: ticket, error: ticketErr } = await admin
    .from("tickets")
    .select("id, event_id, user_id, status")
    .eq("id", input.ticketId)
    .maybeSingle();

  if (ticketErr || !ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const ownsViaAccount = Boolean(user && ticket.user_id && ticket.user_id === user.id);
  const ownsViaToken = input.statusToken
    ? await verifyTicketStatusTokenForTicket(input.statusToken, ticket.id)
    : false;

  if (!ownsViaAccount && !ownsViaToken) {
    return NextResponse.json(
      {
        error: user
          ? "You do not have permission to upload proof for this ticket"
          : "Authentication or valid ticket status link required",
      },
      { status: user ? 403 : 401 },
    );
  }

  if (ticket.status !== "PENDING_PAYMENT") {
    return NextResponse.json(
      { error: "This ticket is no longer awaiting payment proof" },
      { status: 409 },
    );
  }

  let uploadedPath: string;
  try {
    const uploaded = await uploadPrivatePaymentProof({
      eventId: ticket.event_id,
      ticketId: ticket.id,
      rawBuffer,
    });
    uploadedPath = uploaded.path;
  } catch (err) {
    if (err instanceof ImageUploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to process payment receipt image" }, { status: 400 });
  }

  const { data: rpcRaw, error: rpcErr } = await admin.rpc("submit_payment_proof", {
    p_ticket_id: ticket.id,
    p_payout_channel_id: input.payoutChannelId,
    p_payment_ref_raw: input.paymentReference,
    p_proof_path: uploadedPath,
    p_actor_user_id: user?.id,
  });

  const result = rpcRaw as unknown as SubmitProofRpcResult | null;

  if (rpcErr || !result || result.outcome !== "SUBMITTED") {
    try {
      await admin.storage.from("payment-proofs").remove([uploadedPath]);
    } catch {
      // Best-effort cleanup of orphaned private proof
    }

    const outcome = result?.outcome;
    if (outcome === "DUPLICATE_REFERENCE") {
      return NextResponse.json(
        { error: "That e-wallet reference number has already been submitted for this event." },
        { status: 409 },
      );
    }
    if (outcome === "HOLD_EXPIRED") {
      return NextResponse.json(
        { error: "Your seat hold has expired. Please register again to reserve a seat." },
        { status: 409 },
      );
    }
    if (
      outcome === "INVALID_STATE" ||
      outcome === "INVALID_STATUS" ||
      outcome === "EVENT_CLOSED"
    ) {
      return NextResponse.json(
        { error: "This ticket can no longer accept payment proof submissions." },
        { status: 409 },
      );
    }
    if (outcome === "INVALID_PAYOUT_CHANNEL" || outcome === "INVALID_REFERENCE") {
      return NextResponse.json(
        {
          error:
            outcome === "INVALID_PAYOUT_CHANNEL"
              ? "Selected payout channel is inactive or unavailable for this event."
              : "Payment reference must contain at least 4 letters or digits.",
        },
        { status: 400 },
      );
    }
    if (outcome === "NOT_FOUND" || outcome === "TICKET_NOT_FOUND") {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }

    return NextResponse.json(
      { error: rpcErr?.message ?? "Failed to submit payment proof" },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      status: "PENDING_VERIFICATION",
      paymentRefNormalized: result.payment_ref_normalized ?? null,
    },
    { status: 200 },
  );
}
