import "server-only";
import { z } from "zod";
import { parsePublicEnv } from "./env";

const serverOnlySchema = z
  .object({
    SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1),
    TICKET_HMAC_SECRET_V1: z.string().min(32),
    TICKET_HMAC_SECRET_PREV: z
      .string()
      .optional()
      .transform((val) => (val && val.trim().length > 0 ? val : undefined))
      .refine((val) => val === undefined || val.length >= 32, {
        message: "TICKET_HMAC_SECRET_PREV must be at least 32 characters when set",
      }),
    GATE_SESSION_SECRET: z.string().min(32),
    EMAIL_TRANSPORT: z.enum(["resend", "smtp"]).default("resend"),
    SMTP_HOST: z.string().trim().min(1).default("127.0.0.1"),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(54325),
    RESEND_API_KEY: z
      .string()
      .optional()
      .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
    EMAIL_FROM: z.string().trim().min(3).default("EnRow <tickets@enrow.local>"),
    CRON_SECRET: z
      .string()
      .optional()
      .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
    PAYMENT_PROOF_RETENTION_DAYS: z.preprocess(
      (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
      z.coerce.number().int().min(30).max(60).default(45),
    ),
  })
  .superRefine((val, ctx) => {
    if (val.EMAIL_TRANSPORT === "resend" && !val.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "RESEND_API_KEY is required when EMAIL_TRANSPORT is resend",
      });
    }
  });

export type ServerEnv = ReturnType<typeof parsePublicEnv> & z.infer<typeof serverOnlySchema>;

export function parseServerEnv(input: Record<string, string | undefined>): ServerEnv {
  const pub = parsePublicEnv(input);
  const srv = serverOnlySchema.parse(input);
  return { ...pub, ...srv };
}

export function getServerEnv(): ServerEnv {
  return parseServerEnv(process.env as Record<string, string | undefined>);
}
