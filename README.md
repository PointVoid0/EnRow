# EnRow

> **EnRow — Verified Event Ticketing & Fast Check-In.**

## Overview Description

**EnRow** (*Entry + Row*) is a secure, fast, Philippines-ready **Event Ticketing & On-Site Check-In Platform** built for student organizations, university clubs, solo hosts, and local event teams.

Unlike fragile spreadsheet-and-form workflows that encode raw emails into easily forged QR codes, EnRow issues **versioned, event-bound HMAC-SHA256 cryptographic tickets** backed by **concurrency-safe PostgreSQL seat reservations** and **atomic single-use gate validation** (`< 500 ms` target latency on mobile data). It supports frictionless guest registration alongside hardened manual Philippine e-wallet verification (**GCash, Maya, MariBank, GoTyme**, etc.) while strictly honoring the **Philippine Data Privacy Act of 2012 (RA 10173)**.

> **Core Product Guardrail:** EnRow is an **event ticketing and gate-operations platform—NOT a social network**. Attendee checkout stays low-friction, personal attendance history stays private by default, and anti-fraud invariants are enforced server-side.
>
> **Project Status:** Architecture specification (`v3.1`) is locked. Repository governance and pre-checklist baselines are established; **Phase 1 (Core MVP)** implementation is next.

---

## Overview Features

Features are structured into strict delivery phases to prevent scope creep and guarantee security invariants before scaling.

### Phase 1: Core Ticketing & Anti-Cloning MVP (Build & Ship First)
- **Event Lifecycle State Machine:** Structured transitions (`DRAFT → PUBLISHED → REGISTRATION_CLOSED → COMPLETED | CANCELLED`) with automated bulk attendee email notifications on reschedule or cancellation.
- **Frictionless Guest Checkout & Concurrency-Safe Capacity:** Optional account sign-in (no forced social signup just to claim a ticket), minimal PII collection with explicit **RA 10173** consent, atomic seat capacity enforcement, and **15–30 minute seat-hold TTLs** (`PENDING_PAYMENT → PENDING_VERIFICATION` or `EXPIRED`).
- **Anti-Email Enumeration & Ticket Recovery:** Neutral UI responses on duplicate event registrations paired with rate-limited **Ticket Recovery / Resend Links** sent directly to the registrant's email.
- **Versioned Cryptographic QR Tickets:** Server-minted `v1.event_id.ticket_id.hmac_sig` tokens generated **strictly after** a ticket reaches `ISSUED` status—blocking forgery, unpaid QR access, and cross-event QR replay.
- **Asynchronous Transactional Email Delivery:** Decoupled email dispatch with `email_status` (`PENDING | SENT | FAILED`) retry tracking, `Asia/Manila` timestamps, human-readable fallback Ticket Codes, and **inline CID QR attachments** (never Gmail-stripped Base64 `data:` strings).
- **Role-Protected Mobile Web Scanner & Gate Recovery:** In-browser camera check-in (`html5-qrcode`) enforcing Anti-BOLA scanner authorization, atomic conditional check-in (`ISSUED → CHECKED_IN`) against cloned screenshots, 3-state visual/audio feedback (**Green / Yellow / Red**), solo-event scanner invites / time-bound Gate PINs, fast attendee lookup, audited Manual Override, audited **Admin Undo Check-In**, and CSV attendance export.

### Phase 2: Organizer Groups, Event Builder, Hardened PH E-Wallets & Attendee Wallet
- **Privacy-First Accounts & Retroactive Ticket Linking:** `@username` profiles with `>= 12`-character breached-password checks, **6-digit Email OTP** verification, automatic linking of prior guest tickets upon email verification, and private-by-default `Events Attended` and `Groups Joined`.
- **Organizer Groups & Strict RBAC:** Multi-event workspaces for orgs/clubs with `Owner`, `Admin`, `Staff / Scanner`, and `Member` roles, toggleable invite links/codes (*Instant Join* vs. *Requires Approval*), owner-transfer guardrails, and **Owner-exclusive payout account authority**.
- **Full Event Builder & Free Venue Mapping:** Personal or Group-hosted events (`Public`, `Unlisted / Link-Only`, `Group Members Only`) with interactive **Leaflet + OpenStreetMap** venue pins and UTC timestamp validation (`end > start`).
- **Hardened Manual PH E-Wallet Verification:** Support for **GCash, Maya, MariBank, GoTyme**, and local transfers with private receipt storage (short-lived Signed URLs), normalized per-event unique reference numbers, and side-by-side **Expected Ticket Price** comparison in the Approval Queue to catch underpayment (`₱1`) and receipt-reuse scams.
- **Home Ticket Wallet & Focused Discovery:** Chronological upcoming ticket wallet with quick-tap QRs and live payment/verification badges, plus privacy-respecting search across Public Events, Public Groups, and Public Organizers.

### Phase 3: Explicitly Deferred (Out of Scope Until Phase 1 & 2 Ship)
- Automated payment gateway webhooks (PayMongo / Xendit)
- Full offline-first IndexedDB / PWA gate synchronization
- Social networking features (followers, event comments, activity feeds)
- Apple Wallet / Google Wallet `.pkpass` exports and multi-day session tracking

---

## Tech Stack

### Recommended Unified Architecture (`v3.1` Locked)

EnRow uses a **Unified Full-Stack TypeScript Architecture** centered on **Next.js (App Router) + Supabase (PostgreSQL, Auth, Storage) + Resend**.

| Layer | Recommended Technology | Architectural Rationale |
|---|---|---|
| **Frontend & Backend API** | **Next.js (App Router, React 19, TypeScript)** | Single runtime and end-to-end type safety (`Supabase types → Zod → Route Handlers → UI`). Eliminates dual-server setup, CORS overhead, and duplicate schema maintenance compared to a split Python/Node stack while keeping `< 500 ms` check-in endpoints fast. |
| **Styling & UI** | **Tailwind CSS v4 + Lucide React** | Mobile-first (`360px+`), high-contrast gate scanner and wallet interfaces using design tokens with light/dark support. |
| **Database & Concurrency** | **Supabase (PostgreSQL + Atomic RPCs + `pg_cron`)** | ACID transactions and row-level locking for concurrency-safe `max_capacity` holds, single-winner `ISSUED → CHECKED_IN` updates, strict **Row-Level Security (RLS)**, and scheduled `pg_cron` jobs for 15–30 min `EXPIRED` seat release and 30–60 day receipt purging. |
| **Authentication** | **Supabase Auth** | Supports 6-digit Email OTP verification, session management, and password security (`>= 12` chars + HaveIBeenPwned breached-password protection) while keeping guest checkout frictionless. |
| **Object Storage** | **Supabase Storage (Public & Private Buckets)** | Separates public event banners/avatars from strictly **private** payment proof screenshots served only to authorized Owners/Admins via short-lived Signed URLs. |
| **Cryptography & Upload Security** | **Node.js `crypto` (HMAC-SHA256) + `sharp` + `qrcode`** | Native server-side `v1.event_id.ticket_id.hmac_sig` signing, magic-byte MIME verification (`JPEG`/`PNG`/`WEBP` only; blocks `SVG`), image compression, and complete EXIF/GPS metadata stripping. |
| **Transactional Email** | **Resend + React Email** | Reliable SPF/DKIM delivery with native `contentId` **inline CID QR attachments** so Gmail and mobile mail clients never strip ticket QRs (permanently replacing quota-limited Google Apps Script `MailApp`). |
| **On-Site QR Scanner** | **`html5-qrcode` + Web Audio API** | Zero-install mobile browser camera scanning with instant Green/Yellow/Red visual and audio gate feedback. |
| **Maps & Geocoding** | **Leaflet + React-Leaflet + OpenStreetMap / Nominatim** | Free interactive venue pinning and address lookup without Google Maps API billing risk. |
| **Validation, Testing & CI** | **Zod + Vitest + ESLint + GitHub Actions** | Runtime boundary validation, deterministic unit/integration testing for state machines and cryptography, and automated CI quality gates. |

---

## Team

**Lead Architect & Maintainer:** [Lead Architect Name Placeholder]

**EnRow Engineering Team:**
- [Team Member 1 Name Placeholder]
- [Team Member 2 Name Placeholder]
- [Team Member 3 Name Placeholder]
- [Team Member 4 Name Placeholder]

> Team members are listed with their consent. Never commit personal email addresses, student ID numbers, mobile phone numbers, or personal e-wallet account details to this repository.

---

## Project Documentation

- [CONTRIBUTING.md](CONTRIBUTING.md) — Branch protection, pull request discipline, and repository safety
- [AGENTS.md](AGENTS.md) — EnRow `v3.1` architectural, cryptographic, and RA 10173 privacy invariants
- [docs/Local Testing Guide.md](docs/Local%20Testing%20Guide.md) — Local Supabase, Mailpit, and verification instructions

---

## GitHub Repo Rules

