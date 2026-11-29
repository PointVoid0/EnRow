# EnRow Phase 1 — Core Ticketing & Anti-Cloning MVP Design Specification

**Date:** 2026-11-29  
**Version:** `v3.1` (Phase 1 Web-First MVP)  
**Target Platform:** Web-First Responsive App (`360px+` mobile gate & attendee views; future Android/Windows wrappers deferred)  
**Locked Stack:** Next.js (App Router, React 19, TypeScript strict), Tailwind CSS v4, Supabase (PostgreSQL, Auth, RLS, `pg_cron`), Resend + React Email, Zod, `qrcode`, `html5-qrcode`, Leaflet + OpenStreetMap / Nominatim, Vitest

---

## 1. Intent & Why

Student organizations, university clubs, solo hosts, and local event teams in the Philippines frequently rely on Google Forms, spreadsheets, and raw-email QR scripts that break under concurrent signups, leak personal data, and fail completely against cloned QR screenshots at the gate.

**EnRow — Verified Event Ticketing & Fast Check-In** solves this with a fast, hardened web-first platform that pairs frictionless guest registration with **versioned, event-bound HMAC-SHA256 QR tickets**, **concurrency-safe PostgreSQL seat reservations**, **asynchronous inline-CID ticket emails**, and a **role-protected mobile browser check-in scanner** targeting `< 500 ms` response time on cellular data—built strictly under **Philippine Data Privacy Act of 2012 (RA 10173)** hygiene.

This Phase 1 specification is designed for a **solo full-stack developer**: it ships the complete end-to-end Core Ticketing & Anti-Cloning MVP first, while laying a clean, Phase-2-ready PostgreSQL schema so Organizer Groups, Manual PH E-Wallets (GCash/Maya/MariBank/GoTyme), Cash On-Site payments, and User Profiles drop in later with **zero database rewrites**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (Phase 1 Deliverables)
1. **Minimal Organizer Authentication:** Normal email + password `/login`, `/signup`, `/auth/confirm`, and `/forgot-password` powered by Supabase Auth + minimal `profiles` table (`id`, `full_name`, `email`). Attendees remain **100% guest-friendly** (zero account required to claim a ticket).
2. **Event Lifecycle State Machine:** `DRAFT -> PUBLISHED | CANCELLED`, `PUBLISHED -> REGISTRATION_CLOSED | COMPLETED | CANCELLED`, `REGISTRATION_CLOSED -> PUBLISHED | COMPLETED | CANCELLED` (`COMPLETED` and `CANCELLED` are terminal), multiple **Ticket Tiers** (`ticket_tiers`), text venue + free **Leaflet / OpenStreetMap** map pin, UTC timestamp storage (`end > start`) with explicit `Asia/Manila` display, and batched attendee email notifications when a `PUBLISHED` or `REGISTRATION_CLOSED` event is rescheduled or cancelled.
3. **Frictionless Guest Checkout & Concurrency-Safe Capacity:** Minimal PII (Full Name, Email, Organization/Affiliation, Contact Number, Ticket Tier, explicit **RA 10173** consent checkbox—no `Address`), atomic seat capacity enforcement (both event-wide and per-tier, allowed while `events.status = 'PUBLISHED' AND now() < events.ends_at`), and database-ready **15–30 minute seat-hold TTL** (`PENDING_PAYMENT -> EXPIRED`). Phase 1 UI exposes **Free / Auto-Approved** and **Host Approval-Required** (`PENDING_APPROVAL -> ISSUED | REJECTED`) flows.
4. **Strict Anti-Email Enumeration & Self-Service Recovery:** Both brand-new (`CREATED`) and duplicate (`DUPLICATE_EMAIL`) submissions on `POST /api/events/[eventId]/register` return the **exact same neutral *"Check your email"* UI response**—never exposing a status token or QR over HTTP on registration. Confirmation links (7-day TTL) and rate-limited Ticket Recovery links (30-min TTL) are delivered strictly via email. A dedicated *"Lost your ticket? Resend link"* control (`POST /api/events/[eventId]/recover`) works even after registration closes or sells out.
5. **Versioned Event-Bound Cryptographic QR:** Server-only HMAC-SHA256 payload `v1.<event_id>.<ticket_id>.<hmac_sig>` minted **strictly after** a ticket reaches `ISSUED`, emailed as an **inline CID PNG attachment** (never Gmail-stripped `data:image/png;base64`) and viewable via the emailed `/tickets/status/[token]` web fallback link.
6. **Role-Protected Mobile Web Check-In Scanner (`< 500 ms` Target):** In-browser camera scanner (`html5-qrcode`) usable by the logged-in event host or volunteers unlocked via a **Revocable, Time-Bound Gate Pass (Shareable Link + 6-Digit PIN)** stored hashed in Postgres and bound to an `HttpOnly` single-event session cookie. Enforces Anti-BOLA, constant-time HMAC verification, `ticket.event_id === active_event_id`, event check-in status gating (`PUBLISHED` or `REGISTRATION_CLOSED`), and atomic single-winner `ISSUED -> CHECKED_IN` updates with 3-state **Green / Yellow / Red** visual + audio feedback. For cracked/dim phone screens, volunteers can also check in by entering the attendee's exact fallback **`ticket_code`** (`ENR-XXXX-XXXX`), while name-only Manual Override remains strictly **Event Host only**.
7. **Admin Gate-Day Recovery Controls:** Fast attendee search (Name / Email / Ticket Code), approval queue (`Approve` / `Reject`), one-click **Resend Ticket**, audited **Manual Check-In Override** (host-only), audited **Admin Undo Check-In** (`ticket_audit_logs`), **Revoke Ticket**, live capacity/check-in counters, and CSV attendance export (formula-injection hardened).

