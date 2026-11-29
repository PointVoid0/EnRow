# 🎟️ EnRow Local Testing & Visual Gate Verification Guide

> **EnRow — Verified Event Ticketing & Fast Check-In.**

A step-by-step guide to launch, visually inspect, and security-test **EnRow (`v3.1`)** on your local machine—covering Next.js, local Supabase (PostgreSQL, RLS, Auth, Storage), local email inspection (inline CID QR attachments), Leaflet/OpenStreetMap venue pinning, and `360px` mobile check-in scanner simulation.

> [!IMPORTANT]
> **PH Data Privacy Act (RA 10173) Rule:** Always use **fictional** names, `@example.com` email addresses, synthetic mobile numbers, and mock e-wallet screenshots during local testing and PR screenshot capture. Never test with real student or attendee PII.

---

## 📋 Table of Contents
1. [Prerequisites & One-Time Setup](#1-prerequisites--one-time-setup)
2. [Launching the Application](#2-launching-the-application)
   - [Method A: Local Next.js Dev Server + Supabase Stack (Recommended)](#method-a-local-nextjs-dev-server--supabase-stack-recommended)
   - [Method B: Production Build Preview](#method-b-production-build-preview)
   - [Method C: Mobile Gate Scanner Simulation (`360px` Viewport)](#method-c-mobile-gate-scanner-simulation-360px-viewport)
3. [Day-to-Day Development & Security Simulation Workflows](#3-day-to-day-development--security-simulation-workflows)
   - [Inspecting Inline CID QR Emails & OTPs Locally](#inspecting-inline-cid-qr-emails--otps-locally)
   - [Simulating Cloned-Screenshot Double Scans (Concurrency Race)](#simulating-cloned-screenshot-double-scans-concurrency-race)
   - [Simulating Seat-Hold TTL Expiration (`PENDING_PAYMENT -> EXPIRED`)](#simulating-seat-hold-ttl-expiration-pending_payment---expired)
   - [Verifying Private Receipt Bucket & RLS Isolation](#verifying-private-receipt-bucket--rls-isolation)
4. [End-to-End Visual Feature Verification Checklist](#4-end-to-end-visual-feature-verification-checklist)
   - [Phase 1 — Core Ticketing & Anti-Cloning MVP](#phase-1--core-ticketing--anti-cloning-mvp)
   - [Phase 2 — Organizer Groups, Hardened PH E-Wallets & Attendee Wallet](#phase-2--organizer-groups-hardened-ph-e-wallets--attendee-wallet)
5. [Automated Quality Gates (Pre-PR Verification)](#5-automated-quality-gates-pre-pr-verification)
6. [Troubleshooting & Common Pitfalls](#6-troubleshooting--common-pitfalls)

---

## 1. Prerequisites & One-Time Setup

### A. Required Tools
- **Node.js:** v20 or v22 LTS (`node -v`, `npm -v`)
- **Docker Desktop:** Running in the background (required by `npx supabase start` for local Postgres, Auth, Storage, Studio, and Mailpit/Inbucket)
- **Git:** Latest stable release

Install project dependencies from the repository root:

```powershell
npm install
```

### B. Start Local Supabase Services
Ensure Docker Desktop is running, then launch the local Supabase stack:

```powershell
npx supabase start
```

When startup completes, note the local endpoints printed by the CLI:
- **API URL:** `http://127.0.0.1:54321`
- **Supabase Studio (DB, Auth & Storage UI):** `http://127.0.0.1:54323`
- **Mailpit / Inbucket (Local Email Capture):** `http://127.0.0.1:54324`

### C. Environment Configuration
Copy `.env.example` to `.env.local` (never commit `.env.local`):

- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env.local
  ```
- **macOS / Linux:**
  ```bash
  cp .env.example .env.local
  ```

Populate `.env.local` using local development keys from `npx supabase status` and a local development HMAC secret:

```ini
# Public Client-Safe Variables
NEXT_PUBLIC_APP_NAME="EnRow"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321"
NEXT_PUBLIC_SUPABASE_ANON_KEY="<local-anon-key-from-supabase-status>"

# Server-Only Secrets (NEVER prefix with NEXT_PUBLIC_)
SUPABASE_SERVICE_ROLE_KEY="<local-service-role-key-from-supabase-status>"
TICKET_HMAC_SECRET_V1="local-dev-only-32-byte-minimum-hmac-secret-change-me"
RESEND_API_KEY="re_local_mock_or_sandbox_key"
EMAIL_FROM="EnRow Local <tickets@enrow.local>"
```

---

## 2. Launching the Application

### Method A: Local Next.js Dev Server + Supabase Stack (Recommended)
*Best for active full-stack development with Fast Refresh.*

1. Confirm local Supabase is running (`npx supabase status`).
2. Start the Next.js development server:
   ```powershell
   npm run dev
   ```
3. Open `http://localhost:3000` in Chrome, Edge, or Brave.

---

### Method B: Production Build Preview
*Best for catching SSR/hydration issues, `server-only` boundary leaks, and route performance before opening a PR.*

1. Build and start the optimized production server:
   ```powershell
   npm run build
   npm run start
   ```
2. Open `http://localhost:3000` and confirm zero console errors, broken Leaflet marker icons, or slow API responses.

---

### Method C: Mobile Gate Scanner Simulation (`360px` Viewport)
*On-site event staff operate the check-in scanner on mobile phones over cellular data in dim indoor venues or bright outdoor gates.*

1. Launch the app (`npm run dev`) and open `http://localhost:3000` in Chrome or Edge.
2. Open **Developer Tools** (`F12` or `Ctrl + Shift + I` / `Cmd + Option + I`).
3. Toggle the **Device Toolbar** (`Ctrl + Shift + M` / `Cmd + Shift + M`) and test at:
   - **Samsung Galaxy S20 / Android Gate Phone:** `360px × 800px`
   - **iPhone 14 / 15:** `390px × 844px`
4. Optionally throttle network in the **Network** tab to **Fast 4G / Slow 4G** and verify `POST /api/tickets/checkin` responds in **`< 500 ms`**.
5. Grant browser camera access on `http://localhost:3000` (modern browsers treat `localhost` as a secure context for `getUserMedia` / `html5-qrcode`).

---

## 3. Day-to-Day Development & Security Simulation Workflows

### Inspecting Inline CID QR Emails & OTPs Locally
1. Open local **Mailpit / Inbucket** at `http://127.0.0.1:54324` (or check the local email dev sink when testing Resend sandbox mode).
2. Trigger a free ticket registration, paid ticket approval, 6-digit signup OTP, or duplicate-registration Ticket Recovery flow.
3. Inspect the raw HTML source of the delivered ticket email and verify:
   - The QR image uses `src="cid:ticket-qr"` (with a matching `Content-ID` PNG attachment) or a hosted signed URL—**never** `src="data:image/png;base64,..."`.
   - Event start/end times explicitly display `Asia/Manila` (e.g., `Nov 29, 2026, 2:00 PM – 5:00 PM PHT (Asia/Manila)`).
   - A human-readable fallback Ticket Code is visible below the QR.

### Simulating Cloned-Screenshot Double Scans (Concurrency Race)
1. Issue a valid test ticket (`status = 'ISSUED'`) and copy its `v1.<event_id>.<ticket_id>.<hmac_sig>` QR payload.
2. Open two side-by-side staff scanner sessions authenticated for that event (or fire two concurrent `POST /api/tickets/checkin` requests in a test script).
3. Submit the identical QR token simultaneously:
   - **Exactly one** request must return **Green (`VALID`)** and set `checked_in_at` / `checked_in_by`.
   - The competing scan (and all subsequent scans) must return **Yellow (`ALREADY_CHECKED_IN`)** showing the exact first check-in timestamp.

### Simulating Seat-Hold TTL Expiration (`PENDING_PAYMENT -> EXPIRED`)
1. Create a paid test event with `max_capacity = 1`.
2. Complete guest checkout without uploading a receipt (`status = 'PENDING_PAYMENT'`). Confirm a second guest sees the event as **Sold Out / Seats Currently Held**.
3. Trigger the expiration job/RPC in Supabase Studio SQL Editor (or advance hold expiry in a local test) and confirm:
   - The timed-out ticket transitions to `EXPIRED`.
   - The single seat returns immediately to available inventory for the next registrant.
   - Uploading a payment proof *before* timeout transitions the ticket to `PENDING_VERIFICATION` and prevents TTL expiration.

### Verifying Private Receipt Bucket & RLS Isolation
1. Upload a mock JPEG/PNG e-wallet screenshot (`<= 5 MB`) for a `PENDING_PAYMENT` ticket.
2. In **Supabase Studio → Storage** (`http://127.0.0.1:54323`), confirm the object sits in the **private** payment-proofs bucket.
3. Attempt to fetch the raw object URL in an incognito window without a valid Signed URL—confirm access is **denied (`400`/`403`)**.
4. Log in as a different user unrelated to the event and confirm API/RLS queries return zero rows for another organizer's attendees or receipts.

---

## 4. End-to-End Visual Feature Verification Checklist

### Phase 1 — Core Ticketing & Anti-Cloning MVP

- [ ] **Event Lifecycle State Machine:**
  - [ ] Organizer transitions event across `DRAFT → PUBLISHED → REGISTRATION_CLOSED → COMPLETED | CANCELLED`.
  - [ ] `DRAFT`, `REGISTRATION_CLOSED`, and `CANCELLED` events reject new public ticket checkouts server-side.
  - [ ] Rescheduling or cancelling a `PUBLISHED` event queues attendee notification emails.
- [ ] **Frictionless Guest Checkout & Anti-Enumeration:**
  - [ ] Guest registers without creating an account using Full Name, Email (`@example.com`), Organization, Contact Number, Tier, and **RA 10173** consent checkbox (no residential `Address` prompt).
  - [ ] Submitting the same email twice for the same event displays a **neutral confirmation message** (no attendance leak) and sends a rate-limited Ticket Recovery email.
  - [ ] On-screen confirmation page displays immediate status (and fallback QR if `ISSUED`).
- [ ] **Cryptographic QR Integrity:**
  - [ ] `ISSUED` tickets produce `v1.<event_id>.<ticket_id>.<hmac_sig>`.
  - [ ] `PENDING_PAYMENT` / `PENDING_VERIFICATION` / `REJECTED` / `EXPIRED` / `REVOKED` tickets **never** return a signed QR payload.
  - [ ] Flipping a single character in `<hmac_sig>` or scanning Event A's QR on Event B's scanner returns **Red (`INVALID` / `WRONG_EVENT`)**.
- [ ] **On-Site Web Check-In Scanner & Gate Recovery:**
  - [ ] Scanner unauthorized for `active_event_id` is rejected with `403 Forbidden` (Anti-BOLA).
  - [ ] **Green State:** Valid `ISSUED` scan plays success tone and displays Attendee Name, Organization, and Tier.
  - [ ] **Yellow State:** Repeat scan plays warning tone and displays *"Already checked in at [Timestamp]"*.
  - [ ] **Red State:** Tampered, wrong-event, unpaid, or revoked QR plays error tone with clear rejection reason.
  - [ ] Solo-event scanner invite or time-bound Gate PIN grants scan-only access during event hours and stops working immediately upon revocation.
  - [ ] Admin lookup by Name/Email/Ticket Code, **Resend Ticket**, audited **Manual Check-In Override**, audited **Undo Check-In** (`undo_checkin_log`), **Revoke Ticket**, live capacity counters, and **CSV Export** all function accurately.

---

### Phase 2 — Organizer Groups, Hardened PH E-Wallets & Attendee Wallet

- [ ] **User Accounts, 6-Digit OTP & Retroactive Linking:**
  - [ ] Account registration enforces `@username` uniqueness, `>= 12`-character password + breached-password check, and expiring **6-digit Email OTP** with brute-force rate limiting.
  - [ ] Completing OTP verification automatically links prior guest tickets matching that verified email into the user's **Home Ticket Wallet**.
  - [ ] Public profile displays only Avatar, Display Name, `@username`, and Public Events Hosted; `Events Attended` and `Groups Joined` remain **private by default**.
- [ ] **Organizer Groups & Strict RBAC:**
  - [ ] `Owner`, `Admin`, `Staff / Scanner`, and `Member` permissions match `v3.1` boundaries.
  - [ ] Only Group `Owner` (never `Admin`) can add or edit group e-wallet payout channels, recording an audit log entry.
  - [ ] Group `Owner` cannot leave a group without transferring ownership first (zero orphaned groups).
- [ ] **Event Builder, Leaflet Map & Hardened Manual PH E-Wallets:**
  - [ ] Leaflet + OpenStreetMap map renders crisp tiles, places/drags venue pins cleanly, and validates `end_at > start_at`.
  - [ ] Uploading an `.svg` file renamed to `.png` is **blocked server-side** via magic-byte check; valid `JPEG`/`PNG`/`WEBP` (`<= 5 MB`) uploads succeed with EXIF metadata stripped.
  - [ ] Duplicate e-wallet reference numbers (e.g., `1234-5678 90` vs. `1234567890`) within the same event are rejected after normalization.
  - [ ] Approval Queue renders **Expected Ticket Price** side-by-side with the short-lived Signed URL receipt image; **Approve** mints QR + dispatches email, while **Reject** releases the reserved seat.
- [ ] **Home Ticket Wallet & Discovery Search:**
  - [ ] Home Wallet sorts upcoming tickets chronologically with quick-tap QR modals and live status badges, separate from **Past Events**.
  - [ ] Global Search returns Public Events, Public Groups, and Public Organizers without leaking private attendee history.

---

## 5. Automated Quality Gates (Pre-PR Verification)

Run every check below from the repository root before opening or updating a Pull Request:

```powershell
# 1. Unit & Integration Tests (HMAC, state machines, ref normalization, Zod schemas)
npm test

# 2. Strict TypeScript Check
npm run typecheck

# 3. ESLint Code Quality Check
npm run lint

# 4. Production Next.js Build Check
npm run build

# 5. Supabase Migration Replay & Schema/RLS Lint (required whenever supabase/ changes)
npx supabase db reset
npx supabase db lint --schema public
```

---

## 6. Troubleshooting & Common Pitfalls

| Symptom | Root Cause | Solution |
|---|---|---|
| **`npx supabase start` fails to connect to Docker** | Docker Desktop daemon is not running. | Launch **Docker Desktop**, wait for the engine indicator to turn green, and rerun `npx supabase start`. |
| **`html5-qrcode` camera fails to open on a physical phone over LAN IP** | Mobile browsers block `navigator.mediaDevices.getUserMedia` on insecure `http://192.168.x.x` origins (only `http://localhost` or `https://` is allowed). | Test on desktop DevTools (`http://localhost:3000`), use USB port-forwarding (`chrome://inspect` → Port Forwarding `3000`), or run Next.js with `--experimental-https` for local LAN phone testing. |
| **Leaflet venue map shows gray squares or misaligned pins** | Map container mounted without an explicit CSS height or inside a collapsed modal/tab, or Next.js SSR attempted to import `window` from `leaflet`. | Import the map component dynamically with `ssr: false`, give the map wrapper an explicit height (e.g., `h-72`), and trigger `map.invalidateSize()` when opening modals/tabs. |
| **Ticket QR image missing in Gmail / webmail tests** | QR image was embedded as a `data:image/png;base64,...` string instead of an inline CID attachment. | Attach the PNG buffer via Resend `attachments: [{ filename: 'ticket-qr.png', content: buffer, contentId: 'ticket-qr' }]` and reference `<img src="cid:ticket-qr" />`. |
| **`42501: new row violates row-level security policy` or empty query results** | Missing RLS policy for the active role, or attempting a privileged write with the anon client instead of a verified RPC / server client. | Inspect policies in `supabase/migrations/`, run `npx supabase db reset`, and verify tenant/event authorization in Supabase Studio's RLS tester. |
| **Port `3000` or `54321` already in use** | Another Next.js server or another project's Supabase container stack is running. | Stop the other Supabase project with `npx supabase stop --all` (or stop the lingering Node server) before starting EnRow. |