### Branching, Reviews & Migrations
1. **Protected `main`:** Never commit or push directly to `main`. Work in scoped feature/fix branches (`feat/<area>-<topic>`, `fix/<topic>`, `sec/<topic>`, `docs/<topic>`, `chore/<topic>`).
2. **Pull Request Discipline:** Keep PRs focused (under ~400 changed lines when practical), complete `.github/pull_request_template.md`, declare any AI assistance honestly, and pass all CI checks before merge.
3. **Human & Security Review:** Every PR requires peer approval. Any PR modifying `supabase/migrations/`, RLS policies, HMAC signing, check-in RPCs, or payment verification requires Lead Architect review.
4. **Append-Only Migrations:** Never edit an already-merged file in `supabase/migrations/`. Every new table must enable RLS and define policies in the same migration.

### Public & Shared Repository Safety

#### Safe to commit
- Application source code with zero embedded secrets or real personal data
- Database migrations, RPC definitions, and Row-Level Security policies
- `.env.example` containing mock placeholder values only
- UI screenshots and test fixtures populated strictly with **fictional** people, organizations, venues, and mock receipts
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` **only** where intended for client configuration and backed by tested RLS policies *(the anon key is never treated as a security boundary)*

#### Never commit or paste into PRs, issues, or prompts
- `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, JWT secrets, or personal access tokens
- `TICKET_HMAC_SECRET_V1` (or any QR/Gate PIN signing keys) and `RESEND_API_KEY`
- `.env`, `.env.local`, `.env.production`, private keys, or credential dumps
- Real attendee names, emails, contact numbers, student numbers, or real GCash/Maya/MariBank/GoTyme QR images and transaction receipts

Always inspect staged changes before pushing:

```powershell
git diff --cached
```

If a secret is ever committed, **deleting the file in a new commit is not enough**—immediately rotate the compromised key/secret, scrub Git history, and notify the Lead Architect.

---

## Security and Privacy

EnRow handles attendee registration records, entry credentials, and manual payment proofs. Every contribution must uphold these `v3.1` invariants:

- **Cryptographic Anti-Forgery:** QR codes encode `v1.event_id.ticket_id.hmac_sig` signed server-side with HMAC-SHA256 and are minted **only** when a ticket reaches `ISSUED`.
- **Anti-BOLA & Atomic Gate Check-In:** Check-in endpoints verify that the authenticated scanner is authorized for `active_event_id`, validate `ticket.event_id === active_event_id`, and execute an atomic conditional update (`ISSUED → CHECKED_IN`) so cloned screenshots fail on simultaneous scans.
- **Anti-Enumeration:** Duplicate event registrations return a neutral confirmation screen and send recovery links exclusively via rate-limited email.
- **Hardened Payment Verification:** Payout details are editable **only** by the Solo Event Host or Group Owner (with audit logging). Payment proof screenshots live in a **private Storage bucket** accessed via short-lived Signed URLs, with normalized reference-number uniqueness per event.
- **Upload Sanitization:** Server-side magic-byte checks permit only `JPEG`, `PNG`, and `WEBP` (`2–5 MB` max), explicitly **blocking `SVG`** (Stored XSS vector) and stripping EXIF/GPS metadata via `sharp`.
- **Philippine Data Privacy Act of 2012 (RA 10173):** Collects minimal PII (no residential `Address` field) with explicit consent, defaults `Events Attended` and `Groups Joined` to **private**, and purges payment proof screenshots **30–60 days** after event completion.

To report a security vulnerability, contact the Lead Architect privately. Never open a public GitHub issue containing exploit details, signing keys, or user data.

---

## Contributing Rules

Read [CONTRIBUTING.md](CONTRIBUTING.md) before starting development. AI coding assistants must also comply with [AGENTS.md](AGENTS.md).

1. Branch off `main` using the project naming conventions in [CONTRIBUTING.md](CONTRIBUTING.md).
2. Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `sec:`, `docs:`, `test:`, `refactor:`, `chore:`).
3. Run all quality gates locally (`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, plus `npx supabase db reset` & `npx supabase db lint --schema public` for DB changes).
4. Submit a PR using [.github/pull_request_template.md](.github/pull_request_template.md) with fictional-data screenshots for UI changes.

---

## Local Testing Guide

For full environment setup, local Supabase + Mailpit email inspection (inline CID QR testing), mobile `360px` gate scanner simulation, and end-to-end visual QA checklists, follow [docs/Local Testing Guide.md](docs/Local%20Testing%20Guide.md).

Quick start once dependencies and Docker Desktop are installed:

```powershell
Copy-Item .env.example .env.local
npx supabase start
npm install
npm run dev
```

Open `http://localhost:3000` for the web app and `http://127.0.0.1:54324` (Supabase Mailpit/Inbucket) to inspect locally delivered ticket and OTP emails.
