const TICKET_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function generateTicketCode(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    chars += TICKET_CODE_ALPHABET[bytes[i]! % TICKET_CODE_ALPHABET.length];
  }
  return `ENR-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function maskTicketCode(ticketCode: string): string {
  const parts = ticketCode.trim().toUpperCase().split("-");
  if (parts.length !== 3) {
    return "ENR-••••-••••";
  }
  return `${parts[0]}-••••-${parts[2]}`;
}

export function formatEventTimeRange(
  startsAt: string,
  endsAt: string,
  timezone = "Asia/Manila",
): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  const dateFmt = new Intl.DateTimeFormat("en-PH", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timeFmt = new Intl.DateTimeFormat("en-PH", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const startDate = dateFmt.format(start);
  const endDate = dateFmt.format(end);
  const startTime = timeFmt.format(start);
  const endTime = timeFmt.format(end);

  if (startDate === endDate) {
    return `${startDate} · ${startTime} – ${endTime} (${timezone})`;
  }
  return `${startDate} ${startTime} – ${endDate} ${endTime} (${timezone})`;
}

export function formatSingleTimestamp(iso: string, timezone = "Asia/Manila"): string {
  const dt = new Date(iso);
  const formatted = new Intl.DateTimeFormat("en-PH", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
  return `${formatted} (${timezone})`;
}

export function buildOsmMapUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

export function isTimestampInPast(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: string | null | undefined): string {
  const raw = value ?? "";
  const neutralized = FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export interface AttendeeExportRow {
  ticketCode: string;
  attendeeName: string;
  attendeeEmail: string;
  attendeeOrg: string;
  attendeePhone: string;
  tierName: string;
  status: string;
  checkedInAt: string | null;
  checkedInByLabel: string | null;
  createdAt: string;
}

export function formatAttendeesCsv(rows: AttendeeExportRow[]): string {
  const header = [
    "Ticket Code",
    "Attendee Name",
    "Email",
    "Organization",
    "Contact Number",
    "Tier",
    "Status",
    "Checked In At (Asia/Manila)",
    "Checked In By",
    "Registered At (Asia/Manila)",
  ]
    .map((h) => sanitizeCsvCell(h))
    .join(",");

  const body = rows.map((r) =>
    [
      r.ticketCode,
      r.attendeeName,
      r.attendeeEmail,
      r.attendeeOrg,
      r.attendeePhone,
      r.tierName,
      r.status,
      r.checkedInAt ? formatSingleTimestamp(r.checkedInAt) : "",
      r.checkedInByLabel ?? "",
      formatSingleTimestamp(r.createdAt),
    ]
      .map((cell) => sanitizeCsvCell(cell))
      .join(","),
  );

  return [header, ...body].join("\r\n");
}

export function formatPesoFromCentavos(centavos: number): string {
  const safe = Number.isFinite(centavos) ? Math.max(0, Math.round(centavos)) : 0;
  const pesos = safe / 100;
  const hasDecimals = safe % 100 !== 0;
  return `₱${pesos.toLocaleString("en-PH", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

export function normalizePaymentReference(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}
