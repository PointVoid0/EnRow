# EnRow PR 2B — Groups, 4-Role RBAC, Invites & Group-Hosted Events Design Specification

**Date:** 2026-11-30  
**Version:** `v3.1` (Phase 2 — Slice 2B)  
**Parent Spec:** [2026-11-30-phase2-groups-ewallets-wallet-design.md](./2026-11-30-phase2-groups-ewallets-wallet-design.md)  
**Base Branch:** Stacked off `feat/phase2a-accounts-wallet` (`7cacb4c`) into `feat/phase2b-groups-rbac`  
**Locked Stack:** Next.js 15 (App Router, React 19, strict TypeScript), Tailwind CSS v4, Lucide React, Supabase (PostgreSQL, Auth, RLS, Storage), `sharp` (PR 2A upload pipeline), Resend + Nodemailer (local Mailpit), Zod, Vitest + Testing Library.

---

## 1. Intent & Why

PR 2A delivered verified accounts (`@username`, 6-digit Email OTP), retroactive guest-ticket linking, `sharp` hardened Storage uploads, privacy-first `/u/[username]` profiles, `/wallet`, `/search`, `/events`, and the right-side auth drawer. Real campus orgs, clubs, and event teams now need collaborative **Groups** so Presidents (`OWNER`), Officers (`ADMIN`), Gate Volunteers (`STAFF`), and Members (`MEMBER`) can co-host events, gate internal `GROUP_ONLY` events, invite teammates with explicit consent, and delegate scanning without sharing host passwords or exposing raw attendee PII to gate staff.

