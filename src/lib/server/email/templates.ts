import "server-only";
import {
  buildOsmMapUrl,
  formatEventTimeRange,
  formatPesoFromCentavos,
  formatSingleTimestamp,
} from "@/lib/domain/formatters";
import type { PublicPayoutChannelInfo } from "@/lib/server/payouts/channels";

export interface EmailEventInfo {
  title: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venueName: string;
  venueLat: number | null;
  venueLng: number | null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEventSummaryHtml(event: EmailEventInfo): string {
  const schedule = formatEventTimeRange(event.startsAt, event.endsAt, event.timezone);
  const mapUrl =
    event.venueLat !== null && event.venueLng !== null
      ? buildOsmMapUrl(event.venueLat, event.venueLng)
      : null;

  return `
    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:16px;margin:16px 0;">
      <p style="margin:0 0 6px;font-weight:700;color:#0F172A;">${escapeHtml(event.title)}</p>
      <p style="margin:0 0 6px;color:#334155;font-size:14px;"><strong>When:</strong> ${escapeHtml(schedule)}</p>
      <p style="margin:0;color:#334155;font-size:14px;"><strong>Venue:</strong> ${escapeHtml(event.venueName)}${
        mapUrl
          ? ` — <a href="${escapeHtml(mapUrl)}" style="color:#1D4ED8;">View on OpenStreetMap</a>`
          : ""
      }</p>
    </div>
  `;
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:28px;">
    <p style="margin:0 0 16px;font-size:13px;font-weight:700;color:#1D4ED8;letter-spacing:0.02em;">EnRow — Verified Event Ticketing &amp; Fast Check-In</p>
    ${bodyHtml}
    <hr style="border:none;border-top:1px solid #E2E8F0;margin:24px 0 16px;" />
    <p style="margin:0;font-size:12px;color:#64748B;">Sent by EnRow. Please do not share your personal ticket QR code publicly.</p>
  </div>
</body>
</html>`;
}

export function renderTicketIssuedEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  tierName: string;
  ticketCode: string;
  statusUrl: string;
}): { subject: string; html: string; text: string } {
  const schedule = formatEventTimeRange(
    params.event.startsAt,
    params.event.endsAt,
    params.event.timezone,
  );
  const subject = `Your EnRow Ticket: ${params.event.title} (${params.ticketCode})`;
  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">You're checked for entry, ${escapeHtml(params.attendeeName)}</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">Present this QR code at the venue gate. Tier: <strong>${escapeHtml(params.tierName)}</strong>.</p>
    <div style="text-align:center;margin:20px 0;padding:20px;border:1px dashed #CBD5E1;border-radius:10px;background:#FFFFFF;">
      <img src="cid:ticket-qr" alt="EnRow Ticket QR Code" width="220" height="220" style="display:block;margin:0 auto 12px;" />
      <p style="margin:0;font-family:monospace;font-size:16px;font-weight:700;color:#0F172A;">${escapeHtml(params.ticketCode)}</p>
    </div>
    ${renderEventSummaryHtml(params.event)}
    <p style="margin:16px 0 0;font-size:14px;color:#334155;">
      Need a backup screen view? <a href="${escapeHtml(params.statusUrl)}" style="color:#1D4ED8;font-weight:600;">Open your ticket status page</a>.
    </p>
  `,
  );
  const text = `Your EnRow Ticket for ${params.event.title}\nAttendee: ${params.attendeeName}\nTier: ${params.tierName}\nTicket Code: ${params.ticketCode}\nWhen: ${schedule}\nVenue: ${params.event.venueName}\nBackup ticket page: ${params.statusUrl}`;

  return { subject, html, text };
}

export function renderPendingApprovalEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  tierName: string;
  statusUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `Registration Received (Seat Reserved): ${params.event.title}`;
  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">Registration received, ${escapeHtml(params.attendeeName)}</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">Your seat for <strong>${escapeHtml(params.tierName)}</strong> is reserved while the organizer reviews your registration. Once approved, we'll email your scannable QR ticket.</p>
    ${renderEventSummaryHtml(params.event)}
    <p style="margin:16px 0 0;font-size:14px;color:#334155;">
      <a href="${escapeHtml(params.statusUrl)}" style="color:#1D4ED8;font-weight:600;">Check registration status</a>
    </p>
  `,
  );
  const text = `Registration received for ${params.event.title}. Your seat is reserved pending organizer approval. Check status: ${params.statusUrl}`;
  return { subject, html, text };
}

export function renderRejectedEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  reason?: string | null;
}): { subject: string; html: string; text: string } {
  const subject = `Registration Update: ${params.event.title}`;
  const reasonBlock = params.reason
    ? `<p style="margin:12px 0;padding:12px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#991B1B;font-size:14px;"><strong>Organizer note:</strong> ${escapeHtml(params.reason)}</p>`
    : "";
  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">Registration not approved</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">Hi ${escapeHtml(params.attendeeName)}, your registration for <strong>${escapeHtml(params.event.title)}</strong> was not approved and your seat reservation has been released.</p>
    ${reasonBlock}
    ${renderEventSummaryHtml(params.event)}
  `,
  );
  const text = `Hi ${params.attendeeName}, your registration for ${params.event.title} was not approved.${params.reason ? ` Note: ${params.reason}` : ""}`;
  return { subject, html, text };
}

