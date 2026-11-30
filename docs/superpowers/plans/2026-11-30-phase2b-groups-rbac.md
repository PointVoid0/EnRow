# EnRow PR 2B — Groups, 4-Role RBAC, Invites & Group-Hosted Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver collaborative Groups (`OWNER`, `ADMIN`, `STAFF`, `MEMBER`), rotatable join codes, consent-first invites and referrals with Option A OTP auto-join, group-hosted & `GROUP_ONLY` events with banners, `@username` account scanners, and live Groups discovery in `/search` and `/u/[username]`.

**Architecture:** All RBAC predicates (`has_group_role`, `can_manage_event`), table RLS policies, and row-locking concurrency mutations live in append-only Postgres migration `20261130000002_phase2b_groups_rbac.sql`. Next.js route handlers remain thin (auth, rate limiting, Zod validation, RPC/RLS calls), reusing PR 2A's `sharp` upload endpoint (`group_avatar`, `event_banner`) and extending `host-auth.ts`, `scanner-auth.ts`, and `verify-otp` cleanly.

**Tech Stack:** Next.js 15 (App Router, TypeScript), Supabase (PostgreSQL, RLS, Auth, Storage), `sharp`, Resend + Nodemailer (Mailpit), Zod, Vitest + Testing Library

**Spec:** [2026-11-30-phase2b-groups-rbac-design.md](../specs/2026-11-30-phase2b-groups-rbac-design.md)

## Global Constraints

- Work on stacked branch `feat/phase2b-groups-rbac` cut from `feat/phase2a-accounts-wallet` (`7cacb4c`); never edit merged/prior migrations (`20261129000001`, `20261129000002`, `20261130000001`).
- Every new table in `public` enables RLS in the same migration (default-deny); every `SECURITY DEFINER` RPC pins `SET search_path = public, pg_temp` and revokes `PUBLIC`.
- Strictly enforce `import "server-only"` on server modules and `0` unvalidated `any` across strict TypeScript.
- Label UI **Groups** (avoiding generic `"Organizer"` role assumptions per `QA-P1+P2-006`) and keep signed-in `EnRow` brand links routed to `/dashboard`.
- Keep PR 2C (`payout_channels`, `payout_audit_logs`, paid checkout, proof retention) and Phase 3 (social feeds, PayMongo/Xendit, offline PWA) strictly out of scope.
- Use strictly fictional RA 10173 synthetic data (`@example.com`) in seeds and tests; keep Gitleaks at `0` leaks.

## Review Focus

1. **Concurrent `max_members` cap & archived-group race:** Two simultaneous `join_group_by_code` / `accept_group_invite` / `approve_group_join_request` calls against a group with 1 slot left must admit at most 1 member, and archived groups must reject joins/invites/new events atomically (pinned in Task 1).
2. **`join_code` & `GROUP_ONLY` leakage via PostgREST / anon:** Direct `anon` queries against `public.groups` must not expose `join_code`; non-members hitting `/e/[group-only-slug]` or `POST /api/events/[id]/register` must get `404` / `GROUP_MEMBERS_ONLY` without leaking event existence (pinned in Task 1 & Task 5).
3. **`ADMIN` privilege escalation & sole-`OWNER` orphaning:** `ADMIN` must be rejected by both API and SQL when trying to invite/promote/remove another `ADMIN`, transfer ownership, or delete/archive the group; sole `OWNER` must be blocked from leaving or demoting themselves (`SOLE_OWNER_CANNOT_LEAVE`) (pinned in Task 1 & Task 3).
4. **Involuntary enrollment & email enumeration on invites:** `MEMBER` referrals must never appear in a target's inbox or be acceptable until `admin_approved_at IS NOT NULL`; `POST /api/groups/[groupId]/invites` must always return a neutral `200` regardless of whether a target email has an EnRow account (pinned in Task 1 & Task 4).
5. **`STAFF` PII boundary & upload path spoofing:** Group `STAFF` must be allowed into `/scanner/[eventId]` and masked `/scanner-lookup`, yet denied direct `SELECT` on `public.tickets`; `group_avatar` and `event_banner` URLs must validate strictly against the authenticated user's own `public-media/{group-avatars|event-banners}/${user.id}/` path without `..` (pinned in Task 1, Task 2, Task 3 & Task 5).

---

