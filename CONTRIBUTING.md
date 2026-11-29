# Contributing to EnRow

Welcome to **EnRow — Verified Event Ticketing & Fast Check-In**.

Before writing code or opening a pull request, read:
- [README.md](README.md) for project scope, phased features, and secret safety
- [EnRow v3.1 Specification (Google Docs)](https://docs.google.com/document/d/1YDpuybp9OeejQcx4QDsNk5rDHkU-GsBlei_W9ru_p7Q/edit) for locked architecture requirements
- [docs/LOCAL_TESTING_GUIDE.md](docs/LOCAL_TESTING_GUIDE.md) for local startup, mobile scanner testing, and quality gates

> **Using an AI coding assistant?** Every AI agent (GitHub Copilot, Cursor, Claude Code, Codex, Kiro, Antigravity, Gemini) **must** follow [AGENTS.md](AGENTS.md). Antigravity / Gemini sessions also follow [GEMINI.md](GEMINI.md).

---

## 1. Prerequisites

### Windows 11 + PowerShell
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Docker.DockerDesktop      # Required for local Supabase stack
```

### macOS / Linux
Install **Node.js 20 or 22 LTS**, **Git**, and **Docker Desktop** (or Docker Engine + Compose) via `brew`, `nvm`, or your system package manager.

Use the Supabase CLI via `npx supabase ...` so every contributor runs the exact pinned CLI version from `package.json`.

---

## 2. Branch Protection & Naming

`main` is strictly protected. **Never commit or push directly to `main`.**

| Change Type | Branch Pattern | Example |
|---|---|---|
| Feature | `feat/<area>-<topic>` | `feat/tickets-hmac-qr-minting` |
| Bug Fix | `fix/<area>-<topic>` | `fix/scanner-duplicate-yellow-state` |
| Security / AppSec | `sec/<topic>` | `sec/receipt-mime-exif-strip` |
| Database / RLS | `feat/db-<topic>` or `fix/db-<topic>` | `feat/db-atomic-seat-hold-rpc` |
| Docs / Chore / Tests | `docs/<topic>`, `chore/<topic>`, `test/<topic>` | `docs/pre-checklist-governance` |

**Standard `<area>` tags:** `auth`, `events`, `tickets`, `scanner`, `groups`, `payments`, `wallet`, `db`, `email`, `ui`.

- Keep one logical task per branch/worktree.
- Fetch and sync cleanly with `origin/main` before opening a PR. Never force-push shared branches.

---

## 3. Commit Messages

Format all commit messages using [Conventional Commits](https://www.conventionalcommits.org/):
`feat:`, `fix:`, `sec:`, `refactor:`, `test:`, `docs:`, `chore:`, `ci:`.

```text
feat(scanner): enforce anti-BOLA event check and atomic check-in RPC
fix(payments): normalize e-wallet reference numbers before uniqueness check
docs(guide): add mobile 360px scanner verification steps
```

---

## 4. Pull Requests & Review Rules

- Fill out every applicable section in [.github/pull_request_template.md](.github/pull_request_template.md).
- **Honest AI Disclosure:** Declare whether AI tools assisted or generated code, name the agent, and personally read and verify every changed line before requesting review.
- **Focused Scope:** Aim to keep PRs under **~400 changed lines** (excluding lockfiles or generated Supabase types). Do not bundle Phase 2 or deferred Phase 3 features into Phase 1 tickets.
- **UI & Scanner Screenshots:** Any UI change requires desktop and mobile (`360px` viewport) screenshots using **strictly fictional data**.
- **Required Approvals:**
  - Automated CI checks must pass with zero errors.
  - At least **one teammate** must review and approve; authors do not self-merge unapproved PRs.
  - **Lead Architect review is mandatory** for any PR touching `supabase/migrations/`, RLS policies, `SECURITY DEFINER` RPCs, HMAC signing, check-in validation, or payment proof storage/verification.

---

## 5. Database, Migrations & RLS Rules (`supabase/`)

1. **Append-Only Migrations:** Files inside `supabase/migrations/` are immutable once merged into `main`. Never edit a merged migration—create a new timestamped migration instead.
2. **Mandatory Row-Level Security:** Every new table in `public` **must** run `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and define explicit policies in the **same migration** (default-deny).
3. **Hardened `SECURITY DEFINER` RPCs:** Use `SECURITY DEFINER` functions strictly where atomic cross-row locks or controlled privilege elevation are required (e.g., atomic seat holds, atomic check-in, verified OTP guest-ticket linking), and always pin `SET search_path = public, pg_temp`.
4. **Local Verification Before Push:** Whenever `supabase/` changes, run:

   ```powershell
   npx supabase start
   npx supabase db reset
   npx supabase db lint --schema public
   ```

---

## 6. Automated Quality Gates

Run all verification checks locally before opening or updating a PR:

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

All four gates (plus Supabase reset/lint when database files change) must complete with **zero errors**.

---

## 7. Secrets, Uploads & PH RA 10173 Data Hygiene

- **Zero Secrets in Git:** Never commit `.env`, `.env.local`, `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_V1`, `RESEND_API_KEY`, or database passwords. Keep `.env.example` updated with safe mock placeholders whenever a new variable is introduced.
- **Client vs. Server Boundary:** Only client-safe public configuration may use `NEXT_PUBLIC_*`. Signing secrets, Resend keys, and Supabase service-role clients must live in modules guarded by `import 'server-only'`.
- **Fictional Data Only (RA 10173):** Never place real student names, emails, phone numbers, organization rosters, or real GCash/Maya/MariBank/GoTyme QR codes and receipts into seed scripts, tests, screenshots, PR descriptions, or AI prompts.
- **Emergency Secret Rotation:** If a credential or signing key is ever committed or pasted publicly, notify the Lead Architect immediately. Deleting the file in a follow-up commit does **not** remediate exposure—the secret must be revoked/rotated and purged from Git history.