export function renderRecoveryLinkEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  recoveryUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `Your EnRow Ticket Recovery Link: ${params.event.title}`;
  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">Access your ticket</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">Hi ${escapeHtml(params.attendeeName)}, use the link below (valid for 30 minutes) to view your current registration status and QR ticket if issued.</p>
    <p style="margin:20px 0;">
      <a href="${escapeHtml(params.recoveryUrl)}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Open Ticket Status</a>
    </p>
    ${renderEventSummaryHtml(params.event)}
  `,
  );
  const text = `Hi ${params.attendeeName}, open your EnRow ticket status (valid 30 minutes): ${params.recoveryUrl}`;
  return { subject, html, text };
}

export function renderEventNoticeEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  kind: "RESCHEDULED" | "CANCELLED";
}): { subject: string; html: string; text: string } {
  const isCancelled = params.kind === "CANCELLED";
  const subject = isCancelled
    ? `Event Cancelled: ${params.event.title}`
    : `Event Updated / Rescheduled: ${params.event.title}`;
  const headline = isCancelled ? "This event has been cancelled" : "Event details updated";
  const message = isCancelled
    ? `Hi ${escapeHtml(params.attendeeName)}, the organizer has cancelled <strong>${escapeHtml(params.event.title)}</strong>. Existing tickets are no longer valid for check-in.`
    : `Hi ${escapeHtml(params.attendeeName)}, the organizer updated the schedule or venue for <strong>${escapeHtml(params.event.title)}</strong>. Please review the updated details below.`;

  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">${headline}</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">${message}</p>
    ${renderEventSummaryHtml(params.event)}
  `,
  );
  const text = `${headline}: ${params.event.title}.`;
  return { subject, html, text };
}

export function renderGroupInviteEmail(params: {
  groupName: string;
  invitedRole: string;
  joinUrl: string;
  signupUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `You're invited to join ${params.groupName} on EnRow`;
  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">Invitation to join ${escapeHtml(params.groupName)}</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">You have been invited as <strong>${escapeHtml(params.invitedRole)}</strong> to collaborate on EnRow.</p>
    <p style="margin:0 0 12px;color:#334155;font-size:14px;">Create an account with this email address or sign in to accept the invitation in your Groups workspace.</p>
    <p style="margin:20px 0;">
      <a href="${escapeHtml(params.signupUrl)}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Accept on EnRow</a>
    </p>
    <p style="margin:0;font-size:13px;color:#64748B;">Or open: <a href="${escapeHtml(params.joinUrl)}" style="color:#1D4ED8;">${escapeHtml(params.joinUrl)}</a></p>
  `,
  );
  const text = `You're invited to join ${params.groupName} as ${params.invitedRole} on EnRow.\nCreate an account or sign in with this email to accept: ${params.signupUrl}`;
  return { subject, html, text };
}

export function renderPaymentHoldEmail(params: {
  event: EmailEventInfo;
  attendeeName: string;
  tierName: string;
  expectedAmountCentavos: number;
  holdExpiresAt: string;
  statusUrl: string;
  payoutChannels: PublicPayoutChannelInfo[];
}): { subject: string; html: string; text: string } {
  const amountLabel = formatPesoFromCentavos(params.expectedAmountCentavos);
  const expiryLabel = formatSingleTimestamp(params.holdExpiresAt, params.event.timezone);
  const subject = `Complete Payment (${amountLabel}) for ${params.event.title}`;

  const channelsHtml =
    params.payoutChannels.length > 0
      ? params.payoutChannels
          .map(
            (ch) => `
          <div style="border:1px solid #CBD5E1;border-radius:8px;padding:12px;margin:8px 0;background:#F8FAFC;">
            <p style="margin:0 0 4px;font-weight:700;color:#0F172A;">${escapeHtml(ch.provider)} — ${escapeHtml(ch.label)}</p>
            <p style="margin:0 0 2px;font-size:14px;color:#334155;">Account Name: <strong>${escapeHtml(ch.accountName)}</strong></p>
            <p style="margin:0;font-size:14px;font-family:monospace;color:#0F172A;">Account Number: <strong>${escapeHtml(ch.accountNumber)}</strong></p>
          </div>
        `,
          )
          .join("")
      : `<p style="margin:8px 0;font-size:14px;color:#475569;">Open your payment link below to view active organizer e-wallet accounts.</p>`;

  const channelsText = params.payoutChannels
    .map((ch) => `- ${ch.provider} (${ch.label}): ${ch.accountName} / ${ch.accountNumber}`)
    .join("\n");

  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0F172A;">Seat hold reserved — payment required, ${escapeHtml(params.attendeeName)}</h1>
    <p style="margin:0 0 12px;color:#334155;font-size:15px;">Your seat for <strong>${escapeHtml(params.tierName)}</strong> is temporarily reserved. Send <strong>${escapeHtml(amountLabel)}</strong> via PH e-wallet and upload your receipt before <strong>${escapeHtml(expiryLabel)}</strong>.</p>
    ${channelsHtml}
    ${renderEventSummaryHtml(params.event)}
    <p style="margin:20px 0;">
      <a href="${escapeHtml(params.statusUrl)}" style="display:inline-block;background:#1D4ED8;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Upload Payment Proof</a>
    </p>
    <p style="margin:0;font-size:13px;color:#64748B;">Your ticket QR code will be issued only after the organizer verifies your payment receipt.</p>
  `,
  );

  const text = [
    `Seat hold reserved for ${params.event.title} (${params.tierName}).`,
    `Amount Due: ${amountLabel}`,
    `Hold Expires: ${expiryLabel}`,
    channelsText,
    `Upload payment proof here: ${params.statusUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { subject, html, text };
}