### Non-Goals (Deferred to Phase 2 — Schema-Ready Only in Phase 1)
- Manual PH E-Wallet payout QR setup, private receipt screenshot upload UI (`sharp` MIME/EXIF pipeline), and Expected-Price Approval Queue UI *(Phase 1 creates `payment_method`, `payment_ref_normalized`, `payment_proof_path`, `price_centavos`, and `PENDING_PAYMENT`/`PENDING_VERIFICATION` states so Phase 2 requires zero table rewrites)*.
- **Cash On-Site** event-day collection UI *(supported in Phase 2 via `payment_method = 'CASH_ONSITE'` + host approval + single-click staff "Collect Cash & Check In")*.
- Full user accounts (`@username`, display avatars, 6-digit signup OTP, retroactive guest ticket linking, privacy-first public profiles), **Organizer Groups** workspaces/RBAC, **Home Ticket Wallet**, and **Global Discovery Search**.
- Account-based `@username` scanner invite UI *(Phase 1 creates the `event_scanners` table and checks it inside check-in auth; UI arrives in Phase 2)*.

### Strict Anti-Goals (Phase 3 / Permanently Rejected)
- Automated payment gateway webhooks (PayMongo / Xendit).
- Offline-first IndexedDB / PWA gate synchronization.
- Social networking features (followers, comments, activity feeds).
- Apple/Google Wallet `.pkpass` exports and multi-day session tracking.
- Allowing non-`Owner` roles (e.g., an ad-hoc "Financer" or `Admin`) to edit payout accounts in Phase 2—payout channel edits remain strictly Solo Host / Group `Owner` only.

---

## 3. Hard Constraints (`v3.1` Security & Engineering Invariants)

1. **Strict `server-only` Secret Boundary:** `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_V1`, `TICKET_HMAC_SECRET_PREV`, `GATE_SESSION_SECRET`, and `RESEND_API_KEY` must live strictly inside `src/lib/server/` modules importing `'server-only'`. Only `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` may reach the browser bundle.
2. **Default-Deny Postgres RLS:** Every table in `public` enables Row-Level Security in its creating migration. Anonymous browser clients (`anon`) must **never** query `tickets`, `gate_passes`, `ticket_audit_logs`, or `ticket_recovery_tokens` directly.
3. **Strict QR Minting Gate:** Signed `v1.<event_id>.<ticket_id>.<hmac_sig>` strings may **never** be generated, returned, or emailed for `PENDING_PAYMENT`, `PENDING_VERIFICATION`, `PENDING_APPROVAL`, `EXPIRED`, `REJECTED`, or `REVOKED` tickets.
4. **Anti-BOLA & Atomic Single-Winner Check-In:** Every check-in verifies (a) caller authorization for `active_event_id`, (b) constant-time HMAC validity + `payload.event_id === active_event_id`, and (c) atomic `UPDATE ... WHERE id = $1 AND event_id = $2 AND status = 'ISSUED'`.
5. **Email Compatibility:** Ticket emails embed QR images exclusively via **inline CID PNG attachment** (`contentId: 'ticket-qr'`)—never Base64 `data:image/png` URIs.
6. **Timezones & Privacy (RA 10173):** All database timestamps are UTC `timestamptz`; all UI and email displays format explicitly in the event timezone (default `Asia/Manila`). All tests, seeds, and screenshots use strictly fictional names, `@example.com` emails, and synthetic contact numbers.
7. **Zero Unvalidated Input:** All Route Handler bodies, query params, and env configs are validated at the boundary with **Zod** (`"strict": true` TypeScript; zero unvalidated `any`).

---

## 4. Architecture Approaches Considered & Decision

### Approach 1 (Selected): Next.js Server Modules + Atomic Supabase SQL RPCs + Inline Non-Blocking Email
- **Concurrency in Supabase Postgres RPCs:** Three hardened `SECURITY DEFINER` SQL functions (`reserve_ticket_seat`, `checkin_ticket_atomic`, `expire_stale_ticket_holds`) handle row-level locking (`FOR UPDATE`), capacity checks, duplicate-email detection, and single-winner `ISSUED -> CHECKED_IN` transitions in a single database round-trip (`< 500 ms` mobile target).
- **Dual Seat-Hold Expiration:** `pg_cron` runs `expire_stale_ticket_holds()` every minute in production, *and* `reserve_ticket_seat()` invokes lazy expiry right before counting seats—ensuring exact seat inventory even in local Docker environments without active cron triggers.
- **AppSec & Email in Next.js (`src/lib/server/`):** Server-only Node.js modules handle HMAC-SHA256 signing (`crypto.timingSafeEqual`), `HttpOnly` Gate Pass cookies, and non-blocking Resend CID email dispatch via Next.js `after()` (decoupled from DB writes, tracked via `email_status` with one-click Admin Resend).
- **Trade-offs:** Single TypeScript runtime, zero extra servers/queues to operate solo, fast deterministic Vitest testing. Bulk reschedule/cancel emails execute in throttled batches (well-suited for 20–500 attendee local/campus events; cleanly upgradeable to a queue worker if events scale into thousands).

### Approach 2 (Rejected): Split Runtime — Next.js + Supabase Edge Functions (Deno) + `pgmq` Queue
- Moves email dispatch, bulk notifications, and/or signing into separate Deno Edge Functions consuming a Postgres queue.
- **Why Rejected:** Splits a solo codebase across two JavaScript runtimes (Node.js + Deno), duplicates Zod schemas and crypto code, adds Edge Function cold-start risk to gate flows, and slows down local iteration for a scale tier (thousands of simultaneous blasts) not needed in Phase 1.

---

## 5. PostgreSQL / Supabase Data Model, RPCs & RLS

All migrations live append-only in `supabase/migrations/` and follow Supabase Postgres best practices (`timestamptz`, `uuid` PKs, indexed FKs, partial unique indexes, `(select auth.uid())` RLS initPlan caching, explicit `TO authenticated` / `TO anon` clauses, and pinned `SET search_path = public, pg_temp`).

### 5.1 Entity Relationship Overview

```text
auth.users (Supabase Auth)
   │ 1:1 (trigger on insert)
   ▼
profiles ──< events ──< ticket_tiers
               │  │          │
               │  │          ▼
               │  └──────< tickets ──< ticket_audit_logs
               │              │
               │              └──< ticket_recovery_tokens
               ├──< gate_passes
               └──< event_scanners (Phase 2 UI, enforced in Phase 1 auth)
```

### 5.2 Enum Types

