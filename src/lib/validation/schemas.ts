import { z } from "zod";

export const ticketTierInputSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Tier name is required").max(80),
  description: z.string().trim().max(280).default(""),
  maxCapacity: z.number().int().positive().nullable().default(null),
  priceCentavos: z.number().int().min(0).max(100_000_000).default(0),
});

const baseEventFields = {
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(140),
  slug: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers, and hyphens"),
  description: z.string().trim().max(4000).default(""),
  visibility: z.enum(["PUBLIC", "UNLISTED", "GROUP_ONLY"]).default("PUBLIC"),
  groupId: z.string().uuid().nullable().optional(),
  bannerUrl: z
    .union([z.string().trim().url().max(500), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" ? null : v)),
  requiresApproval: z.boolean().default(false),
  maxCapacity: z.number().int().positive().nullable().default(null),
  seatHoldMinutes: z.number().int().min(15).max(30).default(20),
  venueName: z.string().trim().min(2, "Venue name is required").max(160),
  venueAddress: z.string().trim().max(300).default(""),
  venueLat: z.number().min(-90).max(90).nullable().optional(),
  venueLng: z.number().min(-180).max(180).nullable().optional(),
  timezone: z.string().trim().min(2).max(64).default("Asia/Manila"),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  tiers: z.array(ticketTierInputSchema).min(1, "At least one ticket tier is required").max(10),
};

export const createEventSchema = z
  .object(baseEventFields)
  .superRefine((val, ctx) => {
    if (new Date(val.endsAt).getTime() <= new Date(val.startsAt).getTime()) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "Event end time must be after start time",
      });
    }
    const hasLat = val.venueLat !== undefined && val.venueLat !== null;
    const hasLng = val.venueLng !== undefined && val.venueLng !== null;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: "custom",
        path: ["venueLat"],
        message: "Both latitude and longitude are required when pinning a venue",
      });
    }
    if (val.visibility === "GROUP_ONLY" && !val.groupId) {
      ctx.addIssue({
        code: "custom",
        path: ["visibility"],
        message: "Group-only events must belong to a Group",
      });
    }
  });

export const updateEventSchema = z
  .object({
    title: baseEventFields.title.optional(),
    description: baseEventFields.description.optional(),
    visibility: baseEventFields.visibility.optional(),
    bannerUrl: baseEventFields.bannerUrl,
    requiresApproval: baseEventFields.requiresApproval.optional(),
    maxCapacity: baseEventFields.maxCapacity.optional(),
    seatHoldMinutes: baseEventFields.seatHoldMinutes.optional(),
    venueName: baseEventFields.venueName.optional(),
    venueAddress: baseEventFields.venueAddress.optional(),
    venueLat: baseEventFields.venueLat,
    venueLng: baseEventFields.venueLng,
    timezone: baseEventFields.timezone.optional(),
    startsAt: baseEventFields.startsAt.optional(),
    endsAt: baseEventFields.endsAt.optional(),
    tiers: baseEventFields.tiers.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.startsAt && val.endsAt) {
      if (new Date(val.endsAt).getTime() <= new Date(val.startsAt).getTime()) {
        ctx.addIssue({
          code: "custom",
          path: ["endsAt"],
          message: "Event end time must be after start time",
        });
      }
    }
    const hasLat = val.venueLat !== undefined && val.venueLat !== null;
    const hasLng = val.venueLng !== undefined && val.venueLng !== null;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: "custom",
        path: ["venueLat"],
        message: "Both latitude and longitude are required when pinning a venue",
      });
    }
  });

export const transitionEventSchema = z.object({
  toStatus: z.enum(["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "COMPLETED", "CANCELLED"]),
});

export const guestRegisterSchema = z.object({
  tierId: z.string().uuid(),
  attendeeName: z.string().trim().min(2, "Full name is required").max(120),
  attendeeEmail: z.string().trim().email("Valid email address is required").max(160),
  attendeeOrg: z.string().trim().max(120).default(""),
  attendeePhone: z.string().trim().min(7, "Contact number is required").max(30),
  ra10173Consent: z.literal(true, {
    error: "Philippine Data Privacy Act (RA 10173) consent is required",
  }),
  website: z.string().max(0).optional(), // Honeypot field
});

export const recoverTicketSchema = z.object({
  attendeeEmail: z.string().trim().email("Valid email address is required").max(160),
  website: z.string().max(0).optional(),
});

export const createGatePassSchema = z
  .object({
    label: z.string().trim().min(2, "Gate label is required").max(80),
    validFrom: z.string().datetime({ offset: true }),
    validUntil: z.string().datetime({ offset: true }),
  })
  .superRefine((val, ctx) => {
    if (new Date(val.validUntil).getTime() <= new Date(val.validFrom).getTime()) {
      ctx.addIssue({
        code: "custom",
        path: ["validUntil"],
        message: "Gate pass expiry must be after start time",
      });
    }
  });

export const unlockGatePassSchema = z.object({
  passToken: z.string().trim().min(16).max(128),
  volunteerLabel: z.string().trim().min(2, "Enter your name or gate station").max(80),
  pin: z.string().trim().regex(/^\d{6}$/, "PIN must be 6 digits"),
});

export const checkinRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("qr"),
    activeEventId: z.string().uuid(),
    qrPayload: z.string().trim().min(1).max(300),
  }),
  z.object({
    mode: z.literal("code"),
    activeEventId: z.string().uuid(),
    ticketCode: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => /^ENR-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(val), {
        message: "Ticket code must match ENR-XXXX-XXXX",
      }),
  }),
]);