### Task 1: Append-Only Migration `20261130000002_phase2b_groups_rbac.sql`, Seed Data & DB Types

**Files:**
- Create: `supabase/migrations/20261130000002_phase2b_groups_rbac.sql`
- Modify: `supabase/seed.sql`
- Modify: `src/types/database.ts` (regenerated)
- Test: `tests/integration/phase2b-groups-rls.test.ts`

**Interfaces:**
- Consumes: `public.profiles`, `public.events`, `public.tickets`, `public.ticket_tiers`, `public.gate_passes`, `public.event_scanners`, `public.ticket_audit_logs` from PR 1 & 2A migrations.
- Produces:
  - Enums: `group_role`, `group_join_mode`, `group_request_status`.
  - Tables: `public.groups`, `public.group_members`, `public.group_invites`, `public.group_join_requests`; `events.banner_url`, `events_group_id_fkey (ON DELETE RESTRICT)`, `events_group_only_requires_group CHECK (visibility <> 'GROUP_ONLY' OR group_id IS NOT NULL)`.
  - Functions/RPCs: `has_group_role`, `can_manage_event`, `create_group_with_owner`, `get_public_group`, `preview_group_by_join_code`, `join_group_by_code`, `approve_group_join_request`, `reject_group_join_request`, `accept_group_invite`, `decline_group_invite`, `transfer_group_ownership`, `leave_or_remove_group_member`, `close_or_archive_group`, `link_verified_group_invites`, plus updated `reserve_ticket_seat`, `admin_manual_checkin`, `admin_undo_checkin`, `get_public_profile`, `search_public_directory`.

- [ ] **Step 1: Cut stacked branch `feat/phase2b-groups-rbac` and write failing integration tests `tests/integration/phase2b-groups-rls.test.ts`**

Cut branch off `feat/phase2a-accounts-wallet` (`git checkout -b feat/phase2b-groups-rbac`). Write integration assertions covering:
1. `create_group_with_owner` creates group + `OWNER`; `anon` cannot `SELECT` `public.groups` (protecting `join_code`) while `get_public_group` returns email-free, `join_code`-free payload.
2. Concurrent `join_group_by_code` against `max_members = 2` (1 owner + 1 open slot) admits at most 1 user (`JOINED`) and rejects others (`GROUP_FULL`); archived groups reject joins.
3. Sole `OWNER` attempting `leave_or_remove_group_member` gets `SOLE_OWNER_CANNOT_LEAVE`; `ADMIN` cannot remove `OWNER`/`ADMIN`, transfer ownership, or call `close_or_archive_group`.
4. `close_or_archive_group` hard-deletes a 0-event group (`DELETED`) and soft-archives (`archived_at`, `ARCHIVED`) a group with events, hiding it from `get_public_group`, `get_public_profile`, and `search_public_directory`.
5. `MEMBER` referral cannot be accepted (`accept_group_invite`) until `admin_approved_at IS NOT NULL`; `link_verified_group_invites()` attaches pending email invites after signup verification.
6. `STAFF` cannot `SELECT` `public.tickets` directly under RLS, while `ADMIN` can manage group events (`can_manage_event`). `GROUP_ONLY` events deny non-members in both RLS and `reserve_ticket_seat` (`GROUP_MEMBERS_ONLY`).

- [ ] **Step 2: Run integration test to verify RED**

Run: `npx vitest run --config vitest.integration.config.ts tests/integration/phase2b-groups-rls.test.ts`
Expected: FAIL (tables/RPCs not yet created).

- [ ] **Step 3: Author `supabase/migrations/20261130000002_phase2b_groups_rbac.sql`, update `supabase/seed.sql`, reset DB & regenerate `src/types/database.ts`**

