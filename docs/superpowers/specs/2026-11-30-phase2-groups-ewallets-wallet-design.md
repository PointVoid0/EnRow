# EnRow Phase 2 — Accounts, Organizer Groups, Hardened PH E-Wallets & Attendee Wallet Design Specification

**Date:** 2026-11-30  
**Version:** `v3.1` (Phase 2 Web-First Expansion)  
**Base Commit:** `origin/main` (`5103f68`, PR #3 merged)  
**Delivery Strategy:** One unified specification implemented incrementally across **3 self-contained PRs (`2A` → `2B` → `2C`)**, each with its own append-only migration, RLS policies, tests, and deterministic local demo seed.  
**Locked Stack:** Next.js 15 (App Router, React 19, strict TypeScript), Tailwind CSS v4, Lucide React, Supabase (PostgreSQL, Auth, RLS, Storage, `pg_cron`), `sharp`, Resend + Nodemailer (local Mailpit), Zod, `qrcode`, `html5-qrcode`, Leaflet + OpenStreetMap / Nominatim, Vitest + Testing Library.

---

## 1. Intent & Why

Phase 1 delivered single-host ticketing, guest checkout, anti-enumeration email recovery, event-bound HMAC-SHA256 QR codes, and the mobile gate scanner. Real Philippine student organizations, clubs, and event teams need four connected capabilities on top of that core:

1. **Verified User Accounts & Retroactive Ticket Ownership:** Attendees who previously registered as guests should be able to create an account (`@username`, display avatar, 6-digit Email OTP) and immediately see all prior guest tickets linked to their verified email inside a **Home Ticket Wallet**—without turning EnRow into a social network or exposing their attendance history to strangers.
2. **Multi-Organizer Team Workspaces (Organizer Groups):** Student orgs run events collaboratively across Presidents (`Owner`), Officers (`Admin`), Gate Volunteers (`Staff / Scanner`), and Org Members (`Member`)—requiring strict role separation so Officers can run events and verify payments while **only** the `Owner` can edit payout accounts.
3. **Hardened Manual PH E-Wallet Ticketing:** Local campus and community events collect payments through **GCash, Maya, MariBank, and GoTyme** rather than credit-card gateways. Phase 2 hardens manual receipt verification with private object storage, short-lived Signed URLs, normalized per-event unique reference numbers, expected-price side-by-side verification, `sharp` upload sanitization (blocking SVG and stripping EXIF/GPS), and automated 30–60 day receipt purging under **RA 10173**.
4. **Focused Discovery:** Public search across Public Groups, Public Events, and Public Organizers that strictly honors privacy defaults.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (Phase 2 Deliverables across PRs 2A, 2B, 2C)

#### PR 2A — Accounts, 6-Digit Email OTP, Upload Pipeline, Profiles, Home Wallet & Search Core
1. **Hardened Image Upload Pipeline (`sharp` + Supabase Storage):**
   - Install `sharp` (server-only) and provision two Storage buckets via migration:
     - `public-media` (public read, server-mediated upload only): user avatars, group avatars, event banners, and organizer payout QR images.
     - `payment-proofs` (strictly **private**, zero public/client access): attendee e-wallet receipt screenshots accessed exclusively via 5-minute Signed URLs generated server-side after authorization.
   - Server-side upload validator (`src/lib/server/uploads/image-upload.ts`): inspects **magic bytes** via `sharp(buffer).metadata()` (never trusting client `Content-Type`), allows **only** `jpeg`, `png`, and `webp`, **explicitly rejects `svg`**, caps raw size (`2 MB` for avatars, `5 MB` for banners / payout QRs / payment proofs), resizes to safe max bounds, re-encodes to strip all EXIF/GPS/IPTC metadata, and uploads with deterministic UUID paths via service role.
2. **Full Account Registration & 6-Digit Email OTP Verification:**
   - Extend `public.profiles` with `username` (citext/normalized unique `^[a-z0-9_]{3,30}$`), `avatar_url`, `show_events_attended` (`boolean DEFAULT false`), and `show_groups_joined` (`boolean DEFAULT false`).
   - Update `supabase/config.toml` to `otp_length = 6`, `otp_expiry = 600` (10 minutes), and wire a custom confirmation template (`supabase/templates/confirmation.html`) showing the 6-digit `{{ .Token }}` cleanly in Mailpit/Resend.
   - Enforce `minimum_password_length = 12` + server-side common breached-password denylist (and document Supabase Cloud's Leaked Password Protection toggle) + rate-limited 6-digit OTP verification screen (`/verify-otp`) calling `supabase.auth.verifyOtp({ email, token, type: "signup" })`.
   - Include an optional `"Have a Group Invite Code?"` input on `/signup` (wired to auto-process upon OTP verification once PR 2B lands; safely stored/ignored until 2B or cleanly accepted in 2B).
3. **Guest-to-Account Retroactive Ticket Linking:**
   - Hardened `SECURITY DEFINER` RPC `public.link_verified_guest_tickets()` (`SET search_path = public, pg_temp`) validates `auth.uid()` and checks `auth.users.email_confirmed_at IS NOT NULL`, then atomically sets `user_id = auth.uid()` on all `public.tickets` rows where `user_id IS NULL AND attendee_email_normalized = lower(btrim(verified_email))`.
   - Invoked automatically immediately after 6-digit OTP verification (and idempotently on login if unlinked tickets exist for that verified email).
4. **Privacy-First Public Profiles (`/u/[username]`) & Account Settings (`/settings/profile`):**
   - Publicly displays: Avatar, Display Name, `@username`, and **Public Events Hosted** (`PUBLIC` + `PUBLISHED`/`REGISTRATION_CLOSED`/`COMPLETED` **solo-hosted events only**, i.e., `events.group_id IS NULL`, so private group affiliation is never leaked via hosted events; group-hosted events appear on `/groups/[slug]`). *(Builder call)*
   - **Private by default (opt-in toggles only):** *Events Attended* and *Groups Joined* (hidden unless user explicitly enables them in `/settings/profile`).
   - **Zero Email Leakage:** `public.profiles` RLS remains strictly owner-only (`id = (select auth.uid())`); all public profile reads and search queries run through email-free `SECURITY DEFINER` RPCs (`get_public_profile`, `search_public_directory`).
5. **Home Ticket Wallet (`/wallet` + Logged-In Home Entry):**
   - Lists the signed-in user's **Upcoming Tickets** sorted chronologically (`events.starts_at ASC`, where `ends_at > now()` and status not in `EXPIRED`/`REJECTED`/`REVOKED`), showing live status badges (`ISSUED`, `PENDING_PAYMENT` with countdown, `PENDING_VERIFICATION`, `PENDING_APPROVAL`) and one-tap **View QR Pass** (signed `v1` QR minted strictly for `ISSUED` tickets on non-cancelled/non-completed events).
   - Separate **Past Events** tab (`ends_at <= now()` or `COMPLETED`/`CHECKED_IN`/`CANCELLED`).
6. **Focused Global Search (`/search`):**
   - Searches **Public Events** and **Public Organizers** in PR 2A (and **Public Groups** added in PR 2B), strictly respecting `visibility = 'PUBLIC'` and profile privacy flags.

#### PR 2B — Organizer Groups, Strict 4-Role RBAC, Invites & Group-Hosted Events
7. **Organizer Groups Workspaces:**
   - Create/edit Organizer Groups (`/groups/new`, `/groups/[slug]`, `/dashboard/groups/[groupId]`) with `name`, unique `slug`, `avatar_url`, `description`, and `max_members` (`NULL` = unlimited or positive integer cap enforced atomically on join).
8. **Strict 4-Role Group RBAC (`OWNER`, `ADMIN`, `STAFF`, `MEMBER`):**
   - **`OWNER`:** Full group control, transfer ownership, delete/archive group, manage all roles (including granting/revoking `ADMIN`), create/edit group events, verify payments, scan tickets, and **exclusive authority to create/edit/deactivate group payout channels** (audit-logged).
   - **`ADMIN`:** Create/edit group events, manage Gate Passes / `event_scanners`, approve/reject join requests and member referrals, verify ticket payments, manage attendees/check-in, and invite/assign/remove **`STAFF` and `MEMBER` roles only** *(Builder call: only `OWNER` may invite, promote, or demote `ADMIN`s)*. **Explicitly blocked from payout channel edits, ownership transfer, and group deletion/archiving.**
   - **`STAFF` (`Staff / Scanner`):** Access group event check-in scanner (`/scanner/[eventId]`) and read-only masked attendee lookup (`GET /api/events/[eventId]/scanner-lookup`) only. **Denied direct `SELECT` on `public.tickets` (RA 10173 PII minimization).**
   - **`MEMBER`:** View and register for `GROUP_ONLY` internal events; submit member-initiated referral invites (routed to the `OWNER`/`ADMIN` Pending Approval queue).
9. **Simplified, Secure Invite, Consent & Lifecycle Flows:**
   - **Shareable Invite Link & Join Code:** One rotatable `join_code` (`GRP-XXXX-XXXX`) powers both the code entry and the persistently copyable invite URL `/groups/join/[joinCode]` *(Builder call: single rotatable code avoids one-time-reveal friction while letting `OWNER`/`ADMIN` invalidate old links anytime)*, governed by a single toggle: **Instant Join** vs. **Requires Admin/Owner Approval** (`join_mode: 'INSTANT' | 'APPROVAL_REQUIRED'`).
   - **Consent-First Direct Invites & Member Referrals (Approved Option A):**
     - `OWNER`/`ADMIN` can invite directly by `@username` or email (`POST /api/groups/[groupId]/invites`, neutral response with no email-existence enumeration). Direct invites surface in the target user's **Pending Invites** inbox (`/dashboard/groups`), and for unregistered emails, send an invite email whose pending invite auto-surfaces after signup + 6-digit OTP verification. Accepting a direct `OWNER`/`ADMIN` invite joins immediately (bypassing `APPROVAL_REQUIRED`, while still enforcing `max_members`).
     - `MEMBER`-initiated referrals require `OWNER`/`ADMIN` approval first; once approved, they surface in the referred user's **Pending Invites** inbox so the user must explicitly **Accept** before joining (zero involuntary enrollment).
   - **Remove Member, Leave & Smart Archive (Approved Option A):**
     - `OWNER` can remove `ADMIN`/`STAFF`/`MEMBER`; `ADMIN` can remove `STAFF`/`MEMBER` only.
     - **Non-Orphaning Guardrail:** A sole `OWNER` cannot leave or demote themselves—they must transfer ownership first or close the group.
     - **Smart Delete / Archive (`DELETE /api/groups/[groupId]`, `OWNER` only):** Hard-deletes the group when it has `0` events; if any event exists, soft-archives the group (`archived_at = now()`), hiding it from `/search` and `/u/[username]` and blocking new joins/events while preserving `ON DELETE RESTRICT` event, ticket, and payout audit history.
10. **Full Event Creator Updates & Group-Hosted Events:**
    - Support creating either a **Personal Hosted Event** (`group_id IS NULL`) or a **Group-Hosted Event** (`group_id = <groupId>`, allowed for group `OWNER`/`ADMIN` on non-archived groups).
    - Add **Event Banner** image upload (`events.banner_url` via `sharp` `public-media` pipeline) and **`GROUP_ONLY`** visibility:
      - Unauthenticated or non-member visits to `/e/[group-only-slug]` return **`404 Not Found`** to conceal private internal event slugs *(Builder call)*.
      - Registration for `GROUP_ONLY` events locks `attendeeEmail` to the signed-in active member's verified account email (pre-filled & read-only, preventing members from registering external non-members and preserving Phase 1's `matchingUserId` rule) *(Builder call)*.
    - Add **Account-Based Scanner Invite UI** (`event_scanners` by `@username`) alongside Gate Passes on `/dashboard/events/[eventId]/gate-passes`, plus wire Public Groups into `/search` and optional Group Invite Code into `/signup`.

#### PR 2C — Hardened Manual PH E-Wallet Payments & 30–60 Day Receipt Retention
11. **Owner-Only Payout Channel Configuration & Immutable Audit Log:**
    - `payout_channels` table supporting PH e-wallets (`GCASH`, `MAYA`, `MARIBANK`, `GOTYME`, `OTHER_EWALLET`): `provider`, `account_name`, `account_number`, `qr_image_url` (uploaded via `sharp` to `public-media`), `is_active`, scoped either to a Solo Host (`owner_user_id`, `group_id IS NULL`) or an Organizer Group (`group_id`).
    - **Strict Authorization:** Only the Solo Event Host or Group `OWNER` can create, edit, or deactivate payout channels—`ADMIN`, `STAFF`, and `MEMBER` are denied both in API handlers and Postgres RLS.
    - Every create/update/deactivate writes an append-only row into `payout_audit_logs` (`actor_user_id`, `action`, `previous_values`, `new_values`, `created_at`).
12. **Paid E-Wallet Checkout (`PENDING_PAYMENT` -> `PENDING_VERIFICATION` -> `ISSUED | REJECTED | EXPIRED`):**
    - Event Builder allows setting `price_centavos >= 0` on `ticket_tiers` (in PHP `₱`, e.g., `₱250.00` = `25000` centavos) and configurable `seat_hold_minutes` (`15–30` mins, default `20`). Publishing an event with any paid tier (`price_centavos > 0`) requires at least one active payout channel linked to the event's Solo Host or Group.
    - **Signed-In Paid Checkout:** Reserving a paid tier sets `status = 'PENDING_PAYMENT'`, `payment_method = 'EWALLET'`, `hold_expires_at = now() + seat_hold_minutes`, and redirects/links straight to `/wallet/tickets/[ticketId]` to pay and upload proof.
    - **Guest Paid Checkout (Approach 1 — Anti-Enumeration Preserved):** `POST /api/events/[eventId]/register` still returns the **exact same neutral *"Check your email"* HTTP 200 response** and immediately emails a new **Payment Hold / Upload Proof** template containing the `/tickets/status/[token]` link (valid for the hold window + status lookup) where the guest sees the live countdown, the Organizer's e-wallet QR + account details, expected amount (`₱XXX.XX`), and the receipt upload form.
    - **Receipt Upload & Anti-Fraud Controls (`POST /api/tickets/payment-proof`):**
      - Accepts multipart upload (`proofImage` + `paymentReference` + `payoutChannelId` + auth via either signed-in ticket owner OR valid `/tickets/status/[token]`).
      - Validates image via `sharp` (`JPEG`/`PNG`/`WEBP`, SVG blocked, `<= 5 MB`, EXIF stripped) and uploads into **private** `payment-proofs` bucket at path `<event_id>/<ticket_id>/<uuid>.<ext>`.
      - Normalizes `paymentReference` (`upper(regexp_replace(ref, '[^A-Za-z0-9]', '', 'g'))`, length 4–64) and executes atomic `submit_payment_proof` RPC checking `status = 'PENDING_PAYMENT' AND hold_expires_at > now()`, enforcing `uniq_tickets_payment_ref_per_event`, transitioning to `PENDING_VERIFICATION` (**pausing the hold timer** by setting `hold_expires_at = NULL`), and writing a `PAYMENT_PROOF_SUBMITTED` audit log.
      - If the DB transition fails (e.g., expired hold or duplicate reference number), deletes the just-uploaded Storage object cleanly so no orphan receipts remain.
13. **Expected-Price Side-by-Side Verification Queue:**
    - Attendee Command Center (`/dashboard/events/[eventId]/attendees`) adds a **"Pending Payment Verification"** filter/tab showing each `PENDING_VERIFICATION` ticket with:
      - **Expected Ticket Price** (`₱250.00` in prominent `JetBrains Mono` `tabular-nums`) directly beside the private receipt image rendered via a **5-minute Signed URL** (`GET /api/tickets/[ticketId]/payment-proof-url`, authorized strictly to Solo Host or Group `OWNER`/`ADMIN`), plus the normalized reference number.
      - **Approve:** transitions `PENDING_VERIFICATION -> ISSUED`, mints `v1` HMAC QR, writes `APPROVED` audit log, dispatches inline-CID QR email.
      - **Reject:** transitions `PENDING_VERIFICATION -> REJECTED` (with optional reason), immediately releases the seat, writes `REJECTED` audit log, dispatches rejection email.
14. **Automated 30–60 Day Payment Proof Retention Purge (RA 10173):**
    - Add `payment_proof_purged_at timestamptz NULL` on `tickets`.
    - Add `POST /api/cron/purge-payment-proofs` (authenticated via constant-time `CRON_SECRET` header) that finds tickets on `COMPLETED` or `CANCELLED` events whose `ends_at < now() - interval '45 days'` (configurable 30–60 days via `PAYMENT_PROOF_RETENTION_DAYS`, default `45`) with `payment_proof_path IS NOT NULL`, removes the files via Supabase Storage Admin API (`payment-proofs` bucket), sets `payment_proof_path = NULL` and `payment_proof_purged_at = now()`, and logs the count. Configure a daily Vercel Cron schedule in `vercel.json`.

### Non-Goals (Explicitly Kept Out of Phase 2)
- **`QA-P1-001` & `QA-P1-002`** ([EnRow - QA.md](file:///c:/INTEG/EnRow/docs/EnRow%20-%20QA.md)): Tracked separately per user instruction; Phase 2 does NOT modify the scanner header Back button or remove the homepage directory unless separately requested. *(Logged-in users access their Ticket Wallet via `/wallet` and a clear top-nav link on `/`.)*
- **Cash On-Site UI (`CASH_ONSITE`):** Enum value stays DB-ready; Phase 2 UI ships **Free + Manual PH E-Wallets** only.
- **Phase 3 (Permanently Deferred):** PayMongo / Xendit automated payment webhooks, offline IndexedDB/PWA gate sync, social feeds/followers/comments, Apple/Google Wallet `.pkpass`, and multi-day session tracking.

### Anti-Goals (Failure Conditions Even If Code Compiles)
- Any `public` Storage bucket storing payment proof screenshots or exposing predictable receipt URLs.
- Any `ADMIN`, `STAFF`, or `MEMBER` able to create, edit, or deactivate a group payout channel (in UI, API, or RLS).
- Any `STAFF` or `MEMBER` able to `SELECT` raw attendee emails/phones from `public.tickets`.
- Any SVG file passing upload validation or any uploaded photo retaining EXIF/GPS metadata.
- Any `profiles.email` value leaking via `/u/[username]`, `/search`, or PostgREST `anon` queries.
- Any paid checkout returning a ticket ID or upload URL over HTTP to an unauthenticated guest (breaking anti-enumeration).

---

## 3. Architecture Approaches Considered & Decisions

### Approach 1 (Selected): Unified Spec + 3 Incremental PRs (`2A` → `2B` → `2C`), Per-Slice Append-Only Migrations, Email-Gated Paid Guest Checkout
- **Why chosen:** Keeps each PR focused (~1,500–2,500 LOC), independently testable with deterministic local seeds, and prevents shipping unexercised tables ahead of their UI/tests. Uses native Supabase 6-digit Email OTP (`otp_expiry = 600`) instead of a custom OTP crypto table, keeps `sharp` upload hardening in Next.js server routes (`import 'server-only'`), and preserves strict guest anti-enumeration on paid events via emailed `/tickets/status/[token]` links while giving signed-in users instant `/wallet/tickets/[ticketId]` receipt upload.

### Approach 2 (Rejected): Single Monolithic Phase 2 PR
- Bundling Accounts/OTP, Organizer Groups RBAC, Storage/`sharp`, PH E-Wallets, Wallet, and Search into one PR creates an unreviewable ~8,000+ LOC diff where schema, RLS, and UI bugs compound.

### Approach 3 (Rejected): Schema-First All-In-One Migration in PR 2A, UI in 2B/2C
- Lands `groups`, `payout_channels`, and RLS policies in PR 2A before their APIs and tests exist, risking schema drift when 2B/2C implementation begins.

### Approach 4 (Rejected): Account-Required for Paid Events
- Forces casual student attendees to sign up and verify OTP before paying `₱50` for a campus workshop, contradicting EnRow's guest-friendly philosophy when Approach 1 already supports both guests and accounts cleanly without leaking email registration status.

---

## 4. Database Schema, Storage Buckets, RPCs & RLS (Append-Only Migrations)

All Phase 2 migrations are strictly **append-only** in `supabase/migrations/` (never editing `20261129000001` or `20261129000002`).

### 4.1 Migration 2A — `YYYYMMDD000001_phase2a_accounts_storage_wallet.sql`

**Schema Extensions:**
- `ALTER TABLE public.profiles`:
  - `ADD COLUMN username text NULL` (normalized lowercase `^[a-z0-9_]{3,30}$`, unique partial index `uniq_profiles_username_lower ON public.profiles (lower(username)) WHERE username IS NOT NULL`)
  - `ADD COLUMN avatar_url text NULL`
  - `ADD COLUMN show_events_attended boolean NOT NULL DEFAULT false`
  - `ADD COLUMN show_groups_joined boolean NOT NULL DEFAULT false`
- Update `public.handle_new_user()` trigger to optionally store valid `raw_user_meta_data ->> 'username'` (normalized lowercase; auto-generate collision-free fallback if absent during OAuth/seed).
- Provision Supabase Storage buckets idempotently (`INSERT INTO storage.buckets ... ON CONFLICT DO NOTHING`):
  - `public-media` (`public = true`, `file_size_limit = 5242880`, `allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']`)
  - `payment-proofs` (`public = false`, `file_size_limit = 5242880`, `allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']`)
  - Storage RLS on `storage.objects`: allow public `SELECT` **only** where `bucket_id = 'public-media'`; deny all direct client `INSERT`/`UPDATE`/`DELETE` on both buckets (all uploads go through server `sharp` endpoints using `service_role`, guaranteeing magic-byte validation and EXIF stripping can never be bypassed by direct client Storage calls!).

**Hardened `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`):**
1. `public.link_verified_guest_tickets() RETURNS integer`:
   - Reads `v_uid := auth.uid()`. Requires `v_uid IS NOT NULL`.
   - Reads `email, email_confirmed_at` from `auth.users WHERE id = v_uid`. Requires `email_confirmed_at IS NOT NULL`.
   - Executes:
     ```sql
     UPDATE public.tickets
     SET user_id = v_uid, updated_at = now()
     WHERE user_id IS NULL
       AND attendee_email_normalized = lower(btrim(v_email));
     ```
   - Returns `ROW_COUNT` (`integer`). Granted to `authenticated` (never `anon`).
2. `public.get_public_profile(p_username text) RETURNS jsonb`:
   - Looks up `profiles` by `lower(username) = lower(btrim(p_username))`.
   - Returns **email-free** JSON: `{ id, username, full_name, avatar_url, show_events_attended, show_groups_joined, hosted_events: [...], attended_events: (only if show_events_attended = true), groups: (empty array in 2A, populated in 2B only if show_groups_joined = true) }`.
   - Granted to `anon, authenticated, service_role`.
3. `public.search_public_directory(p_query text, p_limit integer DEFAULT 10) RETURNS jsonb`:
   - Sanitizes query, searches `events` (`visibility = 'PUBLIC' AND status IN ('PUBLISHED', 'REGISTRATION_CLOSED')`) and `profiles` (`username IS NOT NULL`, returning ONLY `id, username, full_name, avatar_url` — zero email!), returning `{ events: [...], organizers: [...], groups: [] }`. Granted to `anon, authenticated, service_role`.

### 4.2 Migration 2B — `YYYYMMDD000002_phase2b_organizer_groups_rbac.sql`

**New Enums & Tables (All RLS Enabled in Same Migration):**
- `CREATE TYPE public.group_role AS ENUM ('OWNER', 'ADMIN', 'STAFF', 'MEMBER');`
- `CREATE TYPE public.group_join_mode AS ENUM ('INSTANT', 'APPROVAL_REQUIRED');`
- `CREATE TYPE public.group_request_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');`
- `public.groups`:
  - `id uuid PK`, `slug text UNIQUE` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`, 3–80 chars), `name text` (2–120), `description text DEFAULT ''`, `avatar_url text NULL`, `max_members integer NULL CHECK (> 0)`, `join_mode public.group_join_mode NOT NULL DEFAULT 'APPROVAL_REQUIRED'`, `join_code text UNIQUE NOT NULL` (`GRP-XXXX-XXXX`, rotatable and used for `/groups/join/[joinCode]`), `archived_at timestamptz NULL`, `created_by uuid REFERENCES profiles(id)`, `created_at`, `updated_at`.
- `public.group_members`:
  - `id uuid PK`, `group_id uuid REFERENCES groups(id) ON DELETE CASCADE`, `user_id uuid REFERENCES profiles(id) ON DELETE CASCADE`, `role public.group_role NOT NULL`, `invited_by uuid NULL REFERENCES profiles(id)`, `joined_at timestamptz DEFAULT now()`, `UNIQUE (group_id, user_id)`.
- `public.group_invites` (consent-first direct `@username`/email invites by `OWNER`/`ADMIN`, plus `MEMBER` referrals awaiting admin approval):
  - `id uuid PK`, `group_id uuid REFERENCES groups(id) ON DELETE CASCADE`, `target_user_id uuid NULL REFERENCES profiles(id) ON DELETE CASCADE`, `target_email_normalized text NULL`, `invited_by uuid REFERENCES profiles(id)`, `invited_role public.group_role NOT NULL DEFAULT 'MEMBER'`, `is_member_referral boolean NOT NULL DEFAULT false`, `admin_approved_at timestamptz NULL` *(set immediately for `OWNER`/`ADMIN` direct invites; `NULL` until `OWNER`/`ADMIN` approves a `MEMBER` referral)*, `admin_approved_by uuid NULL REFERENCES profiles(id)`, `status public.group_request_status NOT NULL DEFAULT 'PENDING'`, `expires_at timestamptz NOT NULL`, `created_at`.
  - `CHECK (target_user_id IS NOT NULL OR target_email_normalized IS NOT NULL)`.
- `public.group_join_requests` (self-initiated join code/link requests when `join_mode = 'APPROVAL_REQUIRED'`):
  - `id uuid PK`, `group_id uuid REFERENCES groups(id) ON DELETE CASCADE`, `user_id uuid REFERENCES profiles(id) ON DELETE CASCADE`, `status public.group_request_status NOT NULL DEFAULT 'PENDING'`, `reviewed_by uuid NULL REFERENCES profiles(id)`, `reviewed_at timestamptz NULL`, `created_at`. Partial unique index `(group_id, user_id) WHERE status = 'PENDING'`.
- `ALTER TABLE public.events`:
  - `ADD COLUMN banner_url text NULL`
  - `ADD CONSTRAINT events_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE RESTRICT;`
  - `CREATE INDEX idx_events_group_id ON public.events (group_id) WHERE group_id IS NOT NULL;`

**RBAC Helper & Policy Extensions (`SET search_path = public, pg_temp`):**
- `public.has_group_role(p_group_id uuid, p_user_id uuid, p_roles public.group_role[]) RETURNS boolean` (`SECURITY DEFINER`, `STABLE`).
- `public.can_manage_event(p_event_id uuid, p_user_id uuid) RETURNS boolean`: true if solo host (`group_id IS NULL AND host_id = p_user_id`) OR `has_group_role(group_id, p_user_id, ARRAY['OWNER', 'ADMIN']::public.group_role[])`.
- Extend RLS on `events`, `ticket_tiers`, `tickets`, `gate_passes`, `event_scanners`, `ticket_audit_logs`:
  - `events`: active group members (`OWNER | ADMIN | STAFF | MEMBER`) can `SELECT` `GROUP_ONLY` events; group `OWNER`/`ADMIN` can `INSERT`/`UPDATE`/`DELETE` group events.
  - `tickets`: `SELECT` allowed for `user_id = (select auth.uid())` OR `can_manage_event(event_id, (select auth.uid()))`. **`STAFF` and `MEMBER` remain explicitly denied direct `SELECT` on `tickets`.**
- Atomic Group RPCs:
  - `create_group_with_owner(...)` — atomically creates group + initial `OWNER` membership.
  - `join_group_by_code(p_join_code text)` — locks non-archived group row (`FOR UPDATE`), checks `max_members`, inserts directly into `group_members` if `INSTANT` or into `group_join_requests` (`PENDING`) if `APPROVAL_REQUIRED`.
  - `approve_group_join_request(p_request_id uuid)` — verifies caller is `OWNER`/`ADMIN` on non-archived group, locks group (`FOR UPDATE`), enforces `max_members`, inserts `MEMBER`, marks request `APPROVED`.
  - `accept_group_invite(p_invite_id uuid)` — verifies caller matches `target_user_id` (or verified `target_email_normalized`), checks `status = 'PENDING' AND admin_approved_at IS NOT NULL AND expires_at > now()`, locks non-archived group (`FOR UPDATE`), enforces `max_members`, inserts `group_members` with `invited_role`, and marks invite `APPROVED`.
  - `close_or_archive_group(p_group_id uuid)` — verifies caller is `OWNER`; locks group (`FOR UPDATE`); hard-deletes if `0` events reference `group_id`, else sets `archived_at = now()` and returns `{ mode: 'ARCHIVED' | 'DELETED' }`.
  - `transfer_group_ownership(p_group_id uuid, p_new_owner_id uuid)` — verifies caller is `OWNER`, atomically promotes target to `OWNER` and demotes caller to `ADMIN`.
  - `leave_or_remove_group_member(p_group_id uuid, p_target_user_id uuid)` — blocks leaving/removing the **sole `OWNER`** (`SOLE_OWNER_CANNOT_LEAVE`), enforces `ADMIN` cannot remove `OWNER` or other `ADMIN`s.
  - Extend `link_verified_guest_tickets()` (or companion `link_verified_group_invites()`) so verified signup OTP also attaches `target_user_id = auth.uid()` on pending `group_invites` matching `target_email_normalized`.
- Update `reserve_ticket_seat(...)` to check `IF v_event.visibility = 'GROUP_ONLY'` then require `p_user_id IS NOT NULL AND has_group_role(v_event.group_id, p_user_id, ARRAY['OWNER','ADMIN','STAFF','MEMBER'])` (else return `GROUP_MEMBERS_ONLY`).
- Update `admin_manual_checkin` & `admin_undo_checkin` to authorize via `can_manage_event(event_id, p_actor_user_id)` instead of `host_id` only.
- Update `get_public_profile` (populate non-archived `groups` when `show_groups_joined = true`, keep `hosted_events` scoped strictly to `events.group_id IS NULL`) and `search_public_directory` (include non-archived `groups` matching name/slug).

### 4.3 Migration 2C — `YYYYMMDD000003_phase2c_ph_ewallets_retention.sql`

**New Enum & Tables (All RLS Enabled in Same Migration):**
- `CREATE TYPE public.payout_provider AS ENUM ('GCASH', 'MAYA', 'MARIBANK', 'GOTYME', 'OTHER_EWALLET');`
- `ALTER TYPE public.ticket_audit_action ADD VALUE IF NOT EXISTS 'PAYMENT_PROOF_SUBMITTED';`
- `public.payout_channels`:
  - `id uuid PK`, `owner_user_id uuid NULL REFERENCES profiles(id) ON DELETE CASCADE`, `group_id uuid NULL REFERENCES groups(id) ON DELETE CASCADE`, `provider public.payout_provider NOT NULL`, `label text NOT NULL` (2–80), `account_name text NOT NULL` (2–120), `account_number text NOT NULL` (4–40), `qr_image_url text NOT NULL`, `is_active boolean NOT NULL DEFAULT true`, `created_by uuid REFERENCES profiles(id)`, `created_at`, `updated_at`.
  - `CHECK ((owner_user_id IS NULL) <> (group_id IS NULL))` (strictly either Solo Host OR Group scoped).
- `public.payout_audit_logs` (immutable append-only):
  - `id uuid PK`, `payout_channel_id uuid NULL REFERENCES payout_channels(id) ON DELETE SET NULL`, `owner_user_id uuid NULL`, `group_id uuid NULL`, `actor_user_id uuid NOT NULL REFERENCES profiles(id)`, `action text NOT NULL CHECK (action IN ('CREATED', 'UPDATED', 'DEACTIVATED', 'REACTIVATED'))`, `previous_snapshot jsonb NULL`, `new_snapshot jsonb NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
- `ALTER TABLE public.tickets`:
  - `ADD COLUMN payout_channel_id uuid NULL REFERENCES public.payout_channels(id) ON DELETE SET NULL`
  - `ADD COLUMN payment_proof_uploaded_at timestamptz NULL`
  - `ADD COLUMN payment_proof_purged_at timestamptz NULL`
  - `ADD COLUMN expected_amount_centavos integer NOT NULL DEFAULT 0 CHECK (expected_amount_centavos >= 0)` *(snapshot of `ticket_tiers.price_centavos` at reservation time so later tier price edits never break side-by-side receipt verification!)*

**RLS on `payout_channels` & `payout_audit_logs`:**
- `payout_channels`:
  - `SELECT`: Solo owner (`owner_user_id = (select auth.uid())`) OR group `OWNER`/`ADMIN`; attendees receive active payout channel display details strictly via server-rendered checkout/status/wallet views (never raw bulk table dump).
  - `INSERT`/`UPDATE`/`DELETE`: **STRICTLY** Solo owner (`group_id IS NULL AND owner_user_id = (select auth.uid())`) OR Group `OWNER` (`has_group_role(group_id, (select auth.uid()), ARRAY['OWNER']::public.group_role[])`). **`ADMIN` is denied by RLS and API.**
- `payout_audit_logs`:
  - `SELECT`: Solo owner OR Group `OWNER` only. No client `INSERT`/`UPDATE`/`DELETE` (written server-side/RPC only).

**Atomic E-Wallet RPCs (`SET search_path = public, pg_temp`):**
1. Update `public.reserve_ticket_seat(...)`:
   - When `v_tier.price_centavos > 0`: sets `status = 'PENDING_PAYMENT'`, `payment_method = 'EWALLET'`, `expected_amount_centavos = v_tier.price_centavos`, `hold_expires_at = now() + make_interval(mins => v_event.seat_hold_minutes)`, `qr_version = NULL`.
2. `public.submit_payment_proof(p_ticket_id uuid, p_payout_channel_id uuid, p_payment_ref_raw text, p_proof_path text, p_actor_user_id uuid DEFAULT NULL) RETURNS jsonb`:
   - Locks ticket row (`FOR UPDATE`), runs `expire_stale_ticket_holds(v_ticket.event_id)`.
   - Re-reads status; if `EXPIRED` or `hold_expires_at <= now()`, marks `EXPIRED` and returns `HOLD_EXPIRED`.
   - Requires `status = 'PENDING_PAYMENT'` (else returns `INVALID_STATUS`).
   - Normalizes reference: `v_ref_norm := upper(regexp_replace(p_payment_ref_raw, '[^A-Za-z0-9]', '', 'g'))` (must be 4–64 chars).
   - Catches `unique_violation` on `uniq_tickets_payment_ref_per_event` and returns `DUPLICATE_REFERENCE`.
   - Updates ticket: `status = 'PENDING_VERIFICATION'`, `payment_ref_normalized = v_ref_norm`, `payment_proof_path = p_proof_path`, `payout_channel_id = p_payout_channel_id`, `payment_proof_uploaded_at = now()`, `hold_expires_at = NULL`, `updated_at = now()`.
   - Inserts `PAYMENT_PROOF_SUBMITTED` row into `ticket_audit_logs`.
   - Returns `{ outcome: 'SUBMITTED', ticket_id, status: 'PENDING_VERIFICATION' }`.

---

## 5. Key API Endpoints & Auth Contracts

| Slice | Endpoint | Auth | Behavior |
| --- | --- | --- | --- |
| **2A** | `POST /api/auth/verify-otp` | Public (rate-limited) | Verifies 6-digit signup OTP (`verifyOtp`), invokes `link_verified_guest_tickets()`, optionally applies invite code (2B) |
| **2A** | `PATCH /api/profile` | Authenticated | Updates `full_name`, unique `username`, `show_events_attended`, `show_groups_joined` |
| **2A** | `POST /api/uploads/image` | Authenticated | Validates `kind` (`avatar \| group_avatar \| event_banner \| payout_qr`), enforces magic bytes + no SVG + size cap + EXIF strip via `sharp`, uploads to `public-media`, returns public URL |
| **2A** | `GET /api/wallet/tickets` | Authenticated | Returns signed-in user's Upcoming & Past tickets (minting `v1` QR strictly for `ISSUED` non-cancelled/non-completed tickets) |
| **2A** | `GET /api/search?q=...` | Public | Calls `search_public_directory` (Events + Organizers in 2A; + Groups in 2B) |
| **2B** | `POST /api/groups`, `PATCH/DELETE /api/groups/[groupId]` | Authenticated / `OWNER` (`PATCH` & smart delete/archive `OWNER`-only) | Group CRUD, `join_mode`, `max_members`, rotate `join_code`, hard-delete (0 events) or soft-archive (`archived_at`) |
| **2B** | `POST /api/groups/join` | Authenticated | Joins via `join_code` (`INSTANT` or `PENDING` approval) on non-archived groups |
| **2B** | `POST /api/groups/[groupId]/invites` | `OWNER` / `ADMIN` (`STAFF`/`MEMBER` only) / `MEMBER` (referrals -> `admin_approved_at IS NULL`) | Direct `@username`/email invites (neutral anti-enumeration response + invite email for unregistered addresses) & member referrals |
| **2B** | `POST /api/groups/[groupId]/invites/[inviteId]/approve\|reject` | `OWNER` / `ADMIN` | Approves (`admin_approved_at = now()`, surfacing invite in target user's inbox) or rejects a member referral |
| **2B** | `GET /api/groups/invites/mine`, `POST /api/groups/invites/[inviteId]/accept\|decline` | Authenticated (target user) | Lists user's admin-approved pending invites and lets them consent-accept (atomic `max_members` check) or decline |
| **2B** | `POST /api/groups/[groupId]/requests/[reqId]/approve\|reject` | `OWNER` / `ADMIN` | Approves (atomic `max_members` check) or rejects self-initiated pending join requests |
| **2B** | `PATCH/DELETE /api/groups/[groupId]/members/[userId]` | `OWNER` (all roles) / `ADMIN` (`STAFF`/`MEMBER` only) | Role changes, member removal, leave group (sole-`OWNER` guardrail), and `POST .../transfer-ownership` (`OWNER` only) |
| **2B** | `POST/DELETE /api/events/[eventId]/scanners` | Event Manager (`host` / `OWNER` / `ADMIN`) | Add/revoke `@username` account-based scanners in `event_scanners` |
| **2C** | `GET/POST/PATCH/DELETE /api/payout-channels` | Solo Host or Group `OWNER` **ONLY** | CRUD payout channels + mandatory `payout_audit_logs` entry |
| **2C** | `POST /api/tickets/payment-proof` | Signed-in ticket owner **OR** valid `/tickets/status/[token]` | `sharp` upload to **private** `payment-proofs` bucket + atomic `submit_payment_proof` RPC (cleans up Storage object on RPC failure) |
| **2C** | `GET /api/tickets/[ticketId]/payment-proof-url` | Solo Host or Group `OWNER`/`ADMIN` | Returns 5-minute Signed URL (`createSignedUrl(path, 300)`) + `expectedAmountCentavos` + `paymentRefNormalized` |
| **2C** | `POST /api/tickets/[ticketId]/approve` | Solo Host or Group `OWNER`/`ADMIN` | Extended to transition **both** `PENDING_APPROVAL` and `PENDING_VERIFICATION` → `ISSUED`, mint `v1` QR, and email inline CID QR |
| **2C** | `POST /api/cron/purge-payment-proofs` | `CRON_SECRET` (`timingSafeEqual`) | Purges `payment-proofs` Storage objects 30–60 days (default 45) after event completion/cancellation |

---

## 6. UI Routes, Visual Consistency & Seeded Local Demo Links

All new UI inherits EnRow's established visual system (`Plus Jakarta Sans` + `JetBrains Mono` `tabular-nums`, `#F8FAFC`/`#FFFFFF`/`#1D4ED8`/`#090D16` tokens, `.enrow-pressable`, touch-gated hover, `@starting-style` dialogs, WCAG AA, `360px+` mobile-first, explicit `Asia/Manila` timestamps).

### New Routes
- **2A:** `/verify-otp`, `/wallet`, `/wallet/tickets/[ticketId]`, `/u/[username]`, `/settings/profile`, `/search`
- **2B:** `/dashboard/groups` (includes **Pending Invites** inbox), `/dashboard/groups/new`, `/dashboard/groups/[groupId]` (Overview, Members & Roles, Join Requests & Referrals, Events), `/groups/[slug]` (public group page), `/groups/join/[joinCode]`
- **2C:** `/dashboard/payouts` (solo host payout channels + audit log), `/dashboard/groups/[groupId]/payouts` (`OWNER`-only payout channels + audit log), payment proof upload panel on `/wallet/tickets/[ticketId]` and `/tickets/status/[token]`, and Expected-Price Side-by-Side verification drawer inside `/dashboard/events/[eventId]/attendees`

### Deterministic Fictional Local Demo Seed (`supabase/seed.sql` — RA 10173 Compliant)
Each PR extends `supabase/seed.sql` with idempotent (`ON CONFLICT DO NOTHING`) fictional demo data and documents the direct links:
- **2A Demo Accounts & Links:**
  - Organizer: `organizer@example.com` / `EnRowLocalDevPass2026!` (`@alex_rivera`) → `/u/alex_rivera`
  - Sample Attendee: `attendee@example.com` / `EnRowLocalDevPass2026!` (`@maria_santos`) with pre-seeded upcoming & past tickets → `/wallet`
  - Search: `/search?q=campus`
- **2B Demo Group & Links:**
  - Group: **Sample CS Student Council** (`/groups/sample-cs-council`, Join Code `GRP-DEMO-2026`, `OWNER`: `@alex_rivera`, `ADMIN`: `officer@example.com` / `EnRowLocalDevPass2026!`, `STAFF`: `staff@example.com` / `EnRowLocalDevPass2026!`)
  - Group-Hosted & `GROUP_ONLY` sample events linked from `/groups/sample-cs-council`
- **2C Demo Paid E-Wallet Event:**
  - Mock GCash payout channel (`Sample CS Council — 0917 000 0000`, generated placeholder QR image) attached to **Metro Campus Tech Summit — Paid Workshop** (`/e/campus-paid-workshop-2026`, `₱250.00` tier, 20-min hold) + one seeded `PENDING_VERIFICATION` ticket ready to inspect in `/dashboard/events/.../attendees`

---

## 7. Decisions Left to the Builder

- Exact image resize bounds inside `sharp` (e.g., `512×512` cover for avatars, `1600×900` inside for banners, `1000×1000` inside for payout QRs, `1600×1600` inside for payment proofs).
- Exact local mock QR PNG generation helper for the seeded 2C payout channel.
- Specific breached-password denylist library/list size for offline local checks (paired with `minimum_password_length = 12` and Supabase Cloud HIBP documentation).
- Pagination page size on `/search`, `/wallet`, and group member lists (default 20–25 per page).

---

## 8. Verification & Security Test Matrix (Per PR)

Every PR (`2A`, `2B`, `2C`) must pass `npm test`, `npm run test:integration`, `npm run typecheck`, `npm run lint`, `npm run build`, `npx supabase db reset`, `npx supabase db lint --local --schema public`, and Docker Gitleaks (`0` leaks), plus dedicated security/concurrency tests:
- **2A:** `sharp` rejects `image/svg+xml` and disguised `.svg`-as-`.png`, strips EXIF/GPS, enforces size limits; `link_verified_guest_tickets` rejects unconfirmed accounts and links only matching normalized emails; `/u/[username]` and `/search` never expose `email` or private attended/group lists.
- **2B:** RLS & API tests proving `ADMIN` cannot transfer ownership or delete group, sole `OWNER` cannot leave, `STAFF` cannot `SELECT` `public.tickets`, `GROUP_ONLY` events block non-members in both RLS and `reserve_ticket_seat`, and `max_members` holds under concurrent joins.
- **2C:** RLS & API tests proving `ADMIN` cannot edit `payout_channels`, every `OWNER` payout edit writes `payout_audit_logs`, private `payment-proofs` bucket rejects unauthenticated HTTP fetches, normalized duplicate reference numbers (`GC-123 456` vs `gc123456`) return `409 DUPLICATE_REFERENCE`, expired holds reject proof upload and release seats, Expected Price displays `expected_amount_centavos` even if tier price changes later, and `/api/cron/purge-payment-proofs` removes expired receipts cleanly.
