## Summary

<!-- Briefly describe what this PR changes, why, and which v3.1 requirement or issue it addresses. -->

Closes #

---

## Type of change

- [ ] 🚀 Feature (new user-facing or API capability within the active phase)
- [ ] 🐛 Fix (bug resolution, state-machine fix, or UI correction)
- [ ] 🔐 Security / AppSec (HMAC signing, Anti-BOLA, RLS, MIME/EXIF upload hardening, rate limiting)
- [ ] 🗄️ Database / Supabase (append-only migration, atomic RPC, `pg_cron`, Storage bucket policies)
- [ ] 📱 Scanner / Check-In (`html5-qrcode`, 3-state gate feedback, Gate PINs, Undo/Manual Check-In)
- [ ] 📝 Documentation / Chore (rules, guides, config, dependency updates)
- [ ] 🧪 Tests / CI (Vitest suites, RLS tests, GitHub Actions workflows)

---

## Screenshots (UI & Mobile Scanner Changes)

<!-- Required for UI changes. Include Mobile (360px) and Desktop views where applicable. -->
<!-- STRICT RULE: Use fictional names, emails, venues, and mock e-wallet receipts only (PH RA 10173). -->

| Mobile (`360px` Viewport) | Desktop / Light & Dark |
|---|---|
| | |

---

## Database & Row-Level Security (Supabase)

- [ ] No database, RPC, or Storage policy changes
- [ ] Modifies `supabase/`:
  - [ ] Adds a **new** append-only migration in `supabase/migrations/` (merged migrations untouched)
  - [ ] Every new table enables Row-Level Security (`ENABLE ROW LEVEL SECURITY`) with explicit policies in the same migration
  - [ ] Any `SECURITY DEFINER` RPC pins `SET search_path = public, pg_temp` and enforces caller authorization
  - [ ] `npx supabase db reset` and `npx supabase db lint --schema public` pass locally with zero errors

---

## EnRow `v3.1` Security & Concurrency Invariants

- [ ] No ticketing state machine, QR cryptography, check-in, email, or upload logic modified
- [ ] Touches security/concurrency paths and preserves all applicable invariants:
  - [ ] **Cryptographic QR:** `v1.event_id.ticket_id.hmac_sig` is signed server-side and minted **strictly after** reaching `ISSUED`
  - [ ] **Atomic Capacity & TTL:** Seat holds enforce `max_capacity` atomically and release accurately on `EXPIRED` / `REJECTED` / `REVOKED`
  - [ ] **Anti-BOLA & Atomic Check-In:** Scanner is authorized for `active_event_id`, `ticket.event_id === active_event_id`, and `ISSUED -> CHECKED_IN` updates atomically
  - [ ] **Email & Anti-Enumeration:** Duplicate registrations show neutral UI; QR codes use **inline CID** or signed URLs (never Base64 `data:image/png`)
  - [ ] **Payment & Upload Hardening:** Payment proofs use a **private bucket** + short-lived Signed URLs, normalized unique per-event ref numbers, `JPEG`/`PNG`/`WEBP` magic-byte checks (**`SVG` blocked**), and EXIF stripping

---

## AI involvement

- [ ] Not AI-generated (100% human-authored)
- [ ] AI-assisted or generated (Agent: ____________)
  - [ ] I have reviewed and verified every changed line of code and documentation
  - [ ] Output complies strictly with `AGENTS.md` and repository guidelines

---

## Quality gates checklist

- [ ] `npm test` passes locally (100% pass across Vitest suites)
- [ ] `npm run typecheck` (`npx tsc --noEmit`) passes with zero errors
- [ ] `npm run lint` passes with zero errors
- [ ] `npm run build` completes cleanly with zero errors
- [ ] Zero secrets, `.env*` files, `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_HMAC_SECRET_*`, or real PII committed
- [ ] Design tokens used (no arbitrary hard-coded hex colors); mobile `360px+` scanner/wallet contrast meets WCAG AA
- [ ] Event dates store UTC in PostgreSQL and display explicit timezone (`Asia/Manila`) in UI and emails

---

## How to test

<!-- Provide concrete, step-by-step instructions to verify this change locally. -->
<!-- Refer to docs/LOCAL_TESTING_GUIDE.md for Supabase, Mailpit, and mobile scanner simulation workflows. -->

1. Checkout this branch, run `npm install`, and ensure `npx supabase start` is running.
2. Start the dev server: `npm run dev`.
3. Open `http://localhost:3000` and navigate to:
4. Verify:
