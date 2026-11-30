import { describe, expect, it } from "vitest";
import { canTransitionEventStatus } from "@/lib/domain/event-lifecycle";
import {
  buildOsmMapUrl,
  formatAttendeesCsv,
  formatEventTimeRange,
  generateTicketCode,
  maskTicketCode,
  sanitizeCsvCell,
} from "@/lib/domain/formatters";
import { createEventSchema, guestRegisterSchema } from "@/lib/validation/schemas";

describe("Event Lifecycle, Formatters, CSV Sanitization & Zod Schemas", () => {
  it("enforces allowed and disallowed event lifecycle transitions", () => {
    expect(canTransitionEventStatus("DRAFT", "PUBLISHED")).toBe(true);
    expect(canTransitionEventStatus("DRAFT", "CANCELLED")).toBe(true);
    expect(canTransitionEventStatus("PUBLISHED", "REGISTRATION_CLOSED")).toBe(true);
    expect(canTransitionEventStatus("PUBLISHED", "COMPLETED")).toBe(true);
    expect(canTransitionEventStatus("PUBLISHED", "CANCELLED")).toBe(true);
    expect(canTransitionEventStatus("REGISTRATION_CLOSED", "PUBLISHED")).toBe(true);
    expect(canTransitionEventStatus("REGISTRATION_CLOSED", "COMPLETED")).toBe(true);
    expect(canTransitionEventStatus("REGISTRATION_CLOSED", "CANCELLED")).toBe(true);

    expect(canTransitionEventStatus("DRAFT", "COMPLETED")).toBe(false);
    expect(canTransitionEventStatus("CANCELLED", "PUBLISHED")).toBe(false);
    expect(canTransitionEventStatus("COMPLETED", "PUBLISHED")).toBe(false);
    expect(canTransitionEventStatus("COMPLETED", "CANCELLED")).toBe(false);
  });

  it("formats Asia/Manila event schedules, OSM links, and masks ticket codes", () => {
    const formatted = formatEventTimeRange(
      "2026-11-29T06:00:00Z",
      "2026-11-29T09:00:00Z",
      "Asia/Manila",
    );
    expect(formatted).toContain("Asia/Manila");
    expect(formatted).toContain("2:00");
    expect(formatted).toContain("5:00");

    expect(buildOsmMapUrl(14.6538, 121.0685)).toBe(
      "https://www.openstreetmap.org/?mlat=14.6538&mlon=121.0685#map=17/14.6538/121.0685",
    );
    expect(generateTicketCode()).toMatch(/^ENR-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect(maskTicketCode("ENR-8F3K-29QW")).toBe("ENR-••••-29QW");
  });

  it("neutralizes CSV formula injection and escapes RFC-4180 quotes/commas/newlines", () => {
    expect(sanitizeCsvCell("=CMD('calc')")).toBe(`"'=CMD('calc')"`);
    expect(sanitizeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell("-2+3")).toBe(`"'-2+3"`);
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(sanitizeCsvCell("\t=1+1")).toBe(`"'\t=1+1"`);
    expect(sanitizeCsvCell('Santos, "Maria"')).toBe(`"Santos, ""Maria"""`);

    const csv = formatAttendeesCsv([
      {
        ticketCode: "ENR-8F3K-29QW",
        attendeeName: "=HYPERLINK(\"http://bad.example\",\"Click\")",
        attendeeEmail: "maria@example.com",
        attendeeOrg: "Sample, Org",
        attendeePhone: "09171234567",
        tierName: "Student",
        status: "ISSUED",
        checkedInAt: null,
        checkedInByLabel: null,
        createdAt: "2026-11-29T06:00:00Z",
      },
    ]);
    expect(csv).toContain(`"'=HYPERLINK`);
    expect(csv).toContain(`"Sample, Org"`);
  });

  it("validates RA 10173 consent on guest registration and endsAt > startsAt on event creation", () => {
    const noConsent = guestRegisterSchema.safeParse({
      tierId: "33333333-3333-4333-8333-333333333331",
      attendeeName: "Maria Santos",
      attendeeEmail: "maria@example.com",
      attendeeOrg: "Sample Org",
      attendeePhone: "09171234567",
      ra10173Consent: false,
    });
    expect(noConsent.success).toBe(false);

    const badDates = createEventSchema.safeParse({
      title: "Sample Event",
      slug: "sample-event",
      description: "Test",
      visibility: "PUBLIC",
      requiresApproval: false,
      maxCapacity: 50,
      venueName: "Main Hall",
      venueAddress: "Quezon City",
      startsAt: "2026-12-01T10:00:00Z",
      endsAt: "2026-12-01T09:00:00Z",
      tiers: [{ name: "General", description: "", maxCapacity: 50 }],
    });
    expect(badDates.success).toBe(false);
  });
});
