import "server-only";
import QRCode from "qrcode";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { mintSignedQrPayload } from "@/lib/server/crypto/ticket-qr";
import { sendEmail } from "@/lib/server/email/mailer";
import {
  renderEventNoticeEmail,
  renderGroupInviteEmail,
  renderPaymentHoldEmail,
  renderPendingApprovalEmail,
  renderRecoveryLinkEmail,
  renderRejectedEmail,
  renderTicketIssuedEmail,
} from "@/lib/server/email/templates";
import { listActiveEventPayoutChannels } from "@/lib/server/payouts/channels";
import { getPublicEnv } from "@/lib/env";
import {
  buildTicketStatusUrl,
  createTicketStatusToken,
} from "@/lib/server/tickets/status-token";

async function loadTicketForEmail(ticketId: string) {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("tickets")
    .select(
      `
      id,
      ticket_code,
      status,
      attendee_name,
      attendee_email,
      rejection_reason,
      hold_expires_at,
      expected_amount_centavos,
      events!inner (
        id,
        host_id,
        group_id,
        status,
        title,
        starts_at,
        ends_at,
        timezone,
        venue_name,
        venue_lat,
        venue_lng
      ),
      ticket_tiers!inner (
        name,
        price_centavos
      )
    `,
    )
    .eq("id", ticketId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const eventRow = Array.isArray(data.events) ? data.events[0] : data.events;
  const tierRow = Array.isArray(data.ticket_tiers)
    ? data.ticket_tiers[0]
    : data.ticket_tiers;

  if (!eventRow || !tierRow) {
    return null;
  }

  return {
    ticket: data,
    event: {
      id: eventRow.id,
      hostId: eventRow.host_id,
      groupId: eventRow.group_id ?? null,
      status: eventRow.status,
      title: eventRow.title,
      startsAt: eventRow.starts_at,
      endsAt: eventRow.ends_at,
      timezone: eventRow.timezone,
      venueName: eventRow.venue_name,
      venueLat: eventRow.venue_lat,
      venueLng: eventRow.venue_lng,
    },
    tierName: tierRow.name,
  };
}

async function markEmailResult(
  ticketId: string,
  status: "SENT" | "FAILED",
  errorMessage?: string,
) {
  const admin = createAdminSupabaseClient();
  await admin
    .from("tickets")
    .update({
      email_status: status,
      email_sent_at: status === "SENT" ? new Date().toISOString() : null,
      email_error: errorMessage ? errorMessage.slice(0, 500) : null,
    })
    .eq("id", ticketId);
}

export async function dispatchTicketIssuedEmail(ticketId: string): Promise<void> {
  try {
    const loaded = await loadTicketForEmail(ticketId);
    if (
      !loaded ||
      loaded.ticket.status !== "ISSUED" ||
      loaded.event.status === "CANCELLED" ||
      loaded.event.status === "COMPLETED"
    ) {
      return;
    }

    const signedPayload = mintSignedQrPayload({
      eventId: loaded.event.id,
      ticketId: loaded.ticket.id,
      status: loaded.ticket.status,
    });

    const qrPngBuffer = await QRCode.toBuffer(signedPayload, {
      type: "png",
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
    });

    const rawToken = await createTicketStatusToken(loaded.ticket.id, "CONFIRMATION");
    const statusUrl = buildTicketStatusUrl(rawToken);
    const rendered = renderTicketIssuedEmail({
      event: loaded.event,
      attendeeName: loaded.ticket.attendee_name,
      tierName: loaded.tierName,
      ticketCode: loaded.ticket.ticket_code,
      statusUrl,
    });

    await sendEmail({
      to: loaded.ticket.attendee_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: [
        {
          filename: "ticket-qr.png",
          content: qrPngBuffer,
          contentId: "ticket-qr",
          contentType: "image/png",
        },
      ],
    });

    await markEmailResult(loaded.ticket.id, "SENT");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Email dispatch failed";
    await markEmailResult(ticketId, "FAILED", message);
  }
}

export async function dispatchPendingApprovalEmail(ticketId: string): Promise<void> {
  try {
    const loaded = await loadTicketForEmail(ticketId);
    if (!loaded || loaded.ticket.status !== "PENDING_APPROVAL") {
      return;
    }

    const rawToken = await createTicketStatusToken(loaded.ticket.id, "CONFIRMATION");
    const statusUrl = buildTicketStatusUrl(rawToken);
    const rendered = renderPendingApprovalEmail({
      event: loaded.event,
      attendeeName: loaded.ticket.attendee_name,
      tierName: loaded.tierName,
      statusUrl,
    });

    await sendEmail({
      to: loaded.ticket.attendee_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    await markEmailResult(loaded.ticket.id, "SENT");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Email dispatch failed";
    await markEmailResult(ticketId, "FAILED", message);
  }
}

export async function dispatchPaymentHoldEmail(ticketId: string): Promise<void> {
  try {
    const loaded = await loadTicketForEmail(ticketId);
    if (!loaded || loaded.ticket.status !== "PENDING_PAYMENT") {
      return;
    }

    const payoutChannels = await listActiveEventPayoutChannels({
      hostId: loaded.event.hostId,
      groupId: loaded.event.groupId,
    });
    const rawToken = await createTicketStatusToken(loaded.ticket.id, "CONFIRMATION");
    const statusUrl = buildTicketStatusUrl(rawToken);
    const holdExpiresAt =
      loaded.ticket.hold_expires_at ?? new Date(Date.now() + 20 * 60 * 1000).toISOString();

    const rendered = renderPaymentHoldEmail({
      event: loaded.event,
      attendeeName: loaded.ticket.attendee_name,
      tierName: loaded.tierName,
      expectedAmountCentavos: loaded.ticket.expected_amount_centavos ?? 0,
      holdExpiresAt,
      statusUrl,
      payoutChannels,
    });

    await sendEmail({
      to: loaded.ticket.attendee_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    await markEmailResult(loaded.ticket.id, "SENT");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Email dispatch failed";
    await markEmailResult(ticketId, "FAILED", message);
  }
}

export async function dispatchRejectionEmail(ticketId: string): Promise<void> {
  try {
    const loaded = await loadTicketForEmail(ticketId);
    if (!loaded || loaded.ticket.status !== "REJECTED") {
      return;
    }

    const rendered = renderRejectedEmail({
      event: loaded.event,
      attendeeName: loaded.ticket.attendee_name,
      reason: loaded.ticket.rejection_reason,
    });

    await sendEmail({
      to: loaded.ticket.attendee_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch {
    // Non-fatal background notification
  }
}

export async function dispatchRecoveryEmail(
  ticketId: string,
  rawToken: string,
): Promise<void> {
  try {
    const loaded = await loadTicketForEmail(ticketId);
    if (!loaded) {
      return;
    }

    const recoveryUrl = buildTicketStatusUrl(rawToken);
    const rendered = renderRecoveryLinkEmail({
      event: loaded.event,
      attendeeName: loaded.ticket.attendee_name,
      recoveryUrl,
    });

    await sendEmail({
      to: loaded.ticket.attendee_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch {
    // Non-fatal background notification
  }
}

export async function dispatchBulkEventNotice(
  eventId: string,
  kind: "RESCHEDULED" | "CANCELLED",
): Promise<void> {
  const admin = createAdminSupabaseClient();
  const { data: eventRow } = await admin
    .from("events")
    .select("id, title, starts_at, ends_at, timezone, venue_name, venue_lat, venue_lng")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    return;
  }

  const { data: attendees } = await admin
    .from("tickets")
    .select("id, attendee_name, attendee_email")
    .eq("event_id", eventId)
    .in("status", ["ISSUED", "PENDING_APPROVAL", "PENDING_PAYMENT", "PENDING_VERIFICATION"]);

  if (!attendees || attendees.length === 0) {
    return;
  }

  const eventInfo = {
    title: eventRow.title,
    startsAt: eventRow.starts_at,
    endsAt: eventRow.ends_at,
    timezone: eventRow.timezone,
    venueName: eventRow.venue_name,
    venueLat: eventRow.venue_lat,
    venueLng: eventRow.venue_lng,
  };

  const BATCH_SIZE = 20;
  for (let i = 0; i < attendees.length; i += BATCH_SIZE) {
    const batch = attendees.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map((att) => {
        const rendered = renderEventNoticeEmail({
          event: eventInfo,
          attendeeName: att.attendee_name,
          kind,
        });
        return sendEmail({
          to: att.attendee_email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      }),
    );
  }
}

export async function dispatchGroupInviteEmail(params: {
  toEmail: string;
  groupName: string;
  invitedRole: string;
}): Promise<void> {
  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const signupUrl = `${appUrl}/signup?email=${encodeURIComponent(params.toEmail)}`;
  const joinUrl = `${appUrl}/dashboard/groups`;
  const rendered = renderGroupInviteEmail({
    groupName: params.groupName,
    invitedRole: params.invitedRole,
    joinUrl,
    signupUrl,
  });

  try {
    await sendEmail({
      to: params.toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (err) {
    console.error("Failed to dispatch group invite email:", err);
  }
}
