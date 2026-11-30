# EnRow Phase 2A — Accounts, 6-Digit Email OTP, Upload Hardening, Profiles, Home Wallet & Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver PR 2A of Phase 2: `sharp`-hardened public/private image uploads, `@username` accounts with 6-digit Email OTP verification (10-min expiry) and retroactive guest-ticket linking, privacy-first `/u/[username]` profiles, logged-in Home Ticket Wallet (`/wallet`), and focused public directory search (`/search`), complete with deterministic fictional demo seeds.

**Architecture:** Append-only Supabase migration (`20261130000001_phase2a_accounts_storage_wallet.sql`) extends `public.profiles`, provisions `public-media` and private `payment-proofs` Storage buckets with zero direct client writes, and exposes hardened `SECURITY DEFINER` RPCs (`link_verified_guest_tickets`, `get_public_profile`, `search_public_directory`). Next.js server modules (`import 'server-only'`) enforce `sharp` magic-byte validation, EXIF stripping, SVG blocking, offline breached-password checks, OTP rate limiting, and `ISSUED`-only HMAC QR minting for the Ticket Wallet.

**Tech Stack:** Next.js (App Router, TypeScript), Supabase (PostgreSQL, RLS, Auth, Storage), `sharp`, Resend/Mailpit, Zod, Vitest + Testing Library

**Spec:** [2026-11-30-phase2-groups-ewallets-wallet-design.md](../specs/2026-11-30-phase2-groups-ewallets-wallet-design.md)

---

## Global Constraints

- Work strictly on a fresh feature branch cut off updated `origin/main` (e.g., `feat/phase2a-accounts-wallet`); never commit to `main` or rewrite shared history.
- Never edit merged Phase 1 migrations (`20261129000001`, `20261129000002`); all DB changes go into a new timestamped migration.
- Every `SECURITY DEFINER` function MUST declare `SET search_path = public, pg_temp` and explicitly validate `auth.uid()` where required.
- `public.profiles` RLS remains owner-only (`id = (select auth.uid())`); `profiles.email` MUST NEVER appear in `/u/[username]`, `/search`, or any `anon`-callable RPC.
- `sharp` upload validator MUST inspect magic bytes via `sharp(buffer).metadata()`, allow ONLY `jpeg`, `png`, `webp`, explicitly reject `svg`, enforce `2 MB` cap on avatars and `5 MB` cap on banners/payout QRs/payment proofs, and re-encode to strip all EXIF/GPS/IPTC metadata.
- Keep `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_*`, `GATE_SESSION_SECRET`, and `sharp` upload helpers behind `import "server-only"`.
- Maintain strict TypeScript (`"strict": true`, zero unvalidated `any`), Tailwind design tokens (WCAG AA, `360px+` mobile-first, `.enrow-pressable`), explicit `Asia/Manila` timestamps, and strictly fictional RA 10173 data in seeds and tests.
- Do NOT touch `QA-P1-001` (scanner Back button) or `QA-P1-002` (removing Upcoming Events from `/`) — both are intentionally excluded from Phase 2.
- Never run PowerShell commands referencing `$env:*`, `Env:\`, or environment dumps; never commit `.env*` files.

## Review Focus

1. **Disguised SVG & EXIF GPS leakage on image upload:** Uploading an `<svg onload=...>` file spoofed as `image/png`, or a real JPEG carrying EXIF GPS tags, must reject the SVG with HTTP `400` and produce an output buffer with zero EXIF metadata (`metadata.exif === undefined`) (pinned in Task 2).
2. **Unconfirmed account or cross-user guest-ticket linking:** Calling `link_verified_guest_tickets()` without a confirmed email or as a different user must fail / link `0` rows, and calling it repeatedly must never overwrite an existing non-null `tickets.user_id` (pinned in Task 1 & Task 3).
3. **Profile privacy & zero-email boundary:** `get_public_profile` and `search_public_directory` must never return `email`, must omit `attended_events` when `show_events_attended = false`, and must exclude group-hosted events (`group_id IS NOT NULL`) from personal `/u/[username]` hosted lists (pinned in Task 1 & Task 4).
4. **Wallet strict `ISSUED`-only QR minting gate:** `GET /api/wallet/tickets` and `GET /api/wallet/tickets/[ticketId]` must return `qrPayload: null` for `PENDING_PAYMENT`, `PENDING_VERIFICATION`, `PENDING_APPROVAL`, `REVOKED`, `REJECTED`, `EXPIRED`, `CANCELLED` events, and `COMPLETED` events—minting a `v1` HMAC QR strictly for `ISSUED` tickets on active (`PUBLISHED`/`REGISTRATION_CLOSED`) events (pinned in Task 5).
5. **OTP brute-force rate limit & case-insensitive `@username` uniqueness:** Repeated wrong 6-digit codes on `POST /api/auth/verify-otp` must return `429 Too Many Requests`, and `PATCH /api/profile` attempting to claim an existing username in different case (`Alex_Rivera` vs `alex_rivera`) must return `409 Conflict` rather than a `500` error (pinned in Task 3 & Task 4).

---

## File Structure

- **Database & Local Auth Config:**
  - Create: `supabase/migrations/20261130000001_phase2a_accounts_storage_wallet.sql`
  - Create: `supabase/templates/confirmation.html`
  - Modify: `supabase/config.toml` (`otp_expiry = 600`, `[auth.email.template.confirmation]`)
  - Modify: `supabase/seed.sql` (deterministic `@alex_rivera`, `@maria_santos` + upcoming/past tickets)
  - Regenerate: `src/types/database.ts`
- **Server-Only Upload, Auth, Profile & Wallet Services:**
  - Create: `src/lib/server/uploads/image-upload.ts`
  - Create: `src/lib/server/auth/password-policy.ts`
  - Create: `src/lib/server/tickets/wallet.ts`
  - Modify: `src/lib/validation/schemas.ts`
- **API Route Handlers:**
  - Create: `src/app/api/uploads/image/route.ts`
  - Create: `src/app/api/auth/signup/route.ts`
  - Create: `src/app/api/auth/verify-otp/route.ts`
  - Create: `src/app/api/auth/resend-otp/route.ts`
  - Create: `src/app/api/profile/route.ts`
  - Create: `src/app/api/profiles/[username]/route.ts`
  - Create: `src/app/api/search/route.ts`
  - Create: `src/app/api/wallet/tickets/route.ts`
  - Create: `src/app/api/wallet/tickets/[ticketId]/route.ts`
- **Pages & UI Components:**
  - Modify: `src/app/(auth)/signup/page.tsx`
  - Modify: `src/app/(auth)/login/page.tsx`
  - Create: `src/app/(auth)/verify-otp/page.tsx`
  - Create: `src/app/settings/profile/page.tsx` + `src/components/profile/ProfileSettingsForm.tsx`
  - Create: `src/app/u/[username]/page.tsx`
  - Create: `src/app/wallet/page.tsx` + `src/components/wallet/TicketWalletClient.tsx`
  - Create: `src/app/wallet/tickets/[ticketId]/page.tsx`
  - Create: `src/app/search/page.tsx` + `src/components/search/DirectorySearchClient.tsx`
  - Modify: `src/app/page.tsx` & `src/app/dashboard/layout.tsx` (add navigation links to `/wallet`, `/search`, `/settings/profile`)
- **Tests:**
  - Create: `tests/integration/phase2a-accounts-rls.test.ts`
  - Create: `tests/unit/image-upload.test.ts`
  - Create: `tests/unit/auth-otp-api.test.ts`
  - Create: `tests/unit/profile-search-api.test.ts`
  - Create: `tests/unit/wallet-api.test.ts`
  - Create: `tests/unit/auth-profile-ui.test.tsx`
  - Create: `tests/unit/wallet-search-ui.test.tsx`

---

### Task 1: Phase 2A Append-Only Migration, Storage Buckets, OTP Template & Demo Seed

**Files:**
- Create: `supabase/migrations/20261130000001_phase2a_accounts_storage_wallet.sql`
- Create: `supabase/templates/confirmation.html`
- Modify: `supabase/config.toml:232-255`
- Modify: `supabase/seed.sql`
- Regenerate: `src/types/database.ts`
- Test: `tests/integration/phase2a-accounts-rls.test.ts`

**Interfaces:**
- Consumes: Phase 1 `public.profiles`, `public.events`, `public.tickets`, `public.ticket_tiers`, `public.handle_new_user()`, `storage.buckets`, `storage.objects`.
- Produces:
  - Columns on `public.profiles`: `username text NULL`, `avatar_url text NULL`, `show_events_attended boolean NOT NULL DEFAULT false`, `show_groups_joined boolean NOT NULL DEFAULT false`, plus `uniq_profiles_username_lower`.
  - Storage buckets: `public-media` (`public = true`, 5 MB, JPEG/PNG/WEBP) and `payment-proofs` (`public = false`, 5 MB, JPEG/PNG/WEBP) with strict `storage.objects` RLS (public `SELECT` only on `public-media`; zero direct client writes).
  - RPCs (`SECURITY DEFINER`, `SET search_path = public, pg_temp`):
    - `public.link_verified_guest_tickets() RETURNS integer` (`GRANT EXECUTE ... TO authenticated`)
    - `public.get_public_profile(p_username text) RETURNS jsonb` (`GRANT EXECUTE ... TO anon, authenticated, service_role`)
    - `public.search_public_directory(p_query text, p_limit integer DEFAULT 10) RETURNS jsonb` (`GRANT EXECUTE ... TO anon, authenticated, service_role`)

- [ ] **Step 1: Create fresh Phase 2A branch off updated `origin/main`**

Run: `git fetch origin; git checkout -b feat/phase2a-accounts-wallet origin/main`
Expected: Switched to new branch `feat/phase2a-accounts-wallet` based on `origin/main` (`5103f68`).

- [ ] **Step 2: Write integration test `tests/integration/phase2a-accounts-rls.test.ts`**

Test assertions (with `beforeAll` `/auth/v1/health` warmup matching `tests/integration/db-concurrency-rls.test.ts`):
1. `link_verified_guest_tickets()` links prior unowned guest tickets matching the confirmed user's normalized email, skips already-owned tickets, and rejects unconfirmed users (`email_confirmed_at IS NULL`).
2. `get_public_profile(p_username)` omits `email`, excludes group-hosted events (`group_id IS NOT NULL`) from `hosted_events`, hides `attended_events` when `show_events_attended = false`, and returns `attended_events` when toggled `true`.
3. `search_public_directory(p_query)` returns matching `PUBLIC` events and public organizers without `email` and excludes `UNLISTED`/`DRAFT` events.
4. Storage RLS blocks `anon` and `authenticated` direct uploads to both `public-media` and `payment-proofs`, and blocks `anon`/`authenticated` `SELECT` on `payment-proofs`.
5. `uniq_profiles_username_lower` rejects case-insensitive duplicate usernames (`Alex_One` vs `alex_one`).

- [ ] **Step 3: Run integration test to confirm RED**

Run: `npm run test:integration`
Expected: FAIL on `phase2a-accounts-rls.test.ts` because new columns/RPCs/buckets do not exist yet.

- [ ] **Step 4: Write `supabase/migrations/20261130000001_phase2a_accounts_storage_wallet.sql`**

Include:
1. `ALTER TABLE public.profiles` adding `username` (`CHECK (username IS NULL OR username ~ '^[a-z0-9_]{3,30}$')`), `avatar_url`, `show_events_attended boolean NOT NULL DEFAULT false`, `show_groups_joined boolean NOT NULL DEFAULT false`, and `CREATE UNIQUE INDEX uniq_profiles_username_lower ON public.profiles (lower(username)) WHERE username IS NOT NULL;`.
2. Updated `public.handle_new_user()` trigger preserving `full_name` and saving lowercased valid `raw_user_meta_data ->> 'username'` if supplied and unused.
3. Idempotent Storage bucket inserts (`public-media`, `payment-proofs`) + `storage.objects` policy `public_media_public_read` (`FOR SELECT TO anon, authenticated USING (bucket_id = 'public-media')`), with zero client `INSERT`/`UPDATE`/`DELETE` policies.
4. `public.link_verified_guest_tickets()`, `public.get_public_profile(p_username text)`, and `public.search_public_directory(p_query text, p_limit integer DEFAULT 10)` with `SET search_path = public, pg_temp` and strict `REVOKE ALL ... FROM PUBLIC` / explicit `GRANT EXECUTE` statements.

- [ ] **Step 5: Configure 10-minute 6-digit Email OTP template & extend `supabase/seed.sql`**

- Create `supabase/templates/confirmation.html` displaying the 6-digit `{{ .Token }}` code prominently (plus confirmation link fallback) with EnRow branding.
- Update `supabase/config.toml`: set `otp_expiry = 600` under `[auth.email]` and uncomment/add:
  ```toml
  [auth.email.template.confirmation]
  subject = "Your EnRow 6-digit verification code"
  content_path = "./supabase/templates/confirmation.html"
  ```
- Extend `supabase/seed.sql` (strictly fictional RA 10173 data, idempotent `ON CONFLICT DO NOTHING`):
  - Update seeded organizer `organizer@example.com` (`11111111-...`) profile with `username = 'alex_rivera'`.
  - Seed fictional attendee `attendee@example.com` / `EnRowLocalDevPass2026!` (`11111111-1111-4111-8111-111111111112`, `full_name = 'Maria Santos'`, `username = 'maria_santos'`).
  - Seed 1 upcoming `ISSUED` ticket on `campus-tech-summit-2026` for `@maria_santos` plus 1 completed past demo event (`campus-hackathon-2025`, `COMPLETED`) with 1 `CHECKED_IN` ticket so `/wallet` immediately shows both **Upcoming** and **Past Events** tabs.

- [ ] **Step 6: Reset local DB, regenerate `src/types/database.ts`, and verify GREEN**

Run:
1. `npx supabase db reset` (restart stack with `npx supabase stop; npx supabase start` if local port 54322 stalls on Windows Docker)
2. `npx supabase db lint --local --schema public` -> Expected: `No schema errors found`
3. Regenerate `src/types/database.ts` via Node `fs.writeFileSync(..., 'utf8')` from `npx supabase gen types typescript --local` (UTF-8 without BOM)
4. `npm run test:integration` -> Expected: All tests in `db-concurrency-rls.test.ts` AND `phase2a-accounts-rls.test.ts` PASS.
5. `npm run typecheck` -> Expected: `0` errors.

- [ ] **Step 7: Commit Task 1**

Run: `git add supabase/migrations/20261130000001_phase2a_accounts_storage_wallet.sql supabase/templates/confirmation.html supabase/config.toml supabase/seed.sql src/types/database.ts tests/integration/phase2a-accounts-rls.test.ts; git commit -m "feat(db): add Phase 2A profiles, Storage buckets, OTP template, and account RPCs"`

---

### Task 2: `sharp` Hardened Server-Only Image Upload Pipeline & API

**Files:**
- Modify: `package.json`, `package-lock.json` (install `sharp`)
- Create: `src/lib/server/uploads/image-upload.ts`
- Create: `src/app/api/uploads/image/route.ts`
- Test: `tests/unit/image-upload.test.ts`

**Interfaces:**
- Consumes: `createAdminSupabaseClient()` (`src/lib/supabase/admin.ts`), `createServerSupabaseClient()` (`src/lib/supabase/server.ts`).
- Produces:
  - `export type PublicImageKind = "avatar" | "group_avatar" | "event_banner" | "payout_qr";`
  - `export async function validateAndSanitizeImage(buffer: Buffer, options: { maxBytes: number; maxWidth: number; maxHeight: number; fit: "cover" | "inside" }): Promise<{ buffer: Buffer; mimeType: "image/jpeg" | "image/png" | "image/webp"; extension: "jpg" | "png" | "webp"; width: number; height: number }>`
  - `export async function uploadPublicMediaImage(params: { kind: PublicImageKind; ownerId: string; rawBuffer: Buffer }): Promise<{ path: string; publicUrl: string }>`
  - `export async function uploadPrivatePaymentProof(params: { eventId: string; ticketId: string; rawBuffer: Buffer }): Promise<{ path: string }>` *(reused in PR 2C)*
  - `POST /api/uploads/image` (multipart `file` + `kind` -> `200 { path, publicUrl }` or `400`/`401`/`413`).

- [ ] **Step 1: Install `sharp`**

Run: `npm install sharp`
Expected: `sharp` added to `package.json` dependencies cleanly.

- [ ] **Step 2: Write failing unit tests `tests/unit/image-upload.test.ts`**

Test assertions (using real `sharp` buffers generated in-test — no mocking `sharp`!):
1. Rejects raw `image/svg+xml` bytes AND an `<svg onload="alert(1)">` payload disguised with `image/png` filename/header.
2. Rejects buffers exceeding `maxBytes` (`2 MB` for `avatar`, `5 MB` for `event_banner`).
3. Accepts valid PNG, JPEG, and WEBP buffers and re-encodes them with `sharp(out.buffer).metadata()` confirming `exif === undefined` even when the input JPEG included EXIF metadata (Review Focus #1).
4. `POST /api/uploads/image` rejects unauthenticated callers with `401`, rejects invalid `kind` or SVG file with `400`, and returns `{ path, publicUrl }` for an authenticated valid PNG avatar.

- [ ] **Step 3: Run tests to verify RED**

Run: `npx vitest run tests/unit/image-upload.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 4: Implement `src/lib/server/uploads/image-upload.ts` and `src/app/api/uploads/image/route.ts`**

- Guard `image-upload.ts` with `import "server-only";`.
- Inspect magic bytes explicitly (check `<svg` / `<?xml` prefix rejection AND `sharp(buffer).metadata()` allowing ONLY `format === "jpeg" | "png" | "webp"`).
- Re-encode via `.rotate().resize(maxWidth, maxHeight, { fit, withoutEnlargement: true })` WITHOUT `.withMetadata()` so all EXIF/GPS/IPTC tags are stripped cleanly.
- Size caps: `avatar` = `2 * 1024 * 1024` (`512x512` cover), `group_avatar` = `2 * 1024 * 1024` (`512x512` cover), `event_banner` = `5 * 1024 * 1024` (`1600x900` inside), `payout_qr` = `5 * 1024 * 1024` (`1000x1000` inside), `payment_proof` = `5 * 1024 * 1024` (`1600x1600` inside).
- `POST /api/uploads/image`: verifies authenticated Supabase user, accepts `multipart/form-data` (`kind`, `file`), calls `uploadPublicMediaImage`, returns `{ path, publicUrl }`.

- [ ] **Step 5: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/image-upload.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 6: Commit Task 2**

Run: `git add package.json package-lock.json src/lib/server/uploads/image-upload.ts src/app/api/uploads/image/route.ts tests/unit/image-upload.test.ts; git commit -m "feat(uploads): add sharp magic-byte validation, EXIF stripping, and SVG blocking"`