- Implement all enums, tables, indexes, `CHECK` constraints, RLS policies, and `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, explicit grants).
- Update `supabase/seed.sql` idempotently (`ON CONFLICT DO NOTHING`) with fictional `officer@example.com` (`@carlo_mendoza`, `ADMIN`), `staff@example.com` (`@jamie_cruz`, `STAFF`), group **Sample CS Student Council** (`slug = 'sample-cs-council'`, `join_code = 'GRP-DEMO-2026'`, `OWNER = @alex_rivera`), 1 public group-hosted event (`cs-council-devfest-2026`), and 1 `GROUP_ONLY` event (`cs-council-officers-sync-2026`).
- Run `npx supabase db reset`, `npx supabase db lint --local --schema public`, and regenerate `src/types/database.ts` via `npx supabase gen types typescript --local` (UTF-8 without BOM).

- [ ] **Step 4: Verify GREEN + full integration suite + typecheck**

Run: `npx supabase db lint --local --schema public; npm run test:integration; npm run typecheck`
Expected: `No schema errors found`, all integration tests pass, `0` TS errors.

- [ ] **Step 5: Commit Task 1**

Run: `git add docs/superpowers/specs/2026-11-30-phase2b-groups-rbac-design.md docs/superpowers/plans/2026-11-30-phase2b-groups-rbac.md supabase/migrations/20261130000002_phase2b_groups_rbac.sql supabase/seed.sql src/types/database.ts tests/integration/phase2b-groups-rls.test.ts; git commit -m "feat(db): add Phase 2B groups, 4-role RBAC, invites, and group event RPCs"`

---

### Task 2: Group Validation Schemas, Invite Email Template & `canManageEvent` / Scanner Auth Upgrade

**Files:**
- Modify: `src/lib/validation/schemas.ts`
- Modify: `src/lib/server/email/templates.ts`
- Modify: `src/lib/server/email/dispatch.ts`
- Modify: `src/lib/server/auth/host-auth.ts`
- Modify: `src/lib/server/auth/scanner-auth.ts`
- Modify: `src/app/api/events/[eventId]/route.ts`
- Modify: `src/app/api/events/[eventId]/transition/route.ts`
- Modify: `src/app/api/events/[eventId]/gate-passes/route.ts`
- Modify: `src/app/api/events/[eventId]/gate-passes/[passId]/route.ts`
- Test: `tests/unit/group-auth-rbac.test.ts`

**Interfaces:**
- Consumes: `can_manage_event`, `has_group_role` RPCs, `createServerSupabaseClient()`, `createAdminSupabaseClient()`, `getPublicEnv()`.
- Produces:
  - Schemas in `src/lib/validation/schemas.ts`: `groupSlugSchema`, `joinCodeSchema` (`^GRP-[A-Z0-9]{4}-[A-Z0-9]{4}$`), `createGroupSchema`, `updateGroupSchema`, `createGroupInviteSchema`, `updateGroupMemberRoleSchema`, `addEventScannerSchema`; extends `createEventSchema` / `updateEventSchema` with `groupId`, `bannerUrl`, and `visibility: "GROUP_ONLY"` (refining `GROUP_ONLY` requires `groupId`).
  - `isOwnedPublicMediaUrl(url: string, folder: "avatars" | "group-avatars" | "event-banners", userId: string): boolean` helper in `src/lib/server/uploads/url-guard.ts` (reused by profile, groups, and events).
  - `dispatchGroupInviteEmail(...)` in `src/lib/server/email/dispatch.ts`.
  - Updated `assertEventHost` (renamed/extended to authorize via `can_manage_event` while preserving export name for existing callers) in `src/lib/server/auth/host-auth.ts`, and `authorizeScannerForEvent` in `src/lib/server/auth/scanner-auth.ts` authorizing group `OWNER`/`ADMIN`/`STAFF` (with `role: "HOST" | "SCANNER" | "GATE_PASS"`).

- [ ] **Step 1: Write failing unit tests `tests/unit/group-auth-rbac.test.ts`**

Test assertions (`// @vitest-environment node`):
1. `createEventSchema` rejects `visibility: "GROUP_ONLY"` when `groupId` is null/omitted, and accepts it when `groupId` is a valid UUID.
2. `isOwnedPublicMediaUrl` accepts caller's own `group-avatars/${uid}/...` & `event-banners/${uid}/...` URLs and rejects other users, wrong folder, `..`, or external hosts.
3. `assertEventHost` grants access to a group `OWNER` and `ADMIN` (when `can_manage_event` returns `true`) even when `event.host_id !== user.id`, and denies `STAFF` / `MEMBER` (`403`).
4. `authorizeScannerForEvent` grants scanner access to group `STAFF` (returning `role: "SCANNER"`), `OWNER`/`ADMIN` (returning `role: "HOST"`), and denies `MEMBER` (`403`).

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/group-auth-rbac.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement schemas, `url-guard.ts`, invite email helper, `host-auth.ts`, `scanner-auth.ts`, and replace `.eq("host_id", user.id)` in event management routes**