UI copy labels the feature **Groups** (avoiding generic `"Organizer"` role assumptions per `QA-P1+P2-006`) while database tables and internal modules use `groups` / `group_members`.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (PR 2B Scope)
1. **Groups Workspaces & Smart Lifecycle:** Create/edit Groups (`/dashboard/groups`, `/dashboard/groups/new`, `/dashboard/groups/[groupId]`, public `/groups/[slug]`) with `name`, unique `slug`, `avatar_url` (reusing PR 2A's `sharp` `POST /api/uploads/image` `kind: "group_avatar"`), `description`, optional `max_members`, and smart `OWNER`-only deletion/archiving (`DELETE` when 0 events exist, else `archived_at = now()` preserving `ON DELETE RESTRICT` event/ticket history).
2. **Strict 4-Role RBAC (`OWNER`, `ADMIN`, `STAFF`, `MEMBER`):**
   - `OWNER`: Full group control, transfer ownership, delete/archive group, manage all roles (including `ADMIN`), manage group events & approvals, scan tickets.
   - `ADMIN`: Manage group events, Gate Passes / `@username` scanners, join requests, referrals, and `STAFF`/`MEMBER` invites/roles/removals only. Blocked from editing `ADMIN`s, transferring ownership, or deleting/archiving the group (and in PR 2C, blocked from payout channels).
   - `STAFF`: Gate scanner (`/scanner/[eventId]`) and masked lookup (`GET /api/events/[eventId]/scanner-lookup`) for group events only. Explicitly denied direct `SELECT` on `public.tickets` (RA 10173).
   - `MEMBER`: View and register for `GROUP_ONLY` internal events; submit member-initiated referrals into the `OWNER`/`ADMIN` approval queue.
   - **Sole-`OWNER` Guardrail:** A sole `OWNER` cannot leave or self-demote without transferring ownership or closing/archiving the group.
3. **Rotatably Shareable Join Code, Consent-First Invites & Signup Auto-Join (Option A):**
   - Single rotatable `join_code` (`GRP-XXXX-XXXX`) powering both manual code entry and `/groups/join/[joinCode]` under `join_mode: 'INSTANT' | 'APPROVAL_REQUIRED'`.
   - Signed-out visits to `/groups/join/[joinCode]` display a clean group preview card (for non-archived groups) with **Sign in** (`/login?next=/groups/join/[joinCode]`) and **Create account** (`/signup?inviteCode=[joinCode]`).
   - **Option A Signup Integration:** `/signup` and `AuthDrawer` accept optional `inviteCode` (`GRP-XXXX-XXXX`), forward it to `/verify-otp?email=...&inviteCode=...`, and `POST /api/auth/verify-otp` automatically calls `join_group_by_code` (non-blocking) right after `link_verified_guest_tickets()` + `link_verified_group_invites()`, surfacing the join outcome (*"Joined…"* or *"Join request sent"*) on the verified confirmation screen.
   - **Direct Invites & Member Referrals:** `OWNER`/`ADMIN` direct `@username`/email invites surface immediately in the target's **Pending Invites** inbox (`/dashboard/groups`); unregistered emails receive a neutral-response invite email and auto-attach upon OTP verification (`link_verified_group_invites()`). `MEMBER` referrals require `OWNER`/`ADMIN` approval first (`admin_approved_at`) before surfacing in the target's inbox for explicit **Accept / Decline** (zero involuntary enrollment).
4. **Group-Hosted Events, Event Banners, `GROUP_ONLY` Visibility & `@username` Scanners:**
   - Extend Event Creator/Editor to choose **Personal Event** (`group_id = NULL`) or **Group Event** (`group_id = <groupId>`, restricted to non-archived groups where caller is `OWNER`/`ADMIN`), plus Event Banner upload (`events.banner_url` via `POST /api/uploads/image`, `kind: "event_banner"`).
   - Extend all existing event-management routes (`/api/events/[eventId]`, `transition`, `export.csv`, `gate-passes`, `tickets/[ticketId]/approve|reject|revoke|manual-checkin|undo-checkin|resend`) and `authorizeScannerForEvent` to authorize via `can_manage_event` (`OWNER`/`ADMIN`) and group `STAFF` (for scanner/lookup).
   - Enforce `GROUP_ONLY` visibility: non-members / signed-out visitors hitting `/e/[slug]` receive **`404 Not Found`**; registration locks `attendeeEmail` to the active member's verified account email (pre-filled & read-only) and enforces membership inside `reserve_ticket_seat`.
   - Add **Account-Based Scanner Grants** (`POST`/`DELETE /api/events/[eventId]/scanners` by `@username` into `event_scanners`) alongside Gate Passes on `/dashboard/events/[eventId]/gate-passes`.
5. **Dashboard, Search & Profile Wiring + Demo Seed:**
   - Add **Groups** (`/dashboard/groups`) to `/dashboard` header and display both personal and group-managed events on `/dashboard`.
   - Update `get_public_profile` (populate non-archived `groups` when `show_groups_joined = true`, keeping `hosted_events` solo-only) and `search_public_directory` (include non-archived `groups`), removing PR 2A's placeholder copy in `/search` and `/u/[username]`.
   - Extend `supabase/seed.sql` with fictional demo group **Sample CS Student Council** (`/groups/sample-cs-council`, `GRP-DEMO-2026`, `OWNER`: `@alex_rivera`, `ADMIN`: `officer@example.com`, `STAFF`: `staff@example.com`, plus 1 public group-hosted event and 1 `GROUP_ONLY` event).

### Non-Goals
- Paid e-wallet checkout, `payout_channels`, `payout_audit_logs`, private `payment-proofs` uploads, and 30–60 day retention purge (strictly **PR 2C**).
- Social feeds, comments, followers, direct messaging, or public group member directories (Phase 3 / anti-social-network guardrail).

### Anti-Goals
- Any `ADMIN` able to promote/remove another `ADMIN`, transfer ownership, or delete/archive a group.
- Any `STAFF` or `MEMBER` able to `SELECT` raw attendee PII from `public.tickets`.
- Any involuntary enrollment from a direct invite or referral without explicit target **Accept**.
- Any non-member able to discover or register for a `GROUP_ONLY` event via `/e/[slug]`, `/events`, `/search`, `/u/[username]`, or `POST /api/events/[eventId]/register`.
- Any email-existence enumeration in `POST /api/groups/[groupId]/invites`.

---

## 3. Architecture Approaches Considered & Selected Decision

### Approach 1 (Selected): Postgres-Enforced RBAC & Atomic Group RPCs + Thin Next.js Route Handlers
- All RBAC predicates (`has_group_role`, `can_manage_event`), RLS policies, and row-locking concurrency mutations (`create_group_with_owner`, `join_group_by_code`, `approve_group_join_request`, `accept_group_invite`, `transfer_group_ownership`, `leave_or_remove_group_member`, `close_or_archive_group`, `link_verified_group_invites`) live in append-only migration `supabase/migrations/20261130000002_phase2b_groups_rbac.sql` with `SECURITY DEFINER` + `SET search_path = public, pg_temp`.
- Next.js route handlers remain thin (auth, rate limiting, Zod validation, RPC/RLS calls, email dispatch).
- **Why selected:** Enforces `max_members`, sole-`OWNER` protection, `STAFF` PII isolation, and `GROUP_ONLY` boundaries atomically at the database layer per `AGENTS.md` Rules 6–7, matching Phase 1 and PR 2A.

### Approach 2 (Rejected): TypeScript Service-Role RBAC + Minimal Read-Only RLS
- Implementing role transitions and `max_members` checks via `createAdminSupabaseClient()` in API routes weakens Postgres defense-in-depth and still requires SQL row locks to stay concurrency-safe.

---

## 4. Database Migration, RPCs & RLS (`20261130000002_phase2b_groups_rbac.sql`)

Append-only migration (never modifying `20261129000001`, `20261129000002`, or `20261130000001`):

- **Enums:** `group_role ('OWNER', 'ADMIN', 'STAFF', 'MEMBER')`, `group_join_mode ('INSTANT', 'APPROVAL_REQUIRED')`, `group_request_status ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`.
- **Tables (all with `ENABLE ROW LEVEL SECURITY` in same migration):**
  - `public.groups`: `id`, `slug` (unique `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 3–80), `name` (2–120), `description`, `avatar_url`, `max_members` (`> 0` or `NULL`), `join_mode` (default `'APPROVAL_REQUIRED'`), `join_code` (unique `GRP-XXXX-XXXX`), `archived_at`, `created_by`, `created_at`, `updated_at`.
  - `public.group_members`: `id`, `group_id`, `user_id`, `role`, `invited_by`, `joined_at`, `UNIQUE (group_id, user_id)`.
  - `public.group_invites`: `id`, `group_id`, `target_user_id`, `target_email_normalized`, `invited_by`, `invited_role`, `is_member_referral`, `admin_approved_at`, `admin_approved_by`, `status`, `expires_at`, `created_at` (`CHECK (target_user_id IS NOT NULL OR target_email_normalized IS NOT NULL)`).
  - `public.group_join_requests`: `id`, `group_id`, `user_id`, `status`, `reviewed_by`, `reviewed_at`, `created_at`, partial unique `(group_id, user_id) WHERE status = 'PENDING'`.
  - `public.events` alterations: `ADD COLUMN banner_url text NULL`, `ADD CONSTRAINT events_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE RESTRICT`, `CREATE INDEX idx_events_group_id ON public.events (group_id) WHERE group_id IS NOT NULL`.
- **RBAC Helpers & RLS Extensions:**
  - `has_group_role(p_group_id, p_user_id, p_roles)` and `can_manage_event(p_event_id, p_user_id)` (`SECURITY DEFINER`, `STABLE`, `SET search_path = public, pg_temp`).
  - Update policies on `events`, `ticket_tiers`, `tickets`, `gate_passes`, `event_scanners`, and `ticket_audit_logs` so group `OWNER`/`ADMIN` can manage group events, active group members can `SELECT` `GROUP_ONLY` events, and `STAFF`/`MEMBER` remain strictly denied `SELECT` on `tickets`.
  - `groups` RLS: non-archived groups publicly readable by `slug`/directory metadata via `get_public_group` / `search_public_directory` or `SELECT` policy (`archived_at IS NULL OR has_group_role(id, (select auth.uid()), ARRAY['OWNER','ADMIN','STAFF','MEMBER']::public.group_role[])`); note `join_code` is NOT exposed publicly — public pages (`/groups/[slug]`, `/search`, `/u/[username]`) read via `SECURITY DEFINER` RPCs omitting `join_code`, while `groups` table `SELECT` restricts direct reads to members (`has_group_role(...)`) so `join_code` stays private to group members/managers! *(Builder call — prevents leaking `join_code` through direct PostgREST `anon` table queries!)*
- **Atomic RPCs (`SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`):**
  - `create_group_with_owner(p_name, p_slug, p_description, p_avatar_url, p_max_members, p_join_mode, p_join_code)`
  - `get_public_group(p_slug)` (returns email-free, `join_code`-free public group summary + non-draft public events; `NULL` if missing or archived)
  - `preview_group_by_join_code(p_join_code)` (returns minimal `{ id, slug, name, description, avatar_url, join_mode, member_count, max_members }` for `/groups/join/[joinCode]`, never leaking member PII)
  - `join_group_by_code(p_join_code)` (locks group `FOR UPDATE`, rejects archived/full, inserts `MEMBER` or `PENDING` join request)
  - `approve_group_join_request(p_request_id)` & `reject_group_join_request(p_request_id)` (`OWNER`/`ADMIN`, locks group `FOR UPDATE`, enforces `max_members`)
  - `accept_group_invite(p_invite_id)` & `decline_group_invite(p_invite_id)` (caller must match `target_user_id` or confirmed email; requires `status = 'PENDING' AND admin_approved_at IS NOT NULL AND expires_at > now()`; locks group `FOR UPDATE`, enforces `max_members`)
  - `transfer_group_ownership(p_group_id, p_new_owner_id)` (`OWNER` only; promotes target to `OWNER`, demotes caller to `ADMIN`)
  - `leave_or_remove_group_member(p_group_id, p_target_user_id)` (blocks sole `OWNER` leave/removal; blocks `ADMIN` removing `OWNER`/`ADMIN`)
  - `close_or_archive_group(p_group_id)` (`OWNER` only; hard-deletes if 0 events, else sets `archived_at = now()`)
  - `link_verified_group_invites()` (attaches `target_user_id = auth.uid()` on `PENDING` invites matching verified email)
  - Updates to `reserve_ticket_seat` (`GROUP_ONLY` membership check -> `GROUP_MEMBERS_ONLY`), `admin_manual_checkin` & `admin_undo_checkin` (`can_manage_event`), `get_public_profile` (non-archived `groups` when `show_groups_joined = true`), and `search_public_directory` (include non-archived `groups`).

---

## 5. API & UI Contracts

- **Group APIs:**
  - `GET/POST /api/groups`
  - `GET/PATCH/DELETE /api/groups/[groupId]` (`PATCH` & `DELETE` `OWNER`-only, including `rotateJoinCode: true`)
  - `POST /api/groups/join` (`{ joinCode }`)
  - `POST /api/groups/[groupId]/invites` (`OWNER`/`ADMIN` direct `@username`/email invites with neutral 200 anti-enumeration response + invite email for unregistered emails; `MEMBER` referrals with `is_member_referral = true`)
  - `POST /api/groups/[groupId]/invites/[inviteId]/approve` & `/reject` (`OWNER`/`ADMIN`)
  - `GET /api/groups/invites/mine`, `POST /api/groups/invites/[inviteId]/accept` & `/decline`
  - `POST /api/groups/[groupId]/requests/[requestId]/approve` & `/reject` (`OWNER`/`ADMIN`)
  - `PATCH/DELETE /api/groups/[groupId]/members/[userId]` & `POST /api/groups/[groupId]/transfer-ownership`
- **Event & Auth Updates:**
  - `POST /api/auth/verify-otp`: accepts optional `inviteCode`, runs `link_verified_guest_tickets()`, `link_verified_group_invites()`, and (if `inviteCode` provided) non-blocking `join_group_by_code`, returning `{ ok: true, linkedTickets, linkedInvites, groupJoinResult }`.
  - `POST /api/events` & `PATCH /api/events/[eventId]`: accept `groupId` (validated `OWNER`/`ADMIN` on non-archived group), `bannerUrl` (validated against authenticated user's `public-media/event-banners/${user.id}/` path), and `visibility: "GROUP_ONLY"` (requires `groupId !== null`).
  - `POST/DELETE /api/events/[eventId]/scanners`: grant/revoke `@username` scanners in `event_scanners` (`can_manage_event`).
  - `authorizeScannerForEvent`: authorize event host, active `event_scanners`, group `OWNER`/`ADMIN`/`STAFF`, or valid Gate Pass cookie.
- **UI Routes:**
  - `/dashboard/groups` (my groups + **Pending Invites** inbox + Join by Code form)
  - `/dashboard/groups/new` (create group with `sharp` avatar upload)
  - `/dashboard/groups/[groupId]` (Overview & Settings + rotatable invite link, Members & Roles, Join Requests & Referrals, Group Events)
  - `/groups/[slug]` (public group showcase & public group events, 404 if archived)
  - `/groups/join/[joinCode]` (signed-out preview -> Sign in / Create account with prefilled `inviteCode`; signed-in one-click Join / Request to Join)
  - Event Editor banner upload + Host Scope (`Personal` vs `Group`) + `GROUP_ONLY` visibility; Gate Passes page `@username` scanner manager; `/dashboard` personal + group-managed events; `/search` and `/u/[username]` live Groups cards.

---

## 6. Builder Calls Made & Left to Builder

- **Builder calls locked above (please flag if you'd prefer otherwise):**
  1. `groups` table direct `SELECT` RLS is restricted to members (`has_group_role`) while public views (`/groups/[slug]`, `/search`, `/u/[username]`) read via `SECURITY DEFINER` RPCs—so `join_code` can never be scraped via anon PostgREST queries.
  2. `GROUP_ONLY` visibility requires `group_id IS NOT NULL` (enforced by check constraint + Zod).
  3. Re-use `src/lib/server/uploads/image-upload.ts` (`group_avatar`, `event_banner`) and validate `avatarUrl` / `bannerUrl` strictly against the caller's own `public-media/{group-avatars|event-banners}/${user.id}/` storage prefix.
- **Left to builder during planning/implementation:** Exact email copy for unregistered-email group invites, member list pagination size (default 25), and component decomposition inside `/dashboard/groups/[groupId]`.