- `event_status`: `'DRAFT'`, `'PUBLISHED'`, `'REGISTRATION_CLOSED'`, `'COMPLETED'`, `'CANCELLED'`
- `event_visibility`: `'PUBLIC'`, `'UNLISTED'`, `'GROUP_ONLY'` *(Phase 1 UI exposes `PUBLIC` and `UNLISTED`)*
- `ticket_status`: `'PENDING_PAYMENT'`, `'PENDING_VERIFICATION'`, `'PENDING_APPROVAL'`, `'ISSUED'`, `'CHECKED_IN'`, `'EXPIRED'`, `'REJECTED'`, `'REVOKED'`
- `payment_method`: `'FREE'`, `'EWALLET'`, `'CASH_ONSITE'` *(Phase 1 UI uses `'FREE'`)*
- `email_delivery_status`: `'PENDING'`, `'SENT'`, `'FAILED'`
- `ticket_audit_action`: `'APPROVED'`, `'REJECTED'`, `'CHECKED_IN'`, `'MANUAL_CHECKIN'`, `'UNDO_CHECKIN'`, `'REVOKED'`, `'EMAIL_RESENT'`, `'RECOVERY_REQUESTED'`

### 5.3 Core Tables & Constraints

1. **`public.profiles`**
   - `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `full_name text NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 120)`
   - `email text NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `updated_at timestamptz NOT NULL DEFAULT now()`
   - *Trigger:* `handle_new_user()` `AFTER INSERT ON auth.users` auto-inserts the `profiles` row from `raw_user_meta_data->>'full_name'` and `email`.

2. **`public.events`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 80)`
   - `host_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT`
   - `group_id uuid NULL` *(Phase 2 FK to `groups`)*
   - `title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 140)`
   - `description text NOT NULL DEFAULT ''`
   - `status public.event_status NOT NULL DEFAULT 'DRAFT'`
   - `visibility public.event_visibility NOT NULL DEFAULT 'PUBLIC'`
   - `requires_approval boolean NOT NULL DEFAULT false`
   - `max_capacity integer NULL CHECK (max_capacity IS NULL OR max_capacity > 0)` *(`NULL` = unlimited)*
   - `seat_hold_minutes integer NOT NULL DEFAULT 20 CHECK (seat_hold_minutes BETWEEN 15 AND 30)`
   - `venue_name text NOT NULL CHECK (char_length(trim(venue_name)) >= 2)`
   - `venue_address text NOT NULL DEFAULT ''`
   - `venue_lat double precision NULL CHECK (venue_lat IS NULL OR venue_lat BETWEEN -90 AND 90)`
   - `venue_lng double precision NULL CHECK (venue_lng IS NULL OR venue_lng BETWEEN -180 AND 180)`
   - `timezone text NOT NULL DEFAULT 'Asia/Manila'`
   - `starts_at timestamptz NOT NULL`
   - `ends_at timestamptz NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `updated_at timestamptz NOT NULL DEFAULT now()`
   - *Constraints:* `CHECK (ends_at > starts_at)`, `CHECK ((venue_lat IS NULL) = (venue_lng IS NULL))`.
   - *Indexes:* `idx_events_host_id (host_id)`, `idx_events_status_starts_at (status, starts_at)`.

3. **`public.ticket_tiers`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80)`
   - `description text NOT NULL DEFAULT ''`
   - `price_centavos integer NOT NULL DEFAULT 0 CHECK (price_centavos >= 0)` *(Phase 1 UI enforces `0`)*
   - `max_capacity integer NULL CHECK (max_capacity IS NULL OR max_capacity > 0)`
   - `sort_order integer NOT NULL DEFAULT 0`
   - `is_active boolean NOT NULL DEFAULT true`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - *Indexes:* `idx_ticket_tiers_event_id (event_id, sort_order)`.

4. **`public.tickets`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `ticket_code text NOT NULL UNIQUE` *(human-readable fallback, e.g. `ENR-8F3K-29QW`, generated from unambiguous Crockford/alphanumeric charset)*
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT`
   - `tier_id uuid NOT NULL REFERENCES public.ticket_tiers(id) ON DELETE RESTRICT`
   - `user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL` *(optional in Phase 1; populated on Phase 2 retroactive linking)*
   - `attendee_name text NOT NULL CHECK (char_length(trim(attendee_name)) BETWEEN 2 AND 120)`
   - `attendee_email text NOT NULL`
   - `attendee_email_normalized text NOT NULL GENERATED ALWAYS AS (lower(btrim(attendee_email))) STORED`
   - `attendee_org text NOT NULL DEFAULT ''`
   - `attendee_phone text NOT NULL CHECK (char_length(btrim(attendee_phone)) BETWEEN 7 AND 30)`
   - `ra10173_consent_at timestamptz NOT NULL`
   - `status public.ticket_status NOT NULL`
   - `payment_method public.payment_method NOT NULL DEFAULT 'FREE'`
   - `payment_ref_normalized text NULL` *(Phase 2)*
   - `payment_proof_path text NULL` *(Phase 2 private storage path)*
   - `hold_expires_at timestamptz NULL`
   - `qr_version smallint NULL CHECK (qr_version IS NULL OR qr_version > 0)` *(must be `NULL` unless `status IN ('ISSUED', 'CHECKED_IN')` or previously issued before revocation)*
   - `email_status public.email_delivery_status NOT NULL DEFAULT 'PENDING'`
   - `email_error text NULL`
   - `email_sent_at timestamptz NULL`
   - `approved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `approved_at timestamptz NULL`
   - `checked_in_at timestamptz NULL`
   - `checked_in_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `checked_in_by_label text NULL`
   - `rejection_reason text NULL`
   - `revocation_reason text NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `updated_at timestamptz NOT NULL DEFAULT now()`
   - *Critical Indexes:*
     - `uniq_tickets_active_email_per_event` **UNIQUE** `(event_id, attendee_email_normalized) WHERE status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')`
     - `uniq_tickets_payment_ref_per_event` **UNIQUE** `(event_id, payment_ref_normalized) WHERE payment_ref_normalized IS NOT NULL AND status NOT IN ('EXPIRED', 'REJECTED')`
     - `idx_tickets_event_status` `(event_id, status)`
     - `idx_tickets_tier_active` `(tier_id) WHERE status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')`
     - `idx_tickets_hold_expires` `(hold_expires_at) WHERE status = 'PENDING_PAYMENT'`
     - `idx_tickets_user_id` `(user_id) WHERE user_id IS NOT NULL`