- Update `src/app/api/events/[eventId]/route.ts`, `transition/route.ts`, `gate-passes/route.ts`, and `gate-passes/[passId]/route.ts` to authorize via `assertEventHost(eventId)` rather than `.eq("host_id", user.id)` so group `OWNER`/`ADMIN` officers can manage any group event.
- Reuse `isOwnedPublicMediaUrl` cleanly.

- [ ] **Step 4: Verify GREEN + existing auth/event unit tests + typecheck + lint**

Run: `npx vitest run tests/unit/group-auth-rbac.test.ts tests/unit/events-api.test.ts tests/unit/scanner-auth.test.ts tests/unit/admin-recovery-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 2**

Run: `git add src/lib/validation/schemas.ts src/lib/server/uploads/url-guard.ts src/lib/server/email/ src/lib/server/auth/ src/app/api/events/ tests/unit/group-auth-rbac.test.ts; git commit -m "feat(rbac): add group schemas, invite email template, and group-aware event/scanner auth"`

---

### Task 3: Groups CRUD, Rotatable Join Code & Member Role/Transfer/Leave APIs

**Files:**
- Create: `src/app/api/groups/route.ts`
- Create: `src/app/api/groups/[groupId]/route.ts`
- Create: `src/app/api/groups/join/route.ts`
- Create: `src/app/api/groups/[groupId]/members/[userId]/route.ts`
- Create: `src/app/api/groups/[groupId]/transfer-ownership/route.ts`
- Test: `tests/unit/groups-crud-api.test.ts`

**Interfaces:**
- Consumes: Group Zod schemas, `isOwnedPublicMediaUrl`, `create_group_with_owner`, `join_group_by_code`, `leave_or_remove_group_member`, `transfer_group_ownership`, `close_or_archive_group`.
- Produces:
  - `GET /api/groups` (signed-in user's memberships + roles), `POST /api/groups` (creates group + `OWNER`, generates `GRP-XXXX-XXXX`, returns `201`).
  - `GET /api/groups/[groupId]` (member workspace view; includes `joinCode` ONLY for `OWNER`/`ADMIN`), `PATCH /api/groups/[groupId]` (`OWNER`-only; supports `rotateJoinCode: true`, validates `avatarUrl`), `DELETE /api/groups/[groupId]` (`OWNER`-only -> `{ mode: "DELETED" | "ARCHIVED" }`).
  - `POST /api/groups/join` (`{ joinCode }` -> `200 { outcome: "JOINED" | "REQUESTED", group }` or `404`/`409`).
  - `PATCH /api/groups/[groupId]/members/[userId]` (`OWNER` all roles, `ADMIN` `STAFF`/`MEMBER` only), `DELETE /api/groups/[groupId]/members/[userId]` (sole-`OWNER` guardrail -> `409`), `POST /api/groups/[groupId]/transfer-ownership` (`OWNER`-only).

- [ ] **Step 1: Write failing unit tests `tests/unit/groups-crud-api.test.ts`**

Test assertions (`// @vitest-environment node`):
1. Unauthenticated calls return `401`.
2. `POST /api/groups` validates `avatarUrl` via `isOwnedPublicMediaUrl` (`400` on spoofing), maps slug collision (`23505`) to `409`, and calls `create_group_with_owner` (`201`).
3. `PATCH` and `DELETE /api/groups/[groupId]` reject `ADMIN` with `403`, allow `OWNER` to rotate `joinCode`, and return `{ mode: "ARCHIVED" | "DELETED" }`.
4. `GET /api/groups/[groupId]` omits `joinCode` for `MEMBER`/`STAFF` and includes it for `OWNER`/`ADMIN`.
5. `PATCH /api/groups/[groupId]/members/[userId]` rejects `ADMIN` attempting to promote/modify `ADMIN`/`OWNER` (`403`), and `DELETE` maps `SOLE_OWNER_CANNOT_LEAVE` to `409`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/groups-crud-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the 5 Group CRUD / Join / Member route handlers**

- Keep route handlers thin; validate UUID params and map RPC outcomes deterministically (`GROUP_NOT_FOUND` -> `404`, `GROUP_ARCHIVED` / `GROUP_FULL` / `ALREADY_MEMBER` / `SOLE_OWNER_CANNOT_LEAVE` -> `409`, `FORBIDDEN` -> `403`).

