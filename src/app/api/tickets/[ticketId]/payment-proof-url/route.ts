import { NextResponse } from "next/server";
import { z } from "zod";
import { requireEventHostForTicket } from "@/lib/server/auth/host-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const ticketIdSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ ticketId: string }> },
) {
  const { ticketId: rawTicketId } = await context.params;
  const parsedId = ticketIdSchema.safeParse(rawTicketId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid ticket ID" }, { status: 400 });
  }
  const ticketId = parsedId.data;

  const auth = await requireEventHostForTicket(ticketId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminSupabaseClient();
  const { data: ticket, error } = await admin
    .from("tickets")
    .select(
      "id, status, expected_amount_centavos, payout_channel_id, payment_ref_normalized, payment_proof_path, payment_proof_uploaded_at, payment_proof_purged_at",
    )
    .eq("id", ticketId)
    .maybeSingle();

  if (error || !ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  let payoutChannel: {
    id: string;
    provider: string;
    label: string;
    accountName: string;
    accountNumber: string;
  } | null = null;

  if (ticket.payout_channel_id) {
    const { data: channelRow } = await admin
      .from("payout_channels")
      .select("id, provider, label, account_name, account_number")
      .eq("id", ticket.payout_channel_id)
      .maybeSingle();

    if (channelRow) {
      payoutChannel = {
        id: channelRow.id,
        provider: channelRow.provider,
        label: channelRow.label,
        accountName: channelRow.account_name,
        accountNumber: channelRow.account_number,
      };
    }
  }

  let signedUrl: string | null = null;
  if (ticket.payment_proof_path && !ticket.payment_proof_purged_at) {
    const { data: signedData, error: signErr } = await admin.storage
      .from("payment-proofs")
      .createSignedUrl(ticket.payment_proof_path, 300);

    if (!signErr && signedData?.signedUrl) {
      signedUrl = signedData.signedUrl;
    }
  }

  return NextResponse.json({
    ticketId: ticket.id,
    status: ticket.status,
    expectedAmountCentavos: ticket.expected_amount_centavos ?? 0,
    paymentRefNormalized: ticket.payment_ref_normalized ?? null,
    paymentProofUploadedAt: ticket.payment_proof_uploaded_at ?? null,
    paymentProofPurgedAt: ticket.payment_proof_purged_at ?? null,
    payoutChannel,
    signedUrl,
  });
}