5. **`public.gate_passes`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT`
   - `label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 2 AND 80)` *(e.g. "Main Entrance")*
   - `pass_token_hash text NOT NULL UNIQUE` *(SHA-256 hex of the URL pass token)*
   - `pin_hash text NOT NULL` *(salted `crypto.scryptSync` hash of the 6-digit Gate PIN)*
   - `valid_from timestamptz NOT NULL`
   - `valid_until timestamptz NOT NULL CHECK (valid_until > valid_from)`
   - `revoked_at timestamptz NULL`
   - `failed_attempts integer NOT NULL DEFAULT 0`
   - `locked_until timestamptz NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - *Indexes:* `idx_gate_passes_event_id (event_id)`.

6. **`public.event_scanners`** *(Phase-2-ready user scanner grants, honored by check-in auth in Phase 1)*
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `granted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT`
   - `revoked_at timestamptz NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - *Constraints:* `UNIQUE (event_id, user_id)`.
   - *Indexes:* `idx_event_scanners_user_active (user_id, event_id) WHERE revoked_at IS NULL`.

7. **`public.ticket_audit_logs`** *(append-only immutable audit log; covers Manual Override, Undo Check-In, Approval, Revocation, Email Resends)*
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `ticket_id uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `action public.ticket_audit_action NOT NULL`
   - `actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `actor_label text NOT NULL`
   - `reason text NULL`
   - `metadata jsonb NOT NULL DEFAULT '{}'::jsonb`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - *Indexes:* `idx_ticket_audit_logs_ticket_id (ticket_id, created_at DESC)`, `idx_ticket_audit_logs_event_id (event_id, created_at DESC)`.

8. **`public.ticket_recovery_tokens`** *(supports time-bound confirmation links & anti-enumeration recovery links without exposing raw ticket UUIDs)*
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `ticket_id uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE`
   - `token_hash text NOT NULL UNIQUE` *(SHA-256 hex of opaque random token)*
   - `purpose text NOT NULL CHECK (purpose IN ('CONFIRMATION', 'RECOVERY'))`
   - `expires_at timestamptz NOT NULL` *(30 minutes for `RECOVERY`; 7 days for post-checkout `CONFIRMATION`)*
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - *Indexes:* `idx_ticket_recovery_ticket_created (ticket_id, created_at DESC)`.

### 5.4 Row-Level Security (RLS) Policy Matrix

Every table has `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`. All authenticated predicates use `(select auth.uid())` for Postgres initPlan caching:

| Table | `anon` | `authenticated` | Service Role (`server-only` Route Handlers / RPCs) |
|---|---|---|---|
| `profiles` | Deny | `SELECT`/`UPDATE` own row (`id = (select auth.uid())`) | Trigger insert / admin lookup |
| `events` | `SELECT` where `status IN ('PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED') AND visibility IN ('PUBLIC', 'UNLISTED')` | Same public read + full CRUD where `host_id = (select auth.uid())` | Same + lifecycle RPCs |
| `ticket_tiers` | `SELECT` active tiers for publicly viewable events | Public read + CRUD where parent `events.host_id = (select auth.uid())` | Capacity reservation RPC |
| `tickets` | **Deny all** *(guest checkout & status lookup run exclusively through validated server endpoints / RPCs)* | `SELECT` **only** where parent `events.host_id = (select auth.uid())` OR `user_id = (select auth.uid())` *(RA 10173 minimization: `event_scanners` are intentionally **denied** direct `SELECT` on `tickets` so scanners cannot query raw attendee emails/phones via PostgREST; all scanner reads go through `GET /api/events/[eventId]/scanner-lookup`)*. Mutations run through audited server endpoints/RPCs. | Atomic RPCs, scanner lookup & status token lookup |
| `gate_passes` | **Deny all** | `SELECT`/`INSERT`/`UPDATE` where parent `events.host_id = (select auth.uid())` | PIN verification & live revocation check |
| `event_scanners` | **Deny all** | `SELECT` own grants or parent event host; `INSERT`/`UPDATE` host only | Check-in authorization |
| `ticket_audit_logs` | **Deny all** | `SELECT` where parent `events.host_id = (select auth.uid())` *(no client UPDATE/DELETE — append-only)* | Append via RPCs / server handlers |
| `ticket_recovery_tokens` | **Deny all** | **Deny all** | Server-only token issuance & validation |

> **Active-Seat Occupancy Count for Public Pages:** Because `anon` cannot query `tickets`, a lightweight `SECURITY DEFINER` read function `get_event_availability(p_event_id uuid)` returns **only aggregate integers** per tier (`remaining_seats`, `is_sold_out`)—zero PII exposed.

### 5.5 Atomic `SECURITY DEFINER` SQL RPCs

Every RPC declares `LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp` and revokes `EXECUTE` from `PUBLIC` (granting only to `service_role` or `authenticated` as appropriate):

1. **`expire_stale_ticket_holds(p_event_id uuid DEFAULT NULL) RETURNS integer`**
   - Updates `tickets SET status = 'EXPIRED', updated_at = now() WHERE status = 'PENDING_PAYMENT' AND hold_expires_at <= now() AND (p_event_id IS NULL OR event_id = p_event_id)`.
   - Scheduled every 1 minute via `pg_cron` (when extension is available) AND invoked lazily inside `reserve_ticket_seat`.

2. **`reserve_ticket_seat(...) RETURNS jsonb`** *(called by `POST /api/events/[eventId]/register` via `service_role`)*
   - **Lock order (deadlock-free):**
     1. `SELECT ... FROM events WHERE id = p_event_id FOR UPDATE;`
     2. `SELECT ... FROM ticket_tiers WHERE id = p_tier_id AND event_id = p_event_id AND is_active = true FOR UPDATE;`
   - Runs `PERFORM public.expire_stale_ticket_holds(p_event_id);`.
   - Verifies `events.status = 'PUBLISHED' AND now() < events.ends_at` (permits walk-up registrations during an ongoing event, rejects signups once ended); otherwise returns `{ outcome: 'REGISTRATION_CLOSED' }`.
   - Checks active duplicate email (`attendee_email_normalized = lower(btrim(p_email))` and `status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')`): if found, returns `{ outcome: 'DUPLICATE_EMAIL', existing_ticket_id, existing_status }` so the server silently dispatches a rate-limited recovery email and returns the **exact same neutral *"Check your email"* response** to the browser (strict anti-enumeration).
   - Counts active seats (`status NOT IN ('EXPIRED', 'REJECTED', 'REVOKED')`) for both `events.max_capacity` and `ticket_tiers.max_capacity`; if either is full, returns `{ outcome: 'SOLD_OUT' }`.
   - Determines initial status:
     - If `tier.price_centavos > 0` (Phase 2): `'PENDING_PAYMENT'`, `hold_expires_at = now() + make_interval(mins => event.seat_hold_minutes)`, `qr_version = NULL`.
     - Else if `event.requires_approval`: `'PENDING_APPROVAL'`, `hold_expires_at = NULL`, `qr_version = NULL`.
     - Else (Free & Auto-Approved): `'ISSUED'`, `hold_expires_at = NULL`, `qr_version = 1`.
   - Inserts the ticket row with unique `ticket_code` and returns `{ outcome: 'CREATED', ticket_id, ticket_code, status }`.