- [ ] **Step 4: Verify GREEN + typecheck + lint**

Run: `npx vitest run tests/unit/groups-crud-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 3**

Run: `git add src/app/api/groups/ tests/unit/groups-crud-api.test.ts; git commit -m "feat(groups): add Groups CRUD, join code, member role, and ownership transfer APIs"`

---

### Task 4: Consent-First Invites, Member Referrals, Join Requests & Option A OTP Auto-Join APIs

**Files:**
- Create: `src/app/api/groups/[groupId]/invites/route.ts`
- Create: `src/app/api/groups/[groupId]/invites/[inviteId]/approve/route.ts`
- Create: `src/app/api/groups/[groupId]/invites/[inviteId]/reject/route.ts`
- Create: `src/app/api/groups/invites/mine/route.ts`
- Create: `src/app/api/groups/invites/[inviteId]/accept/route.ts`
- Create: `src/app/api/groups/invites/[inviteId]/decline/route.ts`
- Create: `src/app/api/groups/[groupId]/requests/[requestId]/approve/route.ts`
- Create: `src/app/api/groups/[groupId]/requests/[requestId]/reject/route.ts`
- Modify: `src/lib/validation/schemas.ts` (add optional `inviteCode` to `verifyOtpSchema`)
- Modify: `src/app/api/auth/verify-otp/route.ts`
- Modify: `src/app/auth/confirm/route.ts`
- Test: `tests/unit/groups-invites-api.test.ts`

**Interfaces:**
- Consumes: `createGroupInviteSchema`, `dispatchGroupInviteEmail`, `accept_group_invite`, `decline_group_invite`, `approve_group_join_request`, `reject_group_join_request`, `join_group_by_code`, `link_verified_group_invites`.
- Produces:
  - `POST /api/groups/[groupId]/invites`: `OWNER`/`ADMIN` direct invite by `@username` or email (`ADMIN` restricted to `STAFF`/`MEMBER`; neutral `200 { ok: true, message: ... }` for email invites with zero account-existence leak + async invite email for unregistered addresses); `MEMBER` referral (`is_member_referral = true`, `invited_role = 'MEMBER'`, `admin_approved_at = NULL`).
  - `POST /api/groups/[groupId]/invites/[inviteId]/approve|reject` (`OWNER`/`ADMIN`).
  - `GET /api/groups/invites/mine` (only `status = 'PENDING' AND admin_approved_at IS NOT NULL AND expires_at > now()`), `POST /api/groups/invites/[inviteId]/accept|decline`.
  - `POST /api/groups/[groupId]/requests/[requestId]/approve|reject` (`OWNER`/`ADMIN`).
  - `POST /api/auth/verify-otp`: returns `{ ok: true, linkedTickets, linkedInvites, groupJoinResult }`.

- [ ] **Step 1: Write failing unit tests `tests/unit/groups-invites-api.test.ts`**

Test assertions (`// @vitest-environment node`):
1. `POST /api/groups/[groupId]/invites` returns the exact same neutral `200` for both registered and unregistered target emails (anti-enumeration), dispatches invite email for unregistered email, blocks `ADMIN` from inviting as `ADMIN`/`OWNER` (`403`), and forces `MEMBER` referrals to `is_member_referral: true`, `admin_approved_at: null`, `invited_role: "MEMBER"`.
2. `GET /api/groups/invites/mine` filters out unapproved member referrals (`admin_approved_at IS NULL`); `POST .../accept` maps `GROUP_FULL` / `INVITE_EXPIRED` to `409`.
3. `POST /api/auth/verify-otp` with `inviteCode: "GRP-DEMO-2026"` calls `link_verified_guest_tickets()`, `link_verified_group_invites()`, and `join_group_by_code({ p_join_code: "GRP-DEMO-2026" })`, returning `groupJoinResult` cleanly even if the join code is invalid (non-blocking `200`).

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/groups-invites-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement invite/request routes and update `verify-otp` + `/auth/confirm`**

