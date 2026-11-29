# GEMINI.md — Antigravity & Gemini Directives for EnRow (`v3.1`)

This file governs **Antigravity / Gemini** sessions in the **EnRow** repository and supplements the repository-wide standing rules in [AGENTS.md](AGENTS.md). Every contributor's AI assistant reads `AGENTS.md`; Antigravity loads **both** `AGENTS.md` and `GEMINI.md` automatically. If a summary line here ever diverges from `AGENTS.md`, `AGENTS.md` and the locked `v3.1` specification prevail and both files should be aligned.

---

## 1. EnRow `v3.1` Hard Rules (Quick-Reference Summary)

1. **Stay in branch & scope:** Never commit or push directly to `main`, force-push, or rewrite shared history. Push back actively against scope creep—EnRow is a **verified event ticketing & check-in platform, NOT a social network** (Phase 3 items like PayMongo/Xendit webhooks, social feeds, offline PWA sync, and `.pkpass` stay strictly deferred).
2. **Append-only DB & mandatory RLS:** Never edit merged files in `supabase/migrations/`. Every new table enables RLS and defines policies in the same migration (default-deny). Pin `SET search_path = public, pg_temp` on every `SECURITY DEFINER` RPC.
3. **Strict secret & `server-only` boundary:** Only `NEXT_PUBLIC_*` client-safe config may reach browser bundles. Guard `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_V1`, `RESEND_API_KEY`, and `DATABASE_URL` behind `import 'server-only'`.
4. **Cryptographic QR & check-in invariants:** Mint `v1.<event_id>.<ticket_id>.<hmac_sig>` **strictly after** reaching `ISSUED`. Enforce Anti-BOLA scanner event authorization, constant-time HMAC verification, `ticket.event_id === active_event_id`, and single-statement atomic `ISSUED -> CHECKED_IN` updates (`< 500 ms` target).
5. **Concurrency & anti-enumeration:** Enforce `max_capacity` and 15–30 minute `PENDING_PAYMENT` holds atomically; pause TTL on `PENDING_VERIFICATION`; release seats on `EXPIRED` / `REJECTED` / `REVOKED`. Return neutral UI messages on duplicate email registrations and send recovery links via email.
6. **Email & upload hardening:** Deliver QR codes via **inline CID attachments** (`Resend`) or signed URLs—**never** Gmail-stripped Base64 `data:` strings. Verify `JPEG`/`PNG`/`WEBP` magic bytes via `sharp`, **block `SVG`**, cap uploads at `2–5 MB`, and strip EXIF/GPS metadata.
7. **Hardened PH e-wallet & RA 10173 privacy:** Restrict payout edits exclusively to Solo Host or Group `Owner` (audit-logged). Store receipts in a **private bucket** (short-lived Signed URLs), normalize per-event unique reference numbers, show Expected Ticket Price beside receipts, default `Events Attended` / `Groups Joined` to private, and use **strictly fictional** PII in tests, seeds, and screenshots.
8. **Terminology clarity:**
   - **Organizer Groups** (`groups`, `group_members`) are team workspaces (`Owner`, `Admin`, `Staff / Scanner`, `Member`)—do not confuse them with PostgreSQL roles or Supabase Auth providers.
   - **`PENDING_PAYMENT`** is an active 15–30 min seat hold awaiting receipt upload; **`PENDING_VERIFICATION`** pauses the hold timer while awaiting `Owner`/`Admin` review.

---

## 2. Host & Environment Isolation Protocol

1. **Zero Host Environment Inspection:** Never execute or generate shell/PowerShell commands that dump or query host environment variables or environment drives.
2. **Safe Configuration Discovery:** Inspect variable names through committed templates (`.env.example`) and typed Zod config schemas. If verifying local machine state, SDK paths, Docker status, or port assignments requires host-environment inspection, ask the developer to check and report it manually.

---

## 3. Brainstorming Spec Persistence Mandate

Whenever the `brainstorming` skill concludes with an agreed design for a feature or subsystem, Antigravity **MUST** write and persist the complete design specification to disk at:

```text
docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md
```

before invoking `writing-plans` or writing implementation code. Never jump straight from chat agreement to implementation without persisting the design spec in `docs/superpowers/specs/` (unless the user explicitly opts out of brainstorming for a small direct task).

---

## 4. Superpowers Plan Format & Execution Choice Mandate

Whenever running the `writing-plans` skill:

1. **Canonical Header Block:**
   Every implementation plan written to `docs/superpowers/plans/YYYY-MM-DD-<topic>.md` **MUST** start with the canonical header:
   ```markdown
   > **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

   **Goal:** <Concise 1-2 sentence goal>
   **Architecture:** <High-level architectural approach>
   **Tech Stack:** Next.js (App Router, TypeScript), Supabase (PostgreSQL, RLS, Auth, Storage), Resend, Zod, Vitest
   **Spec:** [<path/to/spec>](<relative-url>)
   ```
   Audit the task coupling (shared DB state vs. independent modules) to recommend either `executing-plans` (Native) or `subagent-driven-development`.

2. **Checkbox Syntax:**
   All tasks and subtasks in the plan **MUST** use `- [ ]` markdown checkboxes.

3. **Mandatory Execution Choice Prompt:**
   Upon presenting the finished plan, ask the developer:
   > *"Please review the plan. Which execution approach would you prefer?*
   > *- **Native** — I execute the plan directly in this session, run full verification gates (`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, plus `npx supabase db reset` / `db lint` if DB changed), and prepare the changes.*
   > *- **Subagent-driven** — Fresh subagents implement independent tasks with dedicated review passes before finalizing.*
   >
   > *Does the plan look good to you, and should we proceed with **<recommended-approach>** execution?"*

---

## 5. Branch Completion & Pull Request Draft Mandate

**ONLY** when running `finishing-a-development-branch` (or when the developer explicitly asks to push / draft a PR):

1. **No Premature PR Drafts:**
   - **DO NOT** output a Pull Request template draft after `executing-plans` or routine task completion. Save PR drafting strictly for branch completion or an explicit push/PR request.
2. **Formatted PR Draft Generation:**
   - Output a complete Pull Request draft matching [.github/pull_request_template.md](.github/pull_request_template.md).
3. **Pre-Filled AI Involvement:**
   ```markdown
   ## AI involvement

   - [x] AI-assisted or generated (Agent: Antigravity / Gemini)
     - [x] I have reviewed and verified every changed line of code and documentation
     - [x] Output complies strictly with `AGENTS.md` and repository guidelines
   ```
4. **Evidence-Backed Gates & Test Steps:**
   - Check off quality gates **only** from observed command runs (`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npx supabase db reset` / `npx supabase db lint --schema public` when applicable).
   - Summarize branch commits and include concrete local test steps referencing [docs/LOCAL_TESTING_GUIDE.md](docs/LOCAL_TESTING_GUIDE.md).

---

## 6. Merged Branch & PR Form Advisory Mandate

When starting work or pushing changes on a branch whose prior PR was already merged into `main`:

1. **No Unilateral Branch Creation:** Never force-switch branches or block commits without asking.
2. **Proactive Developer Advisory:**
   Check merge ancestry (`git merge-base --is-ancestor HEAD origin/main` or PR history) and prompt:
   > *"This branch (`<branch-name>`) was already merged into `main` in a prior PR. How would you like to proceed?*
   > *1. **Stay on this branch**: Push here and use the direct compare URL + pre-filled PR draft to open/update the PR manually.*
   > *2. **Spin up a fresh branch**: Cut a new branch off `main` so GitHub shows the automatic 'Compare & pull request' banner."*
3. **If Staying on the Existing Branch:**
   - Push cleanly (never `--force` shared history), output `https://github.com/<owner>/<repo>/compare/main...<branch>?expand=1`, provide the pre-filled PR draft, and remind the developer that GitHub suppresses the automatic yellow PR banner on previously merged branch names.

---

## 7. Google Docs Specification Sync Guardrail

When reading or updating the [EnRow Specification Google Doc](https://docs.google.com/document/d/1YDpuybp9OeejQcx4QDsNk5rDHkU-GsBlei_W9ru_p7Q/edit) via the `gdocs` skill:
- Always check tabs and unresolved comments first; never perform destructive full-tab replacements if stakeholder comments exist without explicit approval.
- Always provide the validated clickable Google Docs URL when reporting spec updates.
- Never write secrets, real personal data, or private infrastructure tokens into shared documents.
- When user or the model is updating the local phase docs of the EnRow "EnRow - phase-docs.md", ensure that you save the local copy of the phase docs and merge the local update to the google docs before leaving the session.
- The local [EnRow - phase-docs] is current scope of the current updated phase, while the google doc ontains the full history and progress of the all phases.
- Never delete or change anything in the google doc unless explicitly asked by the user.