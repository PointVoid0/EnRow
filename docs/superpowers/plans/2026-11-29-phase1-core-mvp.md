# EnRow Phase 1 — Core Ticketing & Anti-Cloning MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify EnRow Phase 1 (Web-First MVP): minimal organizer auth, Event Lifecycle & Ticket Tiers with Leaflet/OSM venue pins, frictionless guest checkout with atomic seat capacity/TTL and strict anti-enumeration, versioned event-bound HMAC-SHA256 QR tickets, async inline-CID email delivery, role-protected `< 500 ms` mobile web check-in scanner with revocable Gate Passes, and admin gate-day recovery controls.

**Architecture:** Unified Next.js (App Router, strict TypeScript) full-stack application backed by Supabase (PostgreSQL, Auth, RLS, `pg_cron`). Concurrency-critical seat reservations and single-winner `ISSUED -> CHECKED_IN` transitions run inside atomic `SECURITY DEFINER` SQL RPCs (`FOR UPDATE` row locking + lazy/scheduled TTL expiry), while server-only Next.js modules handle HMAC-SHA256 QR signing (`crypto.timingSafeEqual`), `HttpOnly` Gate Pass cookies, and non-blocking `after()` email dispatch via Resend (with local Mailpit SMTP transport).

**Tech Stack:** Next.js (App Router, React 19, TypeScript strict), Tailwind CSS v4, Lucide React, Supabase (`@supabase/supabase-js`, `@supabase/ssr`, PostgreSQL, RLS, Auth, `pg_cron`), Resend + Nodemailer (local Mailpit) + `qrcode`, Zod, `html5-qrcode`, Leaflet + React-Leaflet + OpenStreetMap/Nominatim, Vitest + Testing Library

**Spec:** [2026-11-29-phase1-core-mvp-design.md](../specs/2026-11-29-phase1-core-mvp-design.md)

---

## Global Constraints

- **TypeScript & Validation:** `"strict": true`, zero unvalidated `any`; every external input, Route Handler payload, query param, and env variable is parsed with Zod.
- **Secret & Server Boundary:** `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_V1`, `TICKET_HMAC_SECRET_PREV`, `GATE_SESSION_SECRET`, and `RESEND_API_KEY` live strictly in `src/lib/server/` modules importing `'server-only'`. Only `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` reach the browser. Never commit `.env*` files.
- **Append-Only Migrations & Default-Deny RLS:** Never edit merged migrations in `supabase/migrations/`. Every `public` table enables RLS with explicit `TO authenticated` / `TO anon` policies using `(select auth.uid())`. Every `SECURITY DEFINER` RPC pins `SET search_path = public, pg_temp`.
- **Cryptographic Minting Gate:** `v1.<event_id>.<ticket_id>.<hmac_sig>` may NEVER be generated, returned, or emailed unless `ticket.status === 'ISSUED'` (or `'CHECKED_IN'` when re-rendering an already-issued ticket).
- **Email Format:** Embed QR images exclusively via inline CID attachment (`contentId: 'ticket-qr'`)—never `data:image/png;base64`. All dates store UTC (`timestamptz`) and display explicitly in event timezone (default `Asia/Manila`).
- **RA 10173 Privacy & Fictional Fixtures:** Never collect residential `Address`; require explicit RA 10173 consent on checkout; deny `event_scanners` direct `SELECT` RLS on `public.tickets`; use strictly fictional Philippine org names, `@example.com` emails, and synthetic phones in all seeds/tests.
- **Design & Motion (`frontend-design` + `emil-design-eng`):** Tailwind CSS v4 design tokens (`Plus Jakarta Sans` + `JetBrains Mono` with `tabular-nums`, cobalt `#1D4ED8`, crisp light surface `#F8FAFC`, dark gate surface `#090D16`), active-voice sentence-case microcopy, zero `transition: all`, zero `ease-in`, zero `scale(0)` entry, tactile `:active { transform: scale(0.97) }`, touch-gated hover (`@media (hover: hover) and (pointer: fine)`), `prefers-reduced-motion`, and instant `0ms` scanner result banners.

---

## Review Focus

1. **Email normalization & whitespace/case tricks on duplicate registration** (`"  Maria.Santos@Example.COM "` vs `"maria.santos@example.com"`) → must map to one active seat and return the exact same neutral HTTP 200 response without minting a second seat (*pinned in Task 2 DB tests & Task 6 Register route tests*).
2. **Instant revocation of an active Gate Pass cookie** → a volunteer tab holding a valid signed `enrow_gate_session` cookie must receive `403 Forbidden` on its very next check-in or lookup call immediately after the host revokes the pass (*pinned in Task 7 Scanner Auth & Check-In tests*).
3. **Malformed QR payloads & whitespace-padded fallback `ticket_code` inputs** (wrong buffer length sig, missing `v1.` prefix, swapped `event_id`, or `"  enr-8f3k-29qw  "`) → must never throw inside `crypto.timingSafeEqual` and must return deterministic `RED` or `GREEN` (*pinned in Task 3 Crypto tests & Task 7 Check-In tests*).
4. **CSV spreadsheet formula injection & RFC-4180 escaping** (attendee name/org starting with `=`, `+`, `-`, `@`, `\t`, `\r` or containing commas/quotes/newlines) → must be neutralized in `GET /api/events/[eventId]/export.csv` (*pinned in Task 3 Formatter tests & Task 8 Export tests*).
5. **Rapid double-tap / camera decode burst on check-in & registration** (same QR decoded multiple times within 1 second by `html5-qrcode`, or double-clicked registration) → client camera debounces identical payloads (~2.5s) while Postgres atomic RPCs guarantee at-most-one `GREEN` check-in and at-most-one active seat (*pinned in Task 2 Concurrency tests & Task 10 Scanner UI tests*).

---

## File Structure Map

- **Config & Tooling:** `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `.env.example`, `src/app/globals.css`, `src/app/layout.tsx`, `src/middleware.ts`
- **Database (`supabase/`):** `supabase/config.toml`, `supabase/migrations/20261129000001_phase1_core_schema.sql`, `supabase/seed.sql`, `src/types/database.ts`
- **Core Domain & Validation (`src/lib/`):**
  - `src/lib/env.ts` (public + server-only Zod env parsers)
  - `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts` (`'server-only'`)
  - `src/lib/domain/event-lifecycle.ts`, `src/lib/domain/formatters.ts`
  - `src/lib/validation/schemas.ts`
- **Server-Only Security, Auth & Email (`src/lib/server/`):**
  - `src/lib/server/crypto/ticket-qr.ts`, `src/lib/server/crypto/gate-pass.ts`
  - `src/lib/server/auth/scanner-auth.ts`, `src/lib/server/auth/rate-limit.ts`
  - `src/lib/server/email/mailer.ts`, `src/lib/server/email/templates.ts`, `src/lib/server/email/dispatch.ts`
- **API Routes (`src/app/api/`):**
  - `events/route.ts`, `events/[eventId]/route.ts`, `events/[eventId]/transition/route.ts`
  - `events/[eventId]/register/route.ts`, `events/[eventId]/recover/route.ts`
  - `events/[eventId]/gate-passes/route.ts`, `events/[eventId]/gate-passes/[passId]/route.ts`, `gate-passes/unlock/route.ts`
  - `tickets/checkin/route.ts`, `events/[eventId]/scanner-lookup/route.ts`
  - `tickets/[ticketId]/approve/route.ts`, `reject/route.ts`, `revoke/route.ts`, `resend/route.ts`, `manual-checkin/route.ts`, `undo-checkin/route.ts`
  - `events/[eventId]/export.csv/route.ts`
- **Pages & UI (`src/app/`, `src/components/`):**
  - Public: `page.tsx`, `e/[slug]/page.tsx`, `tickets/status/[token]/page.tsx`
  - Auth: `(auth)/login/page.tsx`, `(auth)/signup/page.tsx`, `auth/confirm/route.ts`, `(auth)/forgot-password/page.tsx`
  - Dashboard: `dashboard/page.tsx`, `dashboard/events/new/page.tsx`, `dashboard/events/[eventId]/page.tsx`, `dashboard/events/[eventId]/attendees/page.tsx`, `dashboard/events/[eventId]/gate-passes/page.tsx`
  - Scanner: `scan/[passToken]/page.tsx`, `scanner/[eventId]/page.tsx`
  - Reusable UI: `src/components/ui/*`, `src/components/maps/VenueMap.tsx` (dynamic client-only Leaflet), `src/components/scanner/GateScannerClient.tsx`, `src/components/scanner/AudioFeedback.ts`
- **Tests (`tests/`):** `tests/unit/*`, `tests/integration/*`

---

### Task 1: Project Scaffold, Tooling, Design Tokens & Environment Validation

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `.env.example`
- Create: `src/app/globals.css`, `src/app/layout.tsx`, `src/middleware.ts`
- Create: `src/lib/env.ts`, `src/lib/env.server.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`
- Test: `tests/unit/env.test.ts`

**Interfaces:**
- Consumes: none (foundation task)
- Produces:
  - `getPublicEnv(): { NEXT_PUBLIC_APP_NAME: string; NEXT_PUBLIC_APP_URL: string; NEXT_PUBLIC_SUPABASE_URL: string; NEXT_PUBLIC_SUPABASE_ANON_KEY: string }` (`src/lib/env.ts`)
  - `getServerEnv(): PublicEnv & { SUPABASE_SERVICE_ROLE_KEY: string; TICKET_HMAC_SECRET_V1: string; TICKET_HMAC_SECRET_PREV?: string; GATE_SESSION_SECRET: string; RESEND_API_KEY?: string; EMAIL_FROM: string; EMAIL_TRANSPORT: 'resend' | 'smtp'; SMTP_HOST: string; SMTP_PORT: number }` (`src/lib/env.server.ts`, `'server-only'`)
  - `createBrowserSupabaseClient()` (`src/lib/supabase/client.ts`)
  - `createServerSupabaseClient()` (`src/lib/supabase/server.ts`)
  - `createAdminSupabaseClient()` (`src/lib/supabase/admin.ts`, `'server-only'`)

- [ ] **Step 1: Initialize Next.js App Router TypeScript project & install locked Phase 1 dependencies**
  Create `package.json` with scripts (`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:watch`) and install exact locked dependencies: `next`, `react`, `react-dom`, `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `qrcode`, `html5-qrcode`, `leaflet`, `react-leaflet`, `resend`, `nodemailer`, `lucide-react`, `server-only`, plus dev deps `typescript`, `tailwindcss`, `@tailwindcss/postcss`, `vitest`, `@vitejs/plugin-react`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `eslint`, `eslint-config-next`, `supabase`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/qrcode`, `@types/leaflet`, `@types/nodemailer`.
  Create `tsconfig.json` (`"strict": true`, `@/*` path alias), `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, and `.env.example` (safe mock placeholders only).

- [ ] **Step 2: Write failing env validation test**
  In `tests/unit/env.test.ts`, assert `parsePublicEnv` rejects missing `NEXT_PUBLIC_SUPABASE_URL` or invalid URL, and `parseServerEnv` rejects `TICKET_HMAC_SECRET_V1` shorter than 32 chars and defaults `EMAIL_TRANSPORT` to `'resend'`.

- [ ] **Step 3: Run test to verify failure**
  Run: `npx vitest run tests/unit/env.test.ts`
  Expected: FAIL (`Cannot find module '@/lib/env'`)

- [ ] **Step 4: Implement env modules, Supabase clients, middleware, and Tailwind v4 design tokens**
  - Implement `src/lib/env.ts` and `src/lib/env.server.ts` (`import 'server-only'`).
  - Implement `src/lib/supabase/client.ts`, `server.ts`, and `admin.ts` (`import 'server-only'`, `persistSession: false`).
  - Implement `src/middleware.ts` to refresh Supabase SSR cookies cleanly without blocking public `/e/[slug]`, `/tickets/status/[token]`, or `/scan/[passToken]` routes.
  - Configure `src/app/layout.tsx` (`Plus Jakarta Sans` + `JetBrains Mono` via `next/font/google`) and `src/app/globals.css` with EnRow Tailwind v4 semantic tokens (`--bg-canvas: #F8FAFC`, `--accent-primary: #1D4ED8`, `--gate-bg: #090D16`, Green/Yellow/Red scanner tokens, `--ease-out`, `--ease-drawer`, tactile `:active` button scale, touch-safe hover, and `prefers-reduced-motion`).

- [ ] **Step 5: Verify scaffold quality gates**
  Run: `npm test && npm run typecheck && npm run lint && npm run build` (using PowerShell `;` separators on Windows)
  Expected: PASS with exit code 0 across all 4 gates.

- [ ] **Step 6: Commit**
  Commit with `chore(scaffold): initialize Next.js App Router, Tailwind v4 tokens, Supabase clients, and Vitest`.

---

### Task 2: Supabase Schema, Migrations, Indexes, RLS Policies, Atomic RPCs & `pg_cron`

**Files:**
- Create: `supabase/config.toml`
- Create: `supabase/migrations/20261129000001_phase1_core_schema.sql`
- Create: `supabase/seed.sql`
- Create: `src/types/database.ts` (generated via `npx supabase gen types typescript --local`)
- Test: `tests/integration/db-concurrency-rls.test.ts`

**Interfaces:**
- Consumes: `createAdminSupabaseClient()` from Task 1
- Produces:
  - Postgres tables: `profiles`, `events`, `ticket_tiers`, `tickets`, `gate_passes`, `event_scanners`, `ticket_audit_logs`, `ticket_recovery_tokens`
  - Postgres RPCs: `get_event_availability(p_event_id uuid)`, `expire_stale_ticket_holds(p_event_id uuid DEFAULT NULL)`, `reserve_ticket_seat(...)`, `checkin_ticket_atomic(p_event_id uuid, p_ticket_id uuid, p_actor_user_id uuid, p_actor_label text, p_method text DEFAULT 'qr_scan')`, `admin_manual_checkin(...)`, `admin_undo_checkin(...)`
  - Typed Supabase schema: `Database` (`src/types/database.ts`)

- [ ] **Step 1: Initialize Supabase config & write `20261129000001_phase1_core_schema.sql`**
  - Create `supabase/config.toml` (`npx supabase init` with Mailpit on `54324`/`54325` and `enable_confirmations = true`).
  - Write `supabase/migrations/20261129000001_phase1_core_schema.sql` implementing every enum, table, constraint, partial unique index (`uniq_tickets_active_email_per_event`, `uniq_tickets_payment_ref_per_event`, `idx_tickets_hold_expires`), `handle_new_user()` trigger, default-deny RLS policies (explicit `TO anon` / `TO authenticated`, `(select auth.uid())`, `'CANCELLED'` included in public `events` read, `event_scanners` **denied** direct `SELECT` on `tickets`), all 6 hardened `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`, deadlock-free `events -> ticket_tiers` `FOR UPDATE` order, `events.status IN ('PUBLISHED', 'REGISTRATION_CLOSED')` check-in guard, `events.status = 'PUBLISHED' AND now() < events.ends_at` signup guard), and conditional `pg_cron` 1-minute hold-expiry schedule.
  - Write `supabase/seed.sql` with strictly fictional Philippine orgs, `@example.com` emails, and synthetic coordinates/phones.

- [ ] **Step 2: Apply migration locally, lint schema, and generate TypeScript types**
  Run: `npx supabase start`, `npx supabase db reset`, `npx supabase db lint --schema public`, and `npx supabase gen types typescript --local > src/types/database.ts`
  Expected: Exit code 0 with zero lint errors.

- [ ] **Step 3: Write integration tests covering concurrency, TTL expiry, and RLS isolation**
  In `tests/integration/db-concurrency-rls.test.ts` (skips cleanly only if `RUN_DB_TESTS !== '1'`, runs against local Supabase when enabled):
  - **Last-seat race:** Fire 5 concurrent `reserve_ticket_seat` calls for an event with `max_capacity = 1` → assert exactly 1 returns `CREATED` and 4 return `SOLD_OUT`.
  - **Duplicate email normalization (Review Focus #1):** Submit `"  Maria.Santos@Example.COM "` then `"maria.santos@example.com"` → assert 2nd returns `DUPLICATE_EMAIL` referencing the 1st ticket and total active rows = 1.
  - **Cloned-QR double-scan race (Review Focus #5):** Fire 4 concurrent `checkin_ticket_atomic` calls for the same `ISSUED` ticket → assert exactly 1 returns `GREEN` and 3 return `YELLOW` with identical `checked_in_at`.
  - **Event status check-in guard:** Confirm `checkin_ticket_atomic` returns `RED` (`EVENT_NOT_OPEN_FOR_CHECKIN`) on `CANCELLED`, `COMPLETED`, and `DRAFT` events.
  - **Hold TTL expiration:** Insert a `PENDING_PAYMENT` ticket with `hold_expires_at = now() - interval '1 minute'`, call `expire_stale_ticket_holds` (and verify lazy expiry inside `reserve_ticket_seat`) → assert status flips to `EXPIRED` and seat becomes available.
  - **RLS isolation:** Verify `anon` gets 0 rows / error querying `tickets`, `gate_passes`, `ticket_audit_logs`; verify `event_scanners` user cannot directly `SELECT` from `tickets`; verify Host B cannot read Host A's `tickets` or `gate_passes`; verify `anon` CAN read a `PUBLIC` `CANCELLED` event row.

- [ ] **Step 4: Run integration tests against local Supabase**
  Run: local DB integration test suite (`RUN_DB_TESTS=1 npx vitest run tests/integration/db-concurrency-rls.test.ts`)
  Expected: All concurrency, TTL, and RLS assertions PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(db): add Phase 1 schema, RLS policies, atomic seat/check-in RPCs, and seed`.

---

### Task 3: Server-Only Cryptography, Gate Pass Auth, Lifecycle Rules, Formatters & Zod Schemas

**Files:**
- Create: `src/lib/server/crypto/ticket-qr.ts`
- Create: `src/lib/server/crypto/gate-pass.ts`
- Create: `src/lib/domain/event-lifecycle.ts`
- Create: `src/lib/domain/formatters.ts`
- Create: `src/lib/validation/schemas.ts`
- Test: `tests/unit/ticket-qr.test.ts`, `tests/unit/gate-pass.test.ts`, `tests/unit/domain-formatters.test.ts`

**Interfaces:**
- Consumes: `getServerEnv()` (Task 1), `Database` enums (Task 2)
- Produces:
  - `mintSignedQrPayload(params: { eventId: string; ticketId: string; status: TicketStatus }): string` (`v1.<eventId>.<ticketId>.<hmacSig>`)
  - `verifySignedQrPayload(params: { qrPayload: string; activeEventId: string }): { ok: true; eventId: string; ticketId: string; version: 'v1' } | { ok: false; reason: 'MALFORMED' | 'WRONG_EVENT' | 'INVALID_SIGNATURE' }`
  - `generateGatePassCredentials(): { passToken: string; passTokenHash: string; pin: string; pinHash: string }`
  - `hashOpaqueToken(rawToken: string): string`
  - `verifyGatePin(pin: string, storedHash: string): boolean`
  - `signGateSessionCookie(payload: GateSessionPayload): string` & `verifyGateSessionCookie(cookieValue: string): GateSessionPayload | null`
  - `generateTicketCode(): string` (`ENR-XXXX-XXXX`) & `maskTicketCode(code: string): string` (`ENR-••••-XXXX`)
  - `canTransitionEventStatus(from: EventStatus, to: EventStatus): boolean`
  - `formatEventTimeRange(startsAt: string, endsAt: string, timezone?: string): string`
  - `buildOsmMapUrl(lat: number, lng: number): string`
  - `sanitizeCsvCell(value: string | null | undefined): string` & `formatAttendeesCsv(rows: AttendeeExportRow[]): string`
  - Zod schemas: `createEventSchema`, `updateEventSchema`, `transitionEventSchema`, `guestRegisterSchema`, `recoverTicketSchema`, `createGatePassSchema`, `unlockGatePassSchema`, `checkinRequestSchema`, `adminTicketActionSchema`

- [ ] **Step 1: Write failing unit tests for QR crypto, Gate Pass crypto, lifecycle transitions, CSV sanitization & Zod**
  - `tests/unit/ticket-qr.test.ts`: asserts `mintSignedQrPayload` produces `v1.<uuid>.<uuid>.<43-char-base64url>` for `ISSUED`, **throws** for `PENDING_PAYMENT` / `PENDING_VERIFICATION` / `PENDING_APPROVAL` / `EXPIRED` / `REJECTED` / `REVOKED`; asserts `verifySignedQrPayload` passes valid tokens, rejects 1-char tampered sigs, rejects Event A's token against Event B (`WRONG_EVENT`), accepts tokens signed with `TICKET_HMAC_SECRET_PREV`, and safely returns `MALFORMED` without throwing on truncated/wrong-length/garbage inputs (Review Focus #3).
  - `tests/unit/gate-pass.test.ts`: asserts 6-digit PIN hashing/verification (`scrypt` + `timingSafeEqual`), `signGateSessionCookie`/`verifyGateSessionCookie` tampering & expiration rejection, and `maskTicketCode('ENR-8F3K-29QW') === 'ENR-••••-29QW'`.
  - `tests/unit/domain-formatters.test.ts`: asserts every allowed/disallowed event lifecycle jump (`DRAFT -> PUBLISHED | CANCELLED`, `REGISTRATION_CLOSED -> PUBLISHED`, rejects `CANCELLED -> PUBLISHED` and `COMPLETED -> PUBLISHED`); asserts `Asia/Manila` formatting; asserts `sanitizeCsvCell` neutralizes `=CMD()`, `+1+1`, `-2`, `@SUM`, embedded quotes/commas/newlines (Review Focus #4); asserts `guestRegisterSchema` rejects missing `ra10173Consent: true` and `createEventSchema` rejects `endsAt <= startsAt`.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/unit/ticket-qr.test.ts tests/unit/gate-pass.test.ts tests/unit/domain-formatters.test.ts`
  Expected: FAIL (`Cannot find module`)

- [ ] **Step 3: Implement crypto, domain, formatters, and Zod modules**
  Implement all 5 modules strictly following the interfaces above (`import 'server-only'` on both files in `src/lib/server/crypto/`).

- [ ] **Step 4: Run unit tests & typecheck**
  Run: `npm test` and `npm run typecheck`
  Expected: PASS with zero errors.

- [ ] **Step 5: Commit**
  Commit with `feat(crypto): add versioned HMAC QR signing, Gate Pass crypto, lifecycle rules, and Zod schemas`.

---

### Task 4: Decoupled Async Email Service (Inline CID QR, 5 Templates & Mailpit Transport)

**Files:**
- Create: `src/lib/server/email/mailer.ts`
- Create: `src/lib/server/email/templates.ts`
- Create: `src/lib/server/email/dispatch.ts`
- Test: `tests/unit/email-templates.test.ts`

**Interfaces:**
- Consumes: `getServerEnv()` (Task 1), `mintSignedQrPayload()` (Task 3), `formatEventTimeRange()`, `buildOsmMapUrl()` (Task 3), `createAdminSupabaseClient()` (Task 1)
- Produces:
  - `renderTicketIssuedEmail(data): { subject: string; html: string; text: string }` (uses `<img src="cid:ticket-qr" ... />`, zero `data:image/png;base64`)
  - `renderPendingApprovalEmail(data)`, `renderRejectedEmail(data)`, `renderRecoveryLinkEmail(data)`, `renderEventNoticeEmail(data)`
  - `sendEmail(message: OutgoingEmailMessage): Promise<{ messageId: string }>` (Resend SDK in `'resend'` mode; Nodemailer SMTP to Mailpit in `'smtp'` mode)
  - `dispatchTicketIssuedEmail(ticketId: string): Promise<void>` (mints QR only if `ISSUED`, generates PNG buffer via `qrcode.toBuffer`, sends with inline `contentId: 'ticket-qr'`, updates `tickets.email_status` to `'SENT'` or `'FAILED'`)
  - `dispatchPendingApprovalEmail(ticketId: string)`, `dispatchRejectionEmail(ticketId: string)`, `dispatchRecoveryEmail(ticketId: string, rawToken: string)`, `dispatchBulkEventNotice(eventId: string, kind: 'RESCHEDULED' | 'CANCELLED')` (batches of 20)

- [ ] **Step 1: Write failing unit tests for all 5 email templates & CID QR enforcement**
  In `tests/unit/email-templates.test.ts`, assert:
  - `renderTicketIssuedEmail` includes `cid:ticket-qr`, `Asia/Manila`, fallback `ticket_code`, OSM map URL, and **does NOT contain** `data:image/png;base64`.
  - `renderPendingApprovalEmail`, `renderRejectedEmail`, `renderRecoveryLinkEmail`, and `renderEventNoticeEmail` include required metadata and never embed QR markup.
  - `dispatchTicketIssuedEmail` refuses to send and never calls `mintSignedQrPayload` if ticket status is not `'ISSUED'`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/email-templates.test.ts`
  Expected: FAIL (`Cannot find module`)

- [ ] **Step 3: Implement `mailer.ts`, `templates.ts`, and `dispatch.ts`**
  Guard all 3 files with `import 'server-only'`. Ensure `dispatch.ts` catches transport errors, records `email_status = 'FAILED'` + sanitized `email_error` on `tickets`, and never throws unhandled rejections inside `after()`.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test` and `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(email): add Resend/Mailpit mailer with inline CID QR and 5 notification templates`.

---

### Task 5: Organizer Auth Flows & Event Management APIs

**Files:**
- Create: `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/app/(auth)/forgot-password/page.tsx`, `src/app/auth/confirm/route.ts`, `src/app/auth/signout/route.ts`
- Create: `src/app/api/events/route.ts`, `src/app/api/events/[eventId]/route.ts`, `src/app/api/events/[eventId]/transition/route.ts`
- Test: `tests/unit/events-api.test.ts`

**Interfaces:**
- Consumes: `createServerSupabaseClient()` (Task 1), `createEventSchema`, `updateEventSchema`, `transitionEventSchema`, `canTransitionEventStatus()` (Task 3), `dispatchBulkEventNotice()` (Task 4)
- Produces:
  - `POST /api/events` → `201 { event, tiers }`
  - `PATCH /api/events/[eventId]` → `200 { event, tiers }` (schedules `dispatchBulkEventNotice(eventId, 'RESCHEDULED')` via `after()` when `status === 'PUBLISHED'` and `starts_at`/`ends_at`/`venue_name` changed)
  - `POST /api/events/[eventId]/transition` → `200 { event }` (validates transition matrix; schedules `dispatchBulkEventNotice(eventId, 'CANCELLED')` via `after()` when moving from `PUBLISHED` or `REGISTRATION_CLOSED` to `CANCELLED`)

- [ ] **Step 1: Write failing route tests for event creation, edits, and lifecycle transitions**
  In `tests/unit/events-api.test.ts`, mock Supabase server client & `after()` to assert: unauthenticated callers receive `401`; non-host receives `403`/`404`; `createEvent` enforces Phase 1 `price_centavos === 0`; invalid transition (`CANCELLED -> PUBLISHED`) returns `400`; `PUBLISHED -> CANCELLED` schedules bulk cancel notice while `DRAFT -> CANCELLED` does not.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/events-api.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement organizer auth pages/callbacks and Event API route handlers**
  Build `/login`, `/signup` (Full Name + Email + Password >= 12 chars), `/forgot-password`, `/auth/confirm` (`verifyOtp`), `/auth/signout`, and the 3 Event API route handlers.

- [ ] **Step 4: Run tests, typecheck & lint**
  Run: `npm test`, `npm run typecheck`, `npm run lint`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(events): add organizer Supabase auth flows and event lifecycle APIs`.

---

### Task 6: Guest Registration, Strict Anti-Enumeration Recovery & Ticket Status Endpoints

**Files:**
- Create: `src/lib/server/auth/rate-limit.ts`
- Create: `src/lib/server/tickets/status-token.ts`
- Create: `src/app/api/events/[eventId]/register/route.ts`
- Create: `src/app/api/events/[eventId]/recover/route.ts`
- Test: `tests/unit/register-recover-api.test.ts`

**Interfaces:**
- Consumes: `createAdminSupabaseClient()` (Task 1), `guestRegisterSchema`, `recoverTicketSchema`, `hashOpaqueToken()`, `mintSignedQrPayload()` (Task 3), `dispatchTicketIssuedEmail()`, `dispatchPendingApprovalEmail()`, `dispatchRecoveryEmail()` (Task 4)
- Produces:
  - `createTicketStatusToken(ticketId: string, purpose: 'CONFIRMATION' | 'RECOVERY'): Promise<string>` (`7 days` for `CONFIRMATION`, `30 mins` for `RECOVERY`)
  - `resolveTicketStatusToken(rawToken: string): Promise<ResolvedTicketStatus | null>` (computes signed QR **only** when `ticket.status === 'ISSUED'` and `event.status !== 'CANCELLED'`)
  - `POST /api/events/[eventId]/register` → `200 { ok: true, message: "Check your email — we've sent your registration confirmation or ticket recovery link." }` (identical shape for both `CREATED` and `DUPLICATE_EMAIL`; returns `409` only for `SOLD_OUT` / `REGISTRATION_CLOSED` and `429` on burst abuse)
  - `POST /api/events/[eventId]/recover` → `200 { ok: true, message: "If an active registration matches that email, a recovery link is on its way." }` (enforces 2-min per-ticket cooldown via `ticket_recovery_tokens`, works on `PUBLISHED` & `REGISTRATION_CLOSED` even when sold out)

- [ ] **Step 1: Write failing tests for strict anti-enumeration & recovery cooldown**
  In `tests/unit/register-recover-api.test.ts`, assert:
  - `CREATED` (`ISSUED`), `CREATED` (`PENDING_APPROVAL`), and `DUPLICATE_EMAIL` (including whitespace/case-variant email — Review Focus #1) all return **byte-identical HTTP 200 JSON** with zero `ticketId`, `token`, or `qrPayload` in the HTTP response body.
  - `DUPLICATE_EMAIL` and `POST /api/events/[eventId]/recover` suppress sending a second email if a `RECOVERY` token was issued within the last 2 minutes.
  - `resolveTicketStatusToken` returns `qrPayload: null` when `event.status === 'CANCELLED'` or `ticket.status !== 'ISSUED'`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/register-recover-api.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `rate-limit.ts`, `status-token.ts`, `/register`, and `/recover` routes**
  Include honeypot check + sliding-window IP rate limit on `/register` and `/recover`, and schedule all email dispatches inside Next.js `after()`.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test` and `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(tickets): add concurrency-safe guest registration and anti-enumeration recovery APIs`.

---

### Task 7: Gate Pass, Anti-BOLA Check-In (`< 500 ms`) & Volunteer Lookup APIs

**Files:**
- Create: `src/lib/server/auth/scanner-auth.ts`
- Create: `src/app/api/events/[eventId]/gate-passes/route.ts`
- Create: `src/app/api/events/[eventId]/gate-passes/[passId]/route.ts`
- Create: `src/app/api/gate-passes/unlock/route.ts`
- Create: `src/app/api/tickets/checkin/route.ts`
- Create: `src/app/api/events/[eventId]/scanner-lookup/route.ts`
- Test: `tests/unit/scanner-checkin-api.test.ts`

**Interfaces:**
- Consumes: `createServerSupabaseClient()`, `createAdminSupabaseClient()` (Task 1), `verifySignedQrPayload()`, `generateGatePassCredentials()`, `verifyGatePin()`, `signGateSessionCookie()`, `verifyGateSessionCookie()`, `maskTicketCode()`, `checkinRequestSchema` (Task 3)
- Produces:
  - `authorizeScannerForEvent(activeEventId: string): Promise<{ ok: true; actorUserId: string | null; actorLabel: string; role: 'HOST' | 'SCANNER' | 'GATE_PASS' } | { ok: false; status: 401 | 403; reason: string }>`
  - `POST /api/events/[eventId]/gate-passes` → `201 { id, label, scanUrl, pin, validFrom, validUntil }` (`pin` returned once)
  - `DELETE /api/events/[eventId]/gate-passes/[passId]` → `200 { revoked: true }`
  - `POST /api/gate-passes/unlock` → `200 { eventId, volunteerLabel }` + sets `HttpOnly` `enrow_gate_session` cookie (locks pass for 15 mins after 5 failed PIN attempts)
  - `POST /api/tickets/checkin` → `200 { state: 'GREEN' | 'YELLOW' | 'RED', code, attendee?, checkedInAt?, checkedInByLabel? }` (handles both `mode: 'qr'` and `mode: 'code'` trimmed/uppercased `ENR-XXXX-XXXX` fallback)
  - `GET /api/events/[eventId]/scanner-lookup?q=` → `200 { results: Array<{ id, maskedTicketCode, attendeeName, attendeeOrg, tierName, status, checkedInAt }> }`

- [ ] **Step 1: Write failing tests for Anti-BOLA, live Gate Pass revocation, PIN lockout, QR/code check-in & masked lookup**
  In `tests/unit/scanner-checkin-api.test.ts`, assert:
  - Scanner authorized for Event A calling `POST /api/tickets/checkin` with `activeEventId = Event B` gets `403`.
  - Valid signed `enrow_gate_session` cookie whose DB row has `revoked_at != null` immediately gets `403` (Review Focus #2).
  - 5 wrong PIN attempts on `/api/gate-passes/unlock` lock the pass (`429`) for 15 minutes.
  - `mode: 'qr'` with tampered signature or wrong-event QR returns `RED` without calling DB update; `mode: 'code'` with `"  enr-8f3k-29qw  "` trims/uppercases and calls `checkin_ticket_atomic` with `p_method = 'ticket_code_fallback'` (Review Focus #3).
  - `GET /api/events/[eventId]/scanner-lookup` never returns `attendee_email`, `attendee_phone`, or full unmasked `ticket_code`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/scanner-checkin-api.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `scanner-auth.ts` and all 5 scanner/gate-pass route handlers**
  Keep `POST /api/tickets/checkin` minimal (single auth check + constant-time HMAC + single RPC round-trip) to stay comfortably under `< 500 ms`.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test` and `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(scanner): add revocable Gate Pass auth, anti-BOLA check-in API, and masked lookup`.

---

### Task 8: Admin Gate-Day Recovery & CSV Attendance Export APIs

**Files:**
- Create: `src/lib/server/auth/host-auth.ts`
- Create: `src/app/api/tickets/[ticketId]/approve/route.ts`
- Create: `src/app/api/tickets/[ticketId]/reject/route.ts`
- Create: `src/app/api/tickets/[ticketId]/revoke/route.ts`
- Create: `src/app/api/tickets/[ticketId]/resend/route.ts`
- Create: `src/app/api/tickets/[ticketId]/manual-checkin/route.ts`
- Create: `src/app/api/tickets/[ticketId]/undo-checkin/route.ts`
- Create: `src/app/api/events/[eventId]/export.csv/route.ts`
- Test: `tests/unit/admin-recovery-api.test.ts`

**Interfaces:**
- Consumes: `createServerSupabaseClient()`, `createAdminSupabaseClient()` (Task 1), `adminTicketActionSchema`, `formatAttendeesCsv()` (Task 3), `dispatchTicketIssuedEmail()`, `dispatchRejectionEmail()` (Task 4)
- Produces:
  - `requireEventHostForTicket(ticketId: string)` & `requireEventHost(eventId: string)` (`src/lib/server/auth/host-auth.ts`)
  - Host-only audited mutation endpoints (`approve`, `reject`, `revoke`, `resend`, `manual-checkin`, `undo-checkin`) and `GET /api/events/[eventId]/export.csv` (`Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment`)

- [ ] **Step 1: Write failing tests for host-only authorization, audit logging, and CSV export escaping**
  In `tests/unit/admin-recovery-api.test.ts`, assert:
  - Non-host / Gate Pass cookie callers are rejected (`401`/`403`) on `manual-checkin`, `undo-checkin`, `approve`, `revoke`, and `export.csv`.
  - `approve` transitions `PENDING_APPROVAL -> ISSUED`, sets `qr_version = 1`, logs `APPROVED`, and queues `dispatchTicketIssuedEmail` via `after()`.
  - `undo-checkin` and `manual-checkin` reject empty `reason` (`400`) and invoke their respective SQL RPCs.
  - `export.csv` escapes formula-injection payloads (`=SUM(A1:A2)`) and sets download headers (Review Focus #4).

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/admin-recovery-api.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `host-auth.ts` and all 7 admin recovery/export route handlers**

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test` and `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(admin): add audited approval, resend, manual/undo check-in, revoke, and CSV export APIs`.

---

### Task 9: Public Event Page, Leaflet/OSM Map, Guest Checkout & Ticket Status UI

**Files:**
- Create: `src/components/ui/Button.tsx`, `src/components/ui/Badge.tsx`, `src/components/ui/Modal.tsx`, `src/components/ui/Toast.tsx`
- Create: `src/components/maps/VenueMap.tsx`, `src/components/maps/VenueMapInner.tsx` (dynamically imported `ssr: false` Leaflet + OpenStreetMap + optional draggable pin + debounced Nominatim geocoder)
- Create: `src/app/page.tsx` (EnRow landing page)
- Create: `src/app/e/[slug]/page.tsx`, `src/components/events/GuestCheckoutForm.tsx`, `src/components/events/TicketRecoveryModal.tsx`
- Create: `src/app/tickets/status/[token]/page.tsx`, `src/components/tickets/QrTicketCard.tsx`
- Test: `tests/unit/guest-checkout-ui.test.tsx`

**Interfaces:**
- Consumes: `get_event_availability` RPC (Task 2), `formatEventTimeRange()`, `buildOsmMapUrl()` (Task 3), `POST /api/events/[eventId]/register`, `POST /api/events/[eventId]/recover`, `resolveTicketStatusToken()` (Task 6)
- Produces:
  - Reusable UI primitives (`Button`, `Badge`, `Modal`, `Toast`) following `frontend-design` + `emil-design-eng` tokens
  - Reusable `VenueMap` (`readOnly` mode for `/e/[slug]`, interactive pin + debounced Nominatim search mode for Task 10 Event Editor)
  - Public `/`, `/e/[slug]`, and `/tickets/status/[token]` pages

- [ ] **Step 1: Write failing UI tests for Guest Checkout consent, neutral confirmation, and cancelled event banner**
  In `tests/unit/guest-checkout-ui.test.tsx`, assert:
  - Submit button stays disabled or shows inline error until the **RA 10173** consent checkbox is checked; form has **no** `Address` field.
  - Submitting valid guest data calls `POST /api/events/[eventId]/register` and transitions to the neutral *"Check your email"* confirmation panel.
  - `TicketRecoveryModal` remains accessible when the event is `REGISTRATION_CLOSED` or `SOLD_OUT`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/guest-checkout-ui.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Build UI primitives, Leaflet `VenueMap`, Landing page, `/e/[slug]`, and `/tickets/status/[token]`**
  Follow `frontend-design` (printed credential/ticket aesthetic, crisp `#F8FAFC` daylight canvas, cobalt `#1D4ED8`, `Plus Jakarta Sans` + `JetBrains Mono`, active-voice copy) and `emil-design-eng` (`:active scale(0.97)`, `scale(0.95)` modal entrance, touch-gated hover, `prefers-reduced-motion`). Render QR canvas/SVG on `/tickets/status/[token]` strictly when `status === 'ISSUED'` and event is not cancelled.

- [ ] **Step 4: Run tests, typecheck, lint & build**
  Run: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit with `feat(ui): build public event page, Leaflet venue map, guest checkout, and ticket status view`.

---

### Task 10: Organizer Dashboard, Attendee Command Center, Gate Passes & Mobile Web Scanner (`360px+`)

**Files:**
- Create: `src/app/dashboard/layout.tsx`, `src/app/dashboard/page.tsx`
- Create: `src/app/dashboard/events/new/page.tsx`, `src/app/dashboard/events/[eventId]/page.tsx`, `src/components/events/EventEditorForm.tsx`
- Create: `src/app/dashboard/events/[eventId]/attendees/page.tsx`, `src/components/attendees/AttendeeCommandCenter.tsx`
- Create: `src/app/dashboard/events/[eventId]/gate-passes/page.tsx`, `src/components/scanner/GatePassManager.tsx`
- Create: `src/app/scan/[passToken]/page.tsx`, `src/components/scanner/GatePinUnlockForm.tsx`
- Create: `src/app/scanner/[eventId]/page.tsx`, `src/components/scanner/GateScannerClient.tsx`, `src/components/scanner/AudioFeedback.ts`
- Test: `tests/unit/gate-scanner-ui.test.tsx`

**Interfaces:**
- Consumes: UI primitives & `VenueMap` (Task 9), Event APIs (Task 5), Gate Pass & Check-In APIs (Task 7), Admin Recovery & CSV Export APIs (Task 8)
- Produces: Complete end-to-end Phase 1 Organizer Dashboard & Mobile Gate Scanner UI

- [ ] **Step 1: Write failing UI tests for Mobile Gate Scanner 3-state feedback, debounce, and fallback code entry**
  In `tests/unit/gate-scanner-ui.test.tsx`, assert:
  - Scanner renders distinct icon + text label + color token for **Green** (Valid + Name/Org/Tier), **Yellow** (Duplicate + `checked_in_at`), and **Red** (Invalid/Wrong Event/Revoked).
  - Duplicate decoded QR string within 2.5 seconds is debounced client-side to 1 network request (Review Focus #5).
  - Submitting exact fallback code `ENR-8F3K-29QW` sends `{ mode: 'code', activeEventId, ticketCode: 'ENR-8F3K-29QW' }` to `POST /api/tickets/checkin`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/unit/gate-scanner-ui.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Build Organizer Dashboard, Event Editor (with interactive `VenueMap`), Attendee Command Center, Gate Pass Manager, PIN Unlock & Mobile Scanner**
  - Mobile Scanner (`/scanner/[eventId]`): dedicated dark gate surface (`#090D16`), sticky event header with live count, centered `html5-qrcode` camera reticle, instant `0ms` Green/Yellow/Red banner + Web Audio API 3-state chimes (`AudioFeedback.ts`), bottom thumb-zone **Enter Ticket Code** fallback input and read-only masked lookup drawer.
  - Attendee Command Center: live totals (`Issued`, `Checked In`, `Pending Approval`), instant search, Approve/Reject queue, `email_status` badges with one-click Resend, Manual Check-In / Undo Check-In / Revoke modals requiring an audit reason, and Export CSV link.

- [ ] **Step 4: Run full Phase 1 verification pipeline**
  Run:
  - `npm test`
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - `npx supabase db reset`
  - `npx supabase db lint --schema public`
  - `RUN_DB_TESTS=1 npx vitest run tests/integration/db-concurrency-rls.test.ts`
  Expected: All automated gates pass with **zero errors**.

- [ ] **Step 5: Commit**
  Commit with `feat(dashboard,scanner): complete Phase 1 organizer dashboard, attendee recovery, and mobile gate scanner`.