export const adminTicketActionSchema = z.object({
  reason: z.string().trim().min(3, "Audit reason is required").max(300),
});

export const adminRejectSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9_]{3,30}$/,
    "Username must be 3 to 30 lowercase letters, numbers, or underscores",
  );

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  username: usernameSchema,
  email: z.string().trim().toLowerCase().email("Valid email address is required").max(255),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters")
    .max(128, "Password must be at most 128 characters"),
  inviteCode: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const groupSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Group slug must be at least 3 characters")
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers, and hyphens");

export const joinCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^GRP-[A-Z0-9]{4}-[A-Z0-9]{4}$/, "Join code must match GRP-XXXX-XXXX");

export const verifyOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email address is required").max(255),
  token: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Verification code must be 6 digits"),
  inviteCode: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(120).optional(),
  ),
});

export const resendOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email address is required").max(255),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  username: usernameSchema,
  avatarUrl: z
    .union([z.string().trim().url().max(500), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  showEventsAttended: z.boolean(),
  showGroupsJoined: z.boolean(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2, "Group name is required").max(120),
  slug: groupSlugSchema,
  description: z.string().trim().max(2000).default(""),
  avatarUrl: z
    .union([z.string().trim().url().max(500), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  maxMembers: z.number().int().positive().max(10000).nullable().default(null),
  joinMode: z.enum(["INSTANT", "APPROVAL_REQUIRED"]).default("APPROVAL_REQUIRED"),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2, "Group name is required").max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  avatarUrl: z
    .union([z.string().trim().url().max(500), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" ? null : v)),
  maxMembers: z.number().int().positive().max(10000).nullable().optional(),
  joinMode: z.enum(["INSTANT", "APPROVAL_REQUIRED"]).optional(),
  rotateJoinCode: z.boolean().optional(),
});

export const createGroupInviteSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("username"),
    username: z
      .string()
      .trim()
      .transform((v) => v.replace(/^@/, "").toLowerCase())
      .pipe(usernameSchema),
    invitedRole: z.enum(["ADMIN", "STAFF", "MEMBER"]).default("MEMBER"),
  }),
  z.object({
    mode: z.literal("email"),
    email: z.string().trim().toLowerCase().email("Valid email address is required").max(255),
    invitedRole: z.enum(["ADMIN", "STAFF", "MEMBER"]).default("MEMBER"),
  }),
]);

export const updateGroupMemberRoleSchema = z.object({
  role: z.enum(["ADMIN", "STAFF", "MEMBER"]),
});

export const transferOwnershipSchema = z.object({
  newOwnerId: z.string().uuid(),
});

export const joinByCodeSchema = z.object({
  joinCode: joinCodeSchema,
});

export const addEventScannerSchema = z.object({
  username: z
    .string()
    .trim()
    .transform((v) => v.replace(/^@/, "").toLowerCase())
    .pipe(usernameSchema),
});

export const payoutProviderSchema = z.enum([
  "GCASH",
  "MAYA",
  "MARIBANK",
  "GOTYME",
  "OTHER_EWALLET",
]);

export const createPayoutChannelSchema = z.object({
  groupId: z.string().uuid().nullable().optional().default(null),
  provider: payoutProviderSchema,
  label: z.string().trim().min(2, "Channel label is required").max(80),
  accountName: z.string().trim().min(2, "Account name is required").max(120),
  accountNumber: z.string().trim().min(4, "Account number is required").max(40),
  qrImageUrl: z.string().trim().min(1, "QR image is required").max(500),
});

export const updatePayoutChannelSchema = z.object({
  provider: payoutProviderSchema.optional(),
  label: z.string().trim().min(2, "Channel label is required").max(80).optional(),
  accountName: z.string().trim().min(2, "Account name is required").max(120).optional(),
  accountNumber: z.string().trim().min(4, "Account number is required").max(40).optional(),
  qrImageUrl: z.string().trim().min(1, "QR image is required").max(500).optional(),
  isActive: z.boolean().optional(),
});

export const submitPaymentProofSchema = z.object({
  ticketId: z.string().uuid(),
  payoutChannelId: z.string().uuid(),
  paymentReference: z
    .string()
    .trim()
    .min(4, "Payment reference must be at least 4 characters")
    .max(80)
    .refine(
      (val) => val.replace(/[^a-zA-Z0-9]/g, "").length >= 4,
      "Payment reference must contain at least 4 letters or digits",
    ),
  statusToken: z.string().trim().min(16).max(200).optional(),
});