---

### Task 3: Schemas, Breached-Password Check & 6-Digit Email OTP Auth APIs

**Files:**
- Modify: `src/lib/validation/schemas.ts`
- Create: `src/lib/server/auth/password-policy.ts`
- Create: `src/app/api/auth/signup/route.ts`
- Create: `src/app/api/auth/verify-otp/route.ts`
- Create: `src/app/api/auth/resend-otp/route.ts`
- Test: `tests/unit/auth-otp-api.test.ts`

**Interfaces:**
- Consumes: `createServerSupabaseClient()`, `createAdminSupabaseClient()`, `checkRateLimit()` (`src/lib/server/auth/rate-limit.ts`), `link_verified_guest_tickets()` RPC.
- Produces:
  - Zod schemas in `src/lib/validation/schemas.ts`:
    - `usernameSchema` (`^[a-z0-9_]{3,30}$`, trimmed & lowercased)
    - `signupSchema` (`fullName`, `username`, `email`, `password` min 12, optional `inviteCode`)
    - `verifyOtpSchema` (`email`, `token` exact 6 digits `^\d{6}$`)
    - `resendOtpSchema` (`email`)
    - `updateProfileSchema` (`fullName`, `username`, `avatarUrl` nullable URL, `showEventsAttended`, `showGroupsJoined`)
  - `validatePasswordStrength(password: string): { ok: true } | { ok: false; reason: string }` in `src/lib/server/auth/password-policy.ts` (enforces `>= 12` chars + blocks common breached passwords / repeated sequences).
  - `POST /api/auth/signup`, `POST /api/auth/verify-otp` (returns `{ ok: true, linkedTickets: number }`), `POST /api/auth/resend-otp`.

- [ ] **Step 1: Write failing unit tests `tests/unit/auth-otp-api.test.ts`**

Test assertions:
1. `validatePasswordStrength` rejects passwords `< 12` chars and known breached passwords (e.g., `"password123456"`, `"qwerty123456"`), and accepts strong passphrases.
2. `POST /api/auth/signup` rejects breached passwords (`400`), rejects case-insensitive taken usernames (`409`), and calls `supabase.auth.signUp` with normalized lowercase `username` in user metadata on valid input.
3. `POST /api/auth/verify-otp` verifies 6-digit OTP via `supabase.auth.verifyOtp({ email, token, type: "signup" })`, calls `supabase.rpc("link_verified_guest_tickets")`, and returns `{ ok: true, linkedTickets }`.
4. `POST /api/auth/verify-otp` rate-limits repeated failed attempts per `(ip + email)` to `5` per 10 minutes, returning `429 Too Many Requests` (Review Focus #5).

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/auth-otp-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Zod schemas, `password-policy.ts`, and OTP auth routes**

- Add the 5 schemas to `src/lib/validation/schemas.ts`.
- Create `src/lib/server/auth/password-policy.ts` (`import "server-only";`) checking length `>= 12`, rejecting top common breached passwords (normalized lowercase set) and single-character repeats.
- Create `POST /api/auth/signup`: IP rate-limit, Zod validate, check `validatePasswordStrength`, check case-insensitive `username` availability via admin client (`409` if taken), call `supabase.auth.signUp({ email, password, options: { data: { full_name, username } } })`, return neutral `200 { ok: true, requiresOtp: true }` (no account-existence leak if already registered!).
- Create `POST /api/auth/verify-otp`: strict rate limit (`5` attempts / 10 min per IP + normalized email -> `429`), call `supabase.auth.verifyOtp({ email, token, type: "signup" })`, on success call `supabase.rpc("link_verified_guest_tickets")`, return `200 { ok: true, linkedTickets }`.
- Create `POST /api/auth/resend-otp`: rate limit (`3` / 10 min -> `429`), call `supabase.auth.resend({ type: "signup", email })`, always return neutral `200 { ok: true }`.

- [ ] **Step 4: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/auth-otp-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 3**

Run: `git add src/lib/validation/schemas.ts src/lib/server/auth/password-policy.ts src/app/api/auth/ tests/unit/auth-otp-api.test.ts; git commit -m "feat(auth): add 6-digit Email OTP verification, password policy, and retroactive ticket linking"`

---

### Task 4: Profile Management & Privacy-First Public Directory APIs

**Files:**
- Create: `src/app/api/profile/route.ts`
- Create: `src/app/api/profiles/[username]/route.ts`
- Create: `src/app/api/search/route.ts`
- Test: `tests/unit/profile-search-api.test.ts`

**Interfaces:**
- Consumes: `updateProfileSchema`, `usernameSchema` (`src/lib/validation/schemas.ts`), `get_public_profile`, `search_public_directory` RPCs.
- Produces:
  - `GET /api/profile` -> authenticated owner's full profile `{ id, fullName, email, username, avatarUrl, showEventsAttended, showGroupsJoined }`.
  - `PATCH /api/profile` -> updates owner's profile; returns `409` on case-insensitive username collision (`23505`).
  - `GET /api/profiles/[username]` -> calls `get_public_profile(username)` -> `200` email-free profile payload or `404`.
  - `GET /api/search?q=...` -> calls `search_public_directory(q, 12)` -> `200 { events, organizers, groups }`.

- [ ] **Step 1: Write failing unit tests `tests/unit/profile-search-api.test.ts`**

Test assertions:
1. `GET /api/profile` and `PATCH /api/profile` reject unauthenticated requests with `401`.
2. `PATCH /api/profile` normalizes `@username` to lowercase and maps Postgres unique violation (`23505`) to `409 Conflict` with clear message (Review Focus #5).
3. `GET /api/profiles/[username]` returns `404` when RPC returns `null`, and omits `email` / preserves `attended_events` privacy from RPC response (Review Focus #3).
4. `GET /api/search?q=a` (shorter than 2 chars) returns empty `{ events: [], organizers: [], groups: [] }` without hitting DB, and valid queries pass sanitized input to `search_public_directory`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/profile-search-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `/api/profile`, `/api/profiles/[username]`, and `/api/search`**

- Validate `avatarUrl` on `PATCH /api/profile` so it is either `null` or points to the configured Supabase Storage `public-media` prefix (blocking arbitrary tracking pixel URLs).
- Map `error.code === "23505"` on `PATCH /api/profile` to HTTP `409`.
- Validate `[username]` param via `usernameSchema` before invoking `get_public_profile`.
- Sanitize `q` on `GET /api/search` (trim, cap 80 chars, return empty sets when `< 2` chars).

- [ ] **Step 4: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/profile-search-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 4**

Run: `git add src/app/api/profile/route.ts src/app/api/profiles/ src/app/api/search/route.ts tests/unit/profile-search-api.test.ts; git commit -m "feat(profile,search): add profile settings, privacy-first public profile, and directory search APIs"`

---

### Task 5: Home Ticket Wallet Service & APIs (Strict `ISSUED` QR Gate)

**Files:**
- Create: `src/lib/server/tickets/wallet.ts`
- Create: `src/app/api/wallet/tickets/route.ts`
- Create: `src/app/api/wallet/tickets/[ticketId]/route.ts`
- Test: `tests/unit/wallet-api.test.ts`

**Interfaces:**
- Consumes: `createServerSupabaseClient()`, `mintSignedQrPayload()` (`src/lib/server/crypto/ticket-qr.ts`).
- Produces:
  - `export interface WalletTicketItem { id: string; ticketCode: string; status: TicketStatus; attendeeName: string; attendeeOrg: string; tierName: string; priceCentavos: number; holdExpiresAt: string | null; checkedInAt: string | null; rejectionReason: string | null; revocationReason: string | null; qrPayload: string | null; event: { id: string; slug: string; title: string; status: EventStatus; venueName: string; venueAddress: string; venueLat: number | null; venueLng: number | null; timezone: string; startsAt: string; endsAt: string } }`
  - `export async function getUserWalletTickets(userId: string): Promise<{ upcoming: WalletTicketItem[]; past: WalletTicketItem[] }>`
  - `export async function getUserWalletTicketById(userId: string, ticketId: string): Promise<WalletTicketItem | null>`
  - `GET /api/wallet/tickets` and `GET /api/wallet/tickets/[ticketId]` (authenticated owner only).

- [ ] **Step 1: Write failing unit tests `tests/unit/wallet-api.test.ts`**

Test assertions:
1. Unauthenticated calls to `GET /api/wallet/tickets` and `GET /api/wallet/tickets/[ticketId]` return `401`.
2. `getUserWalletTickets` partitions tickets accurately into `upcoming` (sorted `startsAt ASC`, active non-ended events, status not in `EXPIRED`/`REJECTED`/`REVOKED`/`CHECKED_IN` and event not `COMPLETED`/`CANCELLED`) and `past` (sorted `startsAt DESC` — ended events, `COMPLETED`, `CANCELLED`, `CHECKED_IN`, `EXPIRED`, `REJECTED`, `REVOKED`).
3. Strict QR minting gate (Review Focus #4): `qrPayload` is minted ONLY when `ticket.status === "ISSUED"` AND `event.status` is `"PUBLISHED"` or `"REGISTRATION_CLOSED"`; returns `qrPayload: null` for `PENDING_PAYMENT`, `PENDING_VERIFICATION`, `PENDING_APPROVAL`, `REVOKED`, `REJECTED`, `EXPIRED`, `CANCELLED` events, and `COMPLETED` events.
4. `GET /api/wallet/tickets/[ticketId]` returns `404` when the ticket belongs to another user (Anti-BOLA).

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/wallet-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/server/tickets/wallet.ts` and wallet API routes**

- Guard `wallet.ts` with `import "server-only";`.
- Query `public.tickets` scoped strictly by `.eq("user_id", userId)` joined with `events!inner (...)` and `ticket_tiers!inner (name, price_centavos)`.
- Enforce `canMintQr = row.status === "ISSUED" && (evt.status === "PUBLISHED" || evt.status === "REGISTRATION_CLOSED")`.

- [ ] **Step 4: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/wallet-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 5**

Run: `git add src/lib/server/tickets/wallet.ts src/app/api/wallet/ tests/unit/wallet-api.test.ts; git commit -m "feat(wallet): add authenticated Home Ticket Wallet service and APIs with ISSUED QR gate"`

---

### Task 6: 6-Digit OTP Auth UI, Profile Settings & Privacy-First `/u/[username]` Page

**Files:**
- Modify: `src/app/(auth)/signup/page.tsx`
- Modify: `src/app/(auth)/login/page.tsx`
- Create: `src/app/(auth)/verify-otp/page.tsx`
- Create: `src/components/profile/ProfileSettingsForm.tsx`
- Create: `src/app/settings/profile/page.tsx`
- Create: `src/app/u/[username]/page.tsx`
- Test: `tests/unit/auth-profile-ui.test.tsx`

**Interfaces:**
- Consumes: `POST /api/auth/signup`, `POST /api/auth/verify-otp`, `POST /api/auth/resend-otp`, `GET/PATCH /api/profile`, `POST /api/uploads/image`, `get_public_profile` RPC, UI primitives (`Button`, `Badge`, `Toast`).
- Produces: Complete user registration + 6-digit OTP verification + avatar/privacy settings + public `/u/[username]` pages.

- [ ] **Step 1: Write failing UI tests `tests/unit/auth-profile-ui.test.tsx`**

Test assertions:
1. Updated `SignupPage` collects Full Name, `@username`, Email, Password (`>= 12`), and optional Group Invite Code (never required), submits `POST /api/auth/signup`, and navigates to `/verify-otp?email=...`.
2. `VerifyOtpPage` submits a 6-digit code to `POST /api/auth/verify-otp`, displays how many prior guest tickets were retroactively linked when `linkedTickets > 0`, and offers a rate-limited Resend Code button.
3. `ProfileSettingsForm` defaults privacy toggles clearly ("Private by default — opt-in only"), uploads avatar via `POST /api/uploads/image`, and submits `PATCH /api/profile`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/auth-profile-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Auth OTP UI, `/settings/profile`, and `/u/[username]`**

- Update `src/app/(auth)/signup/page.tsx` to call `POST /api/auth/signup` with `@username` + optional `inviteCode` field ("Have a Group Invite Code? — optional") and redirect to `/verify-otp?email=...`.
- Create `src/app/(auth)/verify-otp/page.tsx` with clean 6-digit monospace OTP input (`inputMode="numeric"`, `maxLength={6}`, `tabular-nums`), resend button, and redirect to `/wallet` (or `/dashboard`) showing linked guest ticket confirmation.
- Update `src/app/(auth)/login/page.tsx` to invoke `supabase.rpc("link_verified_guest_tickets")` idempotently after successful sign-in before routing.
- Create `src/components/profile/ProfileSettingsForm.tsx` and `src/app/settings/profile/page.tsx` (authenticated guard -> `/login`) with avatar file upload (`accept="image/jpeg,image/png,image/webp"`), `@username`, Full Name, RA 10173 privacy toggles (`showEventsAttended`, `showGroupsJoined`), and direct link to `/u/[username]`.
- Create `src/app/u/[username]/page.tsx` calling `get_public_profile(username)` (`notFound()` if missing): renders avatar/initials, Display Name, `@username`, **Public Events Hosted** (solo events only), and conditionally **Events Attended** / **Groups Joined** only when enabled by the user—never rendering email.

- [ ] **Step 4: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/auth-profile-ui.test.tsx; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 6**

Run: `git add "src/app/(auth)/" src/components/profile/ src/app/settings/ "src/app/u/[username]/" tests/unit/auth-profile-ui.test.tsx; git commit -m "feat(ui): add 6-digit OTP verification, profile settings with avatar upload, and public profiles"`

---

### Task 7: Home Ticket Wallet (`/wallet`), Focused Global Search (`/search`) & Navigation Wiring

**Files:**
- Create: `src/components/wallet/TicketWalletClient.tsx`
- Create: `src/app/wallet/page.tsx`
- Create: `src/app/wallet/tickets/[ticketId]/page.tsx`
- Create: `src/components/search/DirectorySearchClient.tsx`
- Create: `src/app/search/page.tsx`
- Modify: `src/app/page.tsx` (add header links to `/search`, and when signed in `/wallet`, `/settings/profile`, `/dashboard` — keep existing Upcoming Public Events section untouched per `QA-P1-002` hold)
- Modify: `src/app/dashboard/layout.tsx` (add links to `/wallet`, `/search`, `/settings/profile`)
- Test: `tests/unit/wallet-search-ui.test.tsx`

**Interfaces:**
- Consumes: `getUserWalletTickets`, `getUserWalletTicketById`, `QrTicketCard`, `formatEventTimeRange`, `buildOsmMapUrl`, `GET /api/search`, UI primitives (`Badge`, `Button`).
- Produces: Logged-in Home Ticket Wallet (`/wallet`, `/wallet/tickets/[ticketId]`) and public Focused Global Search (`/search`).

- [ ] **Step 1: Write failing UI tests `tests/unit/wallet-search-ui.test.tsx`**

Test assertions:
1. `TicketWalletClient` displays **Upcoming Tickets** by default with `ISSUED`, `PENDING_PAYMENT`, `PENDING_VERIFICATION`, and `PENDING_APPROVAL` status badges, switches to **Past Events** tab on click, and links each ticket to `/wallet/tickets/[ticketId]`.
2. `DirectorySearchClient` queries `GET /api/search?q=...`, renders Public Events and Public Organizers (`@username` linking to `/u/[username]`), and displays clean empty-state messaging when no results match.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/wallet-search-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Wallet & Search pages and update top navigation**

- Create `src/components/wallet/TicketWalletClient.tsx` and `src/app/wallet/page.tsx` (auth-guarded -> `/login`, `export const dynamic = "force-dynamic"`): mobile-first (`360px+`) Upcoming / Past segmented tabs, explicit `Asia/Manila` schedule, live hold-expiration notice for `PENDING_PAYMENT`, quick-tap "View Pass" link.
- Create `src/app/wallet/tickets/[ticketId]/page.tsx`: auth-guarded, loads via `getUserWalletTicketById(user.id, ticketId)` (`notFound()` if missing/unowned), renders `QrTicketCard` ONLY when `ticket.qrPayload` is non-null, otherwise clear status banner (`Pending payment`, `Pending verification`, `Pending approval`, `Checked in`, `Cancelled`, `Revoked`, `Rejected`, `Expired`), plus venue address & OSM link.
- Create `src/components/search/DirectorySearchClient.tsx` and `src/app/search/page.tsx` (supports initial `?q=` query param SSR + live debounced client search across Events and Organizers, with a clean placeholder section ready for Groups in PR 2B).
- Update `src/app/page.tsx` and `src/app/dashboard/layout.tsx` headers with clean `.enrow-pressable` links to `/search`, `/wallet`, and `/settings/profile` (preserving `QA-P1-002` untouched).

- [ ] **Step 4: Run full PR 2A Verification Pipeline**

Run:
1. `npm test` -> Expected: 100% pass across all unit & UI suites.
2. `npm run test:integration` -> Expected: 100% pass across Phase 1 + Phase 2A Postgres/RLS/Storage integration suites.
3. `npm run typecheck` -> Expected: 0 errors.
4. `npm run lint` -> Expected: 0 errors / warnings.
5. `npm run build` -> Expected: clean Next.js production build including `/verify-otp`, `/wallet`, `/wallet/tickets/[ticketId]`, `/settings/profile`, `/u/[username]`, `/search`.
6. `npx supabase db lint --local --schema public` -> Expected: `No schema errors found`.
7. Local Docker Gitleaks scan (`docker run --rm -v "c:/INTEG/EnRow:/repo:ro" zricethezav/gitleaks:latest detect --source="/repo" --config="/repo/.gitleaks.toml" --verbose --redact`) -> Expected: `no leaks found`.

- [ ] **Step 5: Commit Task 7**

Run: `git add src/components/wallet/ src/app/wallet/ src/components/search/ src/app/search/ src/app/page.tsx src/app/dashboard/layout.tsx tests/unit/wallet-search-ui.test.tsx; git commit -m "feat(wallet,search): add Home Ticket Wallet, focused global search, and navigation"`