3. **`checkin_ticket_atomic(p_event_id uuid, p_ticket_id uuid, p_actor_user_id uuid, p_actor_label text, p_method text DEFAULT 'qr_scan') RETURNS jsonb`**
   - First checks parent event status: `SELECT status FROM public.events WHERE id = p_event_id;`. If `status NOT IN ('PUBLISHED', 'REGISTRATION_CLOSED')` (e.g., `DRAFT`, `COMPLETED`, `CANCELLED`), immediately returns `{ state: 'RED', code: 'EVENT_NOT_OPEN_FOR_CHECKIN', event_status }`.
   - Executes single conditional update:
     ```sql
     UPDATE public.tickets
     SET status = 'CHECKED_IN',
         checked_in_at = now(),
         checked_in_by = p_actor_user_id,
         checked_in_by_label = p_actor_label,
         updated_at = now()
     WHERE id = p_ticket_id
       AND event_id = p_event_id
       AND status = 'ISSUED'
     RETURNING id, ticket_code, attendee_name, attendee_org, tier_id, checked_in_at;
     ```
   - **If 1 row updated:** Inserts `CHECKED_IN` row into `ticket_audit_logs` (recording `metadata: { method: p_method }`, e.g., `'qr_scan'` or `'ticket_code_fallback'`) and returns `{ state: 'GREEN', ticket: ... }`.
   - **If 0 rows updated:** Reads `tickets` by `id = p_ticket_id`:
     - Missing or `event_id <> p_event_id` → `{ state: 'RED', code: 'INVALID_OR_WRONG_EVENT' }`.
     - `status = 'CHECKED_IN'` → `{ state: 'YELLOW', code: 'ALREADY_CHECKED_IN', checked_in_at, checked_in_by_label, attendee_name, tier_name }`.
     - `status = 'REVOKED'` → `{ state: 'RED', code: 'REVOKED' }`.
     - Any other status (`PENDING_*`, `EXPIRED`, `REJECTED`) → `{ state: 'RED', code: 'NOT_ISSUED' }`.

4. **`admin_manual_checkin(...)` & `admin_undo_checkin(...)`**
   - Strictly verifies caller is `events.host_id` (or future Group Owner/Admin) and requires a non-empty `p_reason`.
   - `admin_manual_checkin`: Atomically transitions `ISSUED -> CHECKED_IN` and writes `MANUAL_CHECKIN` audit entry.
   - `admin_undo_checkin`: Atomically transitions `CHECKED_IN -> ISSUED`, clears `checked_in_at` / `checked_in_by` / `checked_in_by_label`, and writes immutable `UNDO_CHECKIN` entry to `ticket_audit_logs` storing previous check-in metadata in `metadata`.

---

## 6. Cryptography, Scanner Sessions & Rate Limiting (`src/lib/server/crypto/`)

### 6.1 Versioned Event-Bound HMAC QR Payload
- **Format:** `v1.<event_id>.<ticket_id>.<hmac_sig>`
- **Signing Input:** `v1.${eventId}.${ticketId}`
- **Signature:** `crypto.createHmac('sha256', secret).update(signingInput).digest('base64url')` (43 chars; scannable at low QR density even on dim screens).
- **Verification:**
  1. Parse strictly into 4 dot-delimited parts (`version === 'v1'`, valid UUIDs for `eventId` and `ticketId`, valid base64url `sig`).
  2. Reject immediately if `payload.eventId !== activeEventId` (**Red: Wrong Event**).
  3. Recompute expected signature using `TICKET_HMAC_SECRET_V1` (and fall back to optional `TICKET_HMAC_SECRET_PREV` for zero-downtime key rotation) and compare via `crypto.timingSafeEqual` on equal-length `Buffer`s.
- **Minting Gate:** `mintSignedQrPayload(ticket)` throws if `ticket.status !== 'ISSUED' && ticket.status !== 'CHECKED_IN'`.

### 6.2 Revocable Time-Bound Gate Pass Flow
1. Host creates a Gate Pass (`POST /api/events/[eventId]/gate-passes`) specifying `label`, `valid_from`, and `valid_until` (defaults to `starts_at - 2h` through `ends_at + 2h`).
2. Server generates a 32-byte random `passToken` (URL-safe) and a cryptographically random 6-digit `pin` (`crypto.randomInt(100000, 1000000)`). Stores `SHA-256(passToken)` and salted `scrypt(pin)` in `gate_passes`, returning the shareable link (`/scan/<passToken>`) and 6-digit PIN **once** in the response.
3. Volunteer visits `/scan/<passToken>`, enters `volunteerLabel` (e.g., `"Gate 1 - Maria"`) and 6-digit `pin` → hits `POST /api/gate-passes/unlock`:
   - Rejects if pass is missing, revoked, outside `[valid_from, valid_until]`, or locked (`locked_until > now()`).
   - Verifies `pin` via constant-time `scrypt` comparison. On mismatch, increments `failed_attempts`; after **5 consecutive failures**, sets `locked_until = now() + interval '15 minutes'`.
   - On success, resets `failed_attempts = 0` and sets an **`HttpOnly`, `SameSite=Lax`, `Secure` (prod)** signed cookie `enrow_gate_session` containing `{ gatePassId, eventId, volunteerLabel, exp }` signed with `GATE_SESSION_SECRET`.
4. On every `POST /api/tickets/checkin` call (and volunteer attendee lookup):
   - Either caller has a valid Supabase Auth session authorized as `events.host_id` / active `event_scanners` row for `active_event_id`, **OR** a valid `enrow_gate_session` cookie whose `eventId === active_event_id` AND whose `gate_passes` DB row is still `revoked_at IS NULL AND now() BETWEEN valid_from AND valid_until`.
   - Revoking a Gate Pass sets `revoked_at = now()`, immediately blocking the volunteer's next scan.

### 6.3 Rate Limiting & Anti-Abuse
- **Duplicate Recovery Email Cooldown:** Before sending a recovery email for `(event_id, attendee_email_normalized)`, verify no `ticket_recovery_tokens` row with `purpose = 'RECOVERY'` was created for that ticket within the last **2 minutes** (DB-backed, works across serverless instances).
- **Public Registration Burst Guard:** Basic per-IP sliding-window guard (and honeypot field) on `POST /api/events/[eventId]/register` to deter automated seat-exhaustion bots.

---

## 7. Asynchronous Email & Lifecycle Notifications (`src/lib/server/email/`)

- **Transport Abstraction:**
  - Production / Staging: **Resend Node SDK** (`resend.emails.send`) with verified SPF/DKIM domain.
  - Local Dev (`EMAIL_TRANSPORT=smtp`): **Nodemailer** pointing directly to local Supabase Mailpit (`127.0.0.1:54325`, UI at `http://127.0.0.1:54324`) so developers visually inspect real inline-CID QR emails without hitting external quotas.
- **Inline CID QR Attachment:**
  - Generate PNG buffer server-side with `qrcode.toBuffer(signedPayload, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'M' })`.
  - Attach with `contentId: 'ticket-qr'` (`cid:ticket-qr`) and `disposition: 'inline'`. **Never** serialize `data:image/png;base64,...` into HTML.
- **Decoupled Non-Blocking Dispatch:**
  - Registration and Approval endpoints commit to Postgres first, return the HTTP response immediately, and run email dispatch inside Next.js `after()` (from `next/server`).
  - Email worker updates `tickets.email_status` (`SENT` + `email_sent_at`, or `FAILED` + `email_error`). Organizers see failed badges in the Attendee Dashboard and can trigger one-click **Resend Ticket**.
- **Lifecycle Bulk Notifications & Cancellation Behavior:**
  - When a `PUBLISHED` or `REGISTRATION_CLOSED` event transitions to `CANCELLED` (or when a `PUBLISHED` event updates `starts_at` / `venue_name`), `after()` dispatches notification emails in throttled batches of 20 to all attendees with `status IN ('ISSUED', 'PENDING_APPROVAL')`. Cancelling a `DRAFT` event triggers zero attendee emails.
  - Transitioning an event to `CANCELLED` preserves each ticket's historical `status` (`ISSUED`, `PENDING_APPROVAL`, etc.) for accurate records, while `/tickets/status/[token]` and `checkin_ticket_atomic` check the parent `events.status = 'CANCELLED'` to render an explicit **Event Cancelled** banner and block gate check-in (**Red**).
- **Phase 1 Email Templates (5 Templates Total):**
  1. **Ticket Issued** (inline CID QR + 7-day `/tickets/status/[token]` link + `ticket_code` + `Asia/Manila` schedule + OSM venue link).
  2. **Pending Approval Confirmation** (no QR; 7-day `/tickets/status/[token]` status link confirming seat reservation pending organizer review).
  3. **Registration Rejected** (optional organizer reason + notice that seat reservation was released).
  4. **Ticket Recovery / Resend Link** (30-minute `/tickets/status/[token]` recovery link dispatched on duplicate checkout or self-service recovery).
  5. **Event Rescheduled / Cancelled Notice** (updated `Asia/Manila` schedule/venue or cancellation announcement).
- **Required Email Metadata:** Event title, explicit timezone date/time (`Asia/Manila`, e.g., `Nov 29, 2026 · 2:00 PM – 5:00 PM PHT (Asia/Manila)`), venue name + OpenStreetMap link (`https://www.openstreetmap.org/?mlat=...&mlon=...#map=17/...`), ticket tier, and human-readable fallback `ticket_code` (when issued).

---

## 8. Routes & REST API Surface (Phase 1 Web)

### 8.1 App Router Pages
- `/` — Product landing & entry page (clear EnRow tagline, organizer sign-in / create-event CTA).
- `/login`, `/signup`, `/auth/confirm`, `/forgot-password` — Minimal organizer Email + Password authentication, email confirmation callback, and password recovery via Supabase Auth.
- `/e/[slug]` — Public event registration page:
  - When `PUBLISHED`: event header, `Asia/Manila` schedule, interactive read-only Leaflet venue map, live tier availability, Guest Checkout form (Full Name, Email, Organization, Contact Number, Tier selector, explicit **RA 10173** consent checkbox), and a **"Lost your ticket? Resend link"** recovery trigger.
  - When `REGISTRATION_CLOSED` or `SOLD_OUT`: hides checkout form, shows status badge, and **keeps the "Lost your ticket? Resend link" recovery trigger active** for event-day attendees.
  - When `CANCELLED`: renders a clear **"This event has been cancelled"** notice instead of a `404` and hides checkout.
  - Submitting registration (`CREATED` or `DUPLICATE_EMAIL`) transitions the page to the **exact same neutral confirmation state**: *"Check your email — we've sent your ticket confirmation or recovery link to that address."* (Strict Anti-Enumeration).
- `/tickets/status/[token]` — Emailed web fallback & Ticket Recovery page (reached via the 7-day confirmation link or 30-min recovery link in the attendee's email):
  - If parent `events.status === 'CANCELLED'`: displays **Event Cancelled** banner and hides QR.
  - Else if `ISSUED`: renders scannable QR code (`qrcode`), `ticket_code`, event details, and OSM map link.
  - Else if `PENDING_APPROVAL`: displays *"Registration received — awaiting organizer approval (your seat is reserved)."* (zero QR).
  - Else (`CHECKED_IN`, `REJECTED`, `REVOKED`, `EXPIRED`): displays clear status banner without an active check-in QR.
- `/dashboard` — Organizer's hosted events list with lifecycle state badges, live issued/checked-in counts, and **Create event** button.
- `/dashboard/events/new` & `/dashboard/events/[eventId]` — Event editor (details, UTC schedule with `Asia/Manila` preview, Leaflet/OSM draggable venue pin + debounced Nominatim search, ticket tiers editor, lifecycle state transition controls).
- `/dashboard/events/[eventId]/attendees` — Attendee & Approval Command Center (live capacity/check-in summary, fast search by Name / Email / `ticket_code`, Approve/Reject pending requests, Resend Ticket with `email_status` badges, Manual Check-In Override modal, Undo Check-In modal, Revoke Ticket modal, CSV Export button).
- `/dashboard/events/[eventId]/gate-passes` — Create/revoke time-bound Gate Passes, one-time PIN reveal card, and copyable `/scan/[passToken]` link.
- `/scan/[passToken]` — Volunteer Gate Pass unlock page (Station/Name + 6-digit PIN).
- `/scanner/[eventId]` — Dedicated mobile-first (`360px+`) gate camera scanner (`html5-qrcode`) with instant **Green / Yellow / Red** full-width status banner + icon + audio chime, recent scan counter, a **"Enter Ticket Code"** fallback input (`ENR-XXXX-XXXX` for cracked/dim phone screens), and a read-only slide-up attendee lookup drawer (returning masked codes so volunteers cannot bypass ticket possession).

### 8.2 API Route Handlers (`src/app/api/`)

| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/events` | Organizer | Create `DRAFT` event + initial ticket tier(s) |
| `PATCH /api/events/[eventId]` | Event Host | Update event metadata, venue pin, tiers; triggers reschedule notice if `PUBLISHED` & schedule/venue changed |
| `POST /api/events/[eventId]/transition` | Event Host | Enforce valid Event Lifecycle transitions (`DRAFT -> PUBLISHED \| CANCELLED`; `PUBLISHED -> REGISTRATION_CLOSED \| COMPLETED \| CANCELLED`; `REGISTRATION_CLOSED -> PUBLISHED \| COMPLETED \| CANCELLED`) + bulk cancel notice |
| `POST /api/events/[eventId]/register` | Public (Guest or Auth) | Validate with Zod → call `reserve_ticket_seat` → return **identical neutral HTTP 200 response** for both `CREATED` and `DUPLICATE_EMAIL` (never return status token/QR in HTTP body) → `after()` dispatches Confirmation email (`ISSUED`/`PENDING_APPROVAL`) or rate-limited Recovery email (`DUPLICATE_EMAIL`) |
| `POST /api/events/[eventId]/recover` | Public (Rate-Limited) | Self-service *"Lost your ticket?"* endpoint working on `PUBLISHED` and `REGISTRATION_CLOSED` events (even when sold out); returns neutral HTTP 200 regardless of match and dispatches rate-limited (2-min cooldown) recovery email if an active ticket exists |
| `POST /api/events/[eventId]/gate-passes` | Event Host | Create revocable time-bound Gate Pass; return link + one-time 6-digit PIN |
| `DELETE /api/events/[eventId]/gate-passes/[passId]` | Event Host | Immediately revoke Gate Pass (`revoked_at = now()`) |
| `POST /api/gate-passes/unlock` | Public (Pass Token + PIN) | Verify PIN with lockout guard → issue `HttpOnly` `enrow_gate_session` cookie |
| `POST /api/tickets/checkin` | Event Host / `event_scanners` / Valid Gate Session | Accepts `{ mode: 'qr', activeEventId, qrPayload }` (Anti-BOLA + HMAC verification) **or** `{ mode: 'code', activeEventId, ticketCode }` (exact `ENR-XXXX-XXXX` fallback for cracked screens) → calls `checkin_ticket_atomic` (`< 500 ms` target) → Green / Yellow / Red JSON |
| `GET /api/events/[eventId]/scanner-lookup` | Event Host / `event_scanners` / Valid Gate Session | Read-only gate search returning minimal non-PII fields (`masked_ticket_code` e.g. `ENR-••••-29QW`, `attendee_name`, `attendee_org`, `tier`, `status`, `checked_in_at`)—omits email/phone and full code so volunteers cannot bypass QR/code possession |
| `POST /api/tickets/[ticketId]/approve` | Event Host | `PENDING_APPROVAL -> ISSUED` + audit log + `after()` CID QR email |
| `POST /api/tickets/[ticketId]/reject` | Event Host | `PENDING_APPROVAL -> REJECTED` (releases seat) + optional reason + audit log + rejection email |
| `POST /api/tickets/[ticketId]/revoke` | Event Host | `ISSUED \| CHECKED_IN -> REVOKED` (releases seat) + mandatory reason + audit log |
| `POST /api/tickets/[ticketId]/resend` | Event Host | Re-dispatch CID QR email (`ISSUED`) + audit log (`EMAIL_RESENT`) |
| `POST /api/tickets/[ticketId]/manual-checkin` | Event Host Only | `admin_manual_checkin` RPC (name-only override without QR/code) with mandatory reason |
| `POST /api/tickets/[ticketId]/undo-checkin` | Event Host Only | `admin_undo_checkin` RPC (`CHECKED_IN -> ISSUED`) with mandatory reason |
| `GET /api/events/[eventId]/export.csv` | Event Host Only | Stream UTF-8 CSV with spreadsheet formula-injection sanitization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed safely) |

---

## 9. Visual Direction & Interaction Design

Applying our installed `frontend-design` and `emil-design-eng` skills, EnRow's aesthetic is grounded in **precision printed event credentials & venue gate hardware**—deliberately avoiding generic SaaS card grids, purple gradients, warm-cream AI defaults, and ALL-CAPS eyebrow clutter:

### 9.1 Design Tokens (Tailwind CSS v4 CSS Variables)
- **Light Surface (Public Events & Dashboard):** `--bg-canvas: #F8FAFC`, `--bg-surface: #FFFFFF`, `--border-subtle: #E2E8F0`, `--ink-primary: #0F172A`, `--ink-muted: #475569`
- **Brand Action Cobalt:** `--accent-primary: #1D4ED8`, `--accent-hover: #1E40AF` (WCAG AAA contrast on white text)
- **Dedicated Dark Gate Mode (Scanner Route `/scanner/[eventId]`):** `--gate-bg: #090D16` (cuts glare in dim auditoriums while maximizing QR camera focus)
- **3-State High-Visibility Scanner Tokens (paired with icons, text labels, and Web Audio cues—never color alone):**
  - **Valid (Green):** `#15803D` / `#DCFCE7` (checkmark icon + crisp double high chime)
  - **Duplicate (Amber/Yellow):** `#B45309` / `#FEF3C7` (warning icon + original `checked_in_at` + neutral double-beep)
  - **Invalid / Forged / Wrong Event (Red):** `#B91C1C` / `#FEE2E2` (X-octagon icon + explicit rejection reason + low error buzz)

### 9.2 Typography & Microcopy
- **Display & UI Sans:** `Plus Jakarta Sans` (clear hierarchy, sentence case, `< 80` character line lengths).
- **Data & Credentials Monospace:** `JetBrains Mono` with `tabular-nums` for `ENR-XXXX-XXXX` ticket codes, seat counters (`42 / 100`), timestamps (`Asia/Manila`), and 6-digit Gate PIN inputs.
- **Active-Voice Copy:** Direct verbs (*"Reserve seat"*, *"Publish event"*, *"Approve & send ticket"*, *"Undo check-in"*, *"Revoke gate pass"*). Clear error messages without vague apologies.

### 9.3 Motion & Interaction Rules (`emil-design-eng`)
- **Custom Easing Variables:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`. Never use `ease-in` or `transition: all`.
- **Frequency-Matched Speed:** Rapidly repeated gate-scanner results snap onto screen instantaneously (`0ms` enter) so staff never wait on animation between back-to-back scans.
- **Tactile Feedback:** Primary pressables apply `:active { transform: scale(0.97) }` (`160ms var(--ease-out)`). Hover effects are strictly gated behind `@media (hover: hover) and (pointer: fine)` so mobile gate taps never stick in hover state.
- **Modals & Drawers:** Enter from `scale(0.95)` + `opacity: 0` (`220ms var(--ease-out)`), never `scale(0)`; exit faster (`160ms`). All animations respect `@media (prefers-reduced-motion: reduce)`.
- **Key Wireframe — Mobile Gate Scanner (`360px`):**
  ```text
  ┌─────────────────────────────────┐
  │ CS Week Tech Summit   42 / 100  │  ← sticky event header + live count
  ├─────────────────────────────────┤
  │ ┌─────────────────────────────┐ │
  │ │                             │ │
  │ │   [ html5-qrcode camera ]   │ │  ← centered framing reticle
  │ │                             │ │
  │ └─────────────────────────────┘ │
  │ ┌─────────────────────────────┐ │
  │ │ ✓ VALID — CHECKED IN        │ │  ← instant Green / Yellow / Red
  │ │ Maria Santos · Student Tier │ │    status banner + icon + chime
  │ │ PUP Computer Society        │ │
  │ └─────────────────────────────┘ │
  │ [ Enter Ticket Code | Lookup ]  │  ← bottom thumb-zone fallback/lookup
  └─────────────────────────────────┘
  ```

---

## 10. Verification & Testing Strategy

Phase 1 is complete only when all automated and visual gates pass with zero errors:
1. **Unit Tests (Vitest — `npm test`):**
   - HMAC-SHA256 signing, verification, single-bit tamper rejection, cross-event `event_id` mismatch rejection, `TICKET_HMAC_SECRET_PREV` key rotation, and refusal to sign non-`ISSUED` tickets.
   - Event Lifecycle transition matrix (rejects invalid jumps such as `CANCELLED -> PUBLISHED`).
   - Gate Pass PIN hashing, verification, and 5-attempt lockout logic.
   - Zod schemas (RA 10173 consent required, `ends_at > starts_at`), `Asia/Manila` date formatter, CSV formula-injection escaping, and email HTML assertion verifying `cid:ticket-qr` with zero `data:image/png;base64`.
2. **Database & Concurrency Integration Tests (Local Supabase):**
   - Concurrent `reserve_ticket_seat` calls for the last remaining seat → exactly 1 succeeds, remaining receive `SOLD_OUT`.
   - Concurrent `checkin_ticket_atomic` calls with identical `ISSUED` ticket → exactly 1 returns `GREEN`, competing request returns `YELLOW` with matching timestamp.
   - `expire_stale_ticket_holds` transitions expired `PENDING_PAYMENT` rows to `EXPIRED` and frees seats immediately.
   - RLS isolation tests: `anon` cannot `SELECT` from `tickets` / `gate_passes` / `ticket_audit_logs`; Organizer B cannot view, approve, revoke, or scan Organizer A's event.
3. **Static & Build Gates:** `npm run typecheck`, `npm run lint`, `npm run build`, `npx supabase db reset`, `npx supabase db lint --schema public`.
4. **Visual & Manual Gate Checks:** Complete Phase 1 checklist in [docs/Local Testing Guide.md](../../Local%20Testing%20Guide.md) (Mailpit inline-CID QR rendering, `360px` mobile scanner, Leaflet map pin).

---

## 11. Explicitly Left to the Builder

The following implementation details are intentionally left to the implementation plan / builder rather than over-specifying here:
- Internal component file hierarchy inside `src/components/` and shared UI primitives.
- Exact React Email JSX styling for the 5 email templates (must retain CID QR, `Asia/Manila` formatting, OSM link, and fallback `ticket_code` on issued tickets).
- Exact Web Audio API oscillator frequencies/durations for the 3 distinct scanner tones.
- Synthetic seed dataset names/venues (must remain strictly fictional Philippine org names and `@example.com` emails per RA 10173).
- Nominatim geocoding debounce interval (recommended `400–600 ms` with valid `User-Agent` header per OSM usage policy).
