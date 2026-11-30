import "server-only";
import nodemailer from "nodemailer";
import { Resend } from "resend";
import { getServerEnv } from "@/lib/env.server";

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentId: string;
  contentType: string;
}

export interface OutgoingEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

export async function sendEmail(
  message: OutgoingEmailMessage,
): Promise<{ messageId: string }> {
  const env = getServerEnv();

  if (env.EMAIL_TRANSPORT === "smtp") {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: false,
    });

    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      attachments: message.attachments?.map((att) => ({
        filename: att.filename,
        content: att.content,
        cid: att.contentId,
        contentType: att.contentType,
        contentDisposition: "inline" as const,
      })),
    });

    return { messageId: info.messageId };
  }

  const resend = new Resend(env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    attachments: message.attachments?.map((att) => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType,
      inlineContentId: att.contentId,
    })),
  });

  if (error) {
    throw new Error(`Resend error: ${error.message}`);
  }

  return { messageId: data?.id ?? "resend-sent" };
}