- Enforce IP + group rate-limiting on `POST /api/groups/[groupId]/invites` (`20` / 10 min).
- Dispatch unregistered-email invite via Next.js `after(...)` so DB write is never blocked by SMTP latency.
- Keep `tests/unit/auth-otp-api.test.ts` passing cleanly (`verify-otp` calls `link_verified_guest_tickets` + `link_verified_group_invites` and defaults `groupJoinResult: null` when no `inviteCode` is supplied).

- [ ] **Step 4: Verify GREEN + auth OTP unit tests + typecheck + lint**

Run: `npx vitest run tests/unit/groups-invites-api.test.ts tests/unit/auth-otp-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 4**

Run: `git add src/app/api/groups/ src/app/api/auth/verify-otp/route.ts src/app/auth/confirm/route.ts src/lib/validation/schemas.ts tests/unit/groups-invites-api.test.ts tests/unit/auth-otp-api.test.ts; git commit -m "feat(groups): add consent-first invites, referrals, join requests, and OTP auto-join"`

---

### Task 5: Group-Hosted Events, `GROUP_ONLY` Registration Guard, Banner URL & `@username` Scanners APIs

**Files:**
- Modify: `src/app/api/events/route.ts`
- Modify: `src/app/api/events/[eventId]/route.ts`
- Modify: `src/app/api/events/[eventId]/register/route.ts`
- Create: `src/app/api/events/[eventId]/scanners/route.ts`
- Create: `src/app/api/events/[eventId]/scanners/[scannerUserId]/route.ts`
- Test: `tests/unit/group-events-scanners-api.test.ts`

**Interfaces:**
- Consumes: `createEventSchema`, `updateEventSchema`, `addEventScannerSchema`, `isOwnedPublicMediaUrl`, `assertEventHost`, `reserve_ticket_seat`.
- Produces:
  - `POST /api/events` & `PATCH /api/events/[eventId]`: supports `groupId` (`OWNER`/`ADMIN` on non-archived group), `bannerUrl` (validated via `isOwnedPublicMediaUrl(..., "event-banners", user.id)`), and `visibility: "GROUP_ONLY"`.
  - `POST /api/events/[eventId]/register`: for `GROUP_ONLY` events, requires authenticated user, overrides `attendeeEmail` with signed-in user's verified email, passes `p_user_id = user.id`, and returns `403` when `reserve_ticket_seat` returns `GROUP_MEMBERS_ONLY`.
  - `GET /api/events/[eventId]/scanners`, `POST /api/events/[eventId]/scanners` (`{ username }`, grants `event_scanners`), `DELETE /api/events/[eventId]/scanners/[scannerUserId]` (sets `revoked_at = now()`).

- [ ] **Step 1: Write failing unit tests `tests/unit/group-events-scanners-api.test.ts`**

Test assertions (`// @vitest-environment node`):
1. `POST /api/events` rejects spoofed `bannerUrl` (`400`), rejects `groupId` where caller is not `OWNER`/`ADMIN` or group is archived (`403`), and creates group event on valid `OWNER`/`ADMIN` membership (`201`).
2. `POST /api/events/[eventId]/register` rejects unauthenticated registration on `GROUP_ONLY` event (`401`/`403`), locks `p_attendee_email` to the signed-in member's verified email even if body tries to pass another email, and maps `GROUP_MEMBERS_ONLY` to `403`.
3. `POST /api/events/[eventId]/scanners` resolves `@username` (case-insensitive) via admin client, inserts/reactivates `event_scanners` (`201`), and `DELETE` sets `revoked_at` (`200`).

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/group-events-scanners-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement event creation/registration updates and `/scanners` routes**

- Keep guest checkout for `PUBLIC`/`UNLISTED` events 100% unchanged (neutral 200 anti-enumeration preserved).
- Preserve all existing Phase 1 tests in `tests/unit/events-api.test.ts` and `tests/unit/register-recover-api.test.ts`.

- [ ] **Step 4: Verify GREEN + existing event API tests + typecheck + lint**

Run: `npx vitest run tests/unit/group-events-scanners-api.test.ts tests/unit/events-api.test.ts tests/unit/register-recover-api.test.ts; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 5**

Run: `git add src/app/api/events/ tests/unit/group-events-scanners-api.test.ts; git commit -m "feat(events): support group-hosted events, GROUP_ONLY gating, banners, and @username scanners"`

---

### Task 6: Groups Workspace UI, Public Group Page, Join Flow & Option A OTP Wiring

**Files:**
- Create: `src/components/groups/GroupsHubClient.tsx`
- Create: `src/app/dashboard/groups/page.tsx`
- Create: `src/components/groups/CreateGroupForm.tsx`
- Create: `src/app/dashboard/groups/new/page.tsx`
- Create: `src/components/groups/GroupWorkspaceClient.tsx`
- Create: `src/app/dashboard/groups/[groupId]/page.tsx`
- Create: `src/app/groups/[slug]/page.tsx`
- Create: `src/components/groups/GroupJoinClient.tsx`
- Create: `src/app/groups/join/[joinCode]/page.tsx`
- Modify: `src/app/(auth)/signup/page.tsx`
- Modify: `src/components/auth/AuthDrawer.tsx`
- Modify: `src/app/(auth)/verify-otp/page.tsx`
- Test: `tests/unit/groups-ui.test.tsx`

**Interfaces:**
- Consumes: All Task 3 & 4 Group APIs, `POST /api/uploads/image` (`kind: "group_avatar"`), `get_public_group`, `preview_group_by_join_code`, UI primitives (`Badge`, `Button`, `Modal`).
- Produces: Complete Groups workspace (`/dashboard/groups`, `/new`, `/[groupId]`), public showcase (`/groups/[slug]`), join landing (`/groups/join/[joinCode]`), and Option A `inviteCode` carry-through on `/signup`, `AuthDrawer`, and `/verify-otp`.

- [ ] **Step 1: Write failing UI tests `tests/unit/groups-ui.test.tsx`**

Test assertions:
1. `GroupsHubClient` renders user's groups, Pending Invites inbox (`Accept` calls `POST /api/groups/invites/[id]/accept`, `Decline` calls `.../decline`), and Join by Code form (`POST /api/groups/join`).
2. `GroupWorkspaceClient` shows Settings/Rotate Join Code/Delete-Archive/Ownership Transfer controls ONLY for `OWNER` (hidden for `ADMIN`), shows Member Role controls for `OWNER`/`ADMIN`, and shows Referrals/Join Requests Approve/Reject actions.
3. `VerifyOtpPage` reads `?inviteCode=GRP-DEMO-2026`, passes `inviteCode` to `POST /api/auth/verify-otp`, and renders the `groupJoinResult` banner alongside linked guest tickets.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/groups-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Groups pages/components and Option A `inviteCode` wiring**

- On `/signup` (wrapped in `<Suspense>` for `useSearchParams`), prefill `inviteCode` from `?inviteCode=` query param; forward non-empty `inviteCode` to `/verify-otp?email=...&inviteCode=...` from both `/signup` and `AuthDrawer`.
- On `/groups/join/[joinCode]`, call `preview_group_by_join_code`: if signed out, show group card with **Sign in** (`/login?next=/groups/join/[joinCode]`) and **Create account** (`/signup?inviteCode=[joinCode]`); if signed in, show one-click **Join Group** / **Request to Join**.
- Keep all pages mobile-first (`360px+`), using `bg-canvas text-ink`, `EnRow` logo -> `/dashboard` when signed in, and zero `"Organizer"` labels.

- [ ] **Step 4: Verify GREEN + auth UI tests + typecheck + lint**

Run: `npx vitest run tests/unit/groups-ui.test.tsx tests/unit/auth-profile-ui.test.tsx tests/unit/qa-fixes-ui.test.tsx; npm run typecheck; npm run lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit Task 6**

Run: `git add src/components/groups/ src/app/dashboard/groups/ src/app/groups/ "src/app/(auth)/" src/components/auth/AuthDrawer.tsx tests/unit/groups-ui.test.tsx; git commit -m "feat(ui): add Groups workspace, public group pages, join links, and OTP invite flow"`

---

### Task 7: Event Editor (`Group` + Banner + `GROUP_ONLY`), `@username` Scanners UI, Dashboard/Search/Profile Integration & Full Verification

**Files:**
- Modify: `src/components/events/EventEditorForm.tsx`
- Modify: `src/components/events/GuestCheckoutForm.tsx`
- Create: `src/components/scanner/AccountScannersManager.tsx`
- Modify: `src/app/dashboard/layout.tsx`
- Modify: `src/app/dashboard/page.tsx`
- Modify: `src/app/dashboard/events/new/page.tsx`
- Modify: `src/app/dashboard/events/[eventId]/page.tsx`
- Modify: `src/app/dashboard/events/[eventId]/attendees/page.tsx`
- Modify: `src/app/dashboard/events/[eventId]/gate-passes/page.tsx`
- Modify: `src/app/e/[slug]/page.tsx`
- Modify: `src/components/search/DirectorySearchClient.tsx`
- Modify: `src/app/u/[username]/page.tsx`
- Test: `tests/unit/group-events-ui.test.tsx`

**Interfaces:**
- Consumes: Task 5 APIs, `POST /api/uploads/image` (`kind: "event_banner"`), `can_manage_event`, updated `get_public_profile` and `search_public_directory`.
- Produces: Complete group-aware dashboard, Event Editor (Host Scope + Banner + `GROUP_ONLY`), `@username` scanner invite manager, `GROUP_ONLY` locked-email checkout, and live Groups cards on `/search` & `/u/[username]`.

- [ ] **Step 1: Write failing UI tests `tests/unit/group-events-ui.test.tsx`**

Test assertions:
1. `EventEditorForm` shows Host Scope selector (`Personal Event` vs manageable Groups), unlocks `GROUP_ONLY` visibility only when a Group is selected, and uploads event banner via `POST /api/uploads/image` (`kind: "event_banner"`).
2. `GuestCheckoutForm` with `lockedEmail="member@example.com"` renders email input prefilled and `readOnly`, submitting that exact email.
3. `AccountScannersManager` submits `@username` to `POST /api/events/[eventId]/scanners` and revokes via `DELETE /api/events/[eventId]/scanners/[userId]`.
4. `DirectorySearchClient` renders live Public Groups cards linking to `/groups/[slug]`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npx vitest run tests/unit/group-events-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement Dashboard, Event Editor, `GROUP_ONLY` `/e/[slug]`, Scanners UI, and Search/Profile Groups**

- Remove `.eq("host_id", user!.id)` across `src/app/dashboard/page.tsx` and `src/app/dashboard/events/[eventId]/{page,attendees/page,gate-passes/page}.tsx` so group `OWNER`/`ADMIN` users see and manage all group-hosted events cleanly via RLS / `can_manage_event`.
- On `src/app/e/[slug]/page.tsx`: include `"GROUP_ONLY"` in query (RLS already hides `GROUP_ONLY` from non-members -> `notFound()` 404!), render `eventRow.banner_url` cleanly when set, and pass `lockedEmail={eventRow.visibility === "GROUP_ONLY" ? user?.email : undefined}` into `GuestCheckoutForm`.
- Add `Groups` (`/dashboard/groups`) link to `src/app/dashboard/layout.tsx`.
- Wire live `groups` cards in `src/components/search/DirectorySearchClient.tsx` and `src/app/u/[username]/page.tsx` (removing PR 2A's placeholder copy).

- [ ] **Step 4: Run full PR 2B Verification Pipeline**

Run:
1. `npx supabase db lint --local --schema public` -> Expected: `No schema errors found`.
2. `npm test` -> Expected: 100% pass across all unit & UI suites.
3. `npm run test:integration` -> Expected: 100% pass across Phase 1, PR 2A, and PR 2B integration suites.
4. `npm run typecheck` -> Expected: `0` errors.
5. `npm run lint` -> Expected: `0` errors / warnings.
6. `npm run build` -> Expected: clean Next.js production build including `/dashboard/groups`, `/dashboard/groups/new`, `/dashboard/groups/[groupId]`, `/groups/[slug]`, `/groups/join/[joinCode]`.
7. Docker Gitleaks (`docker run --rm -v "c:/INTEG/EnRow:/repo:ro" zricethezav/gitleaks:latest detect --source="/repo" --config="/repo/.gitleaks.toml" --verbose --redact`) -> Expected: `no leaks found`.

- [ ] **Step 5: Commit Task 7**

Run: `git add src/components/events/ src/components/scanner/ src/components/search/ src/app/dashboard/ "src/app/e/[slug]/page.tsx" "src/app/u/[username]/page.tsx" tests/unit/group-events-ui.test.tsx tests/unit/event-editor-ui.test.tsx tests/unit/wallet-search-ui.test.tsx; git commit -m "feat(ui): wire group events, banners, @username scanners, and live Groups discovery"`
