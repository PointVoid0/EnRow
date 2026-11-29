 	**EnRow**

a cross-platform and web application that ease ticketing system. It features fully online, modular ticket registration rather than physically registering. It features built-in security hash that knows your ticket is legit and can’t be duplicated or cloned by outsiders.

# **Project Requirements (Revised v3 — Phased Platform Blueprint & Scope Guardrails)**

**Scope Verdict & Core Philosophy:**  
EnRow stays focused on being a **secure, fast, Philippines-ready Event Ticketing & Check-In Platform**—not a social network. To prevent scope creep and ship a reliable system, features are split into **Phase 1 (Core MVP)**, **Phase 2 (Multi-Event & Local E-Wallet Platform)**, and **Phase 3 (Deferred / Optional Community Features)**.  
---

## **Phase 1: Core Ticketing & Anti-Cloning MVP (Build & Ship First)**

**1\. Tech Stack Lock-In (Pick One Path Before Coding):**

- [ ] **Recommended Full-Stack Path:** React / Next.js \+ FastAPI or Node.js \+ PostgreSQL / Supabase (Auth, DB, Storage) \+ Resend / SendGrid (Transactional Email) \+ html5-qrcode (Browser Scanner) \+ Leaflet / OpenStreetMap (Free Map Pinning).  
- [ ] **Lightweight Campus MVP Path:** Custom Web Form \+ Google Sheets/Apps Script (only for events under \~80–90 attendees due to Gmail's 100 emails/day limit).

**2\. Frictionless Ticket Registration & Guest-Friendly Checkout:**

- [ ] Allow **Guest / Quick Registration** (no forced full social profile just to claim a ticket) while offering optional account sign-in to sync tickets to the Home Ticket Wallet.  
- [ ] Collect only necessary attendee fields (drop Address unless mailing physical kits): Full Name, Email Address, Organization/Affiliation, Contact Number, and Ticket Tier/Session.  
- [ ] Enforce event seat capacity (unlimited or max\_capacity) with automatic registration closure or waitlist fallback.  
- [ ] Prevent duplicate registrations per email per event, offering a **"Resend My Ticket"** flow instead.  
- [ ] Show an immediate on-screen ticket confirmation / status page as backup if email delivery is delayed.

**3\. Database Schema, Payment-Aware Ticket State Machine & Cryptographic QR:**

- [ ] Implement a unified ticket lifecycle state machine:  
* **Free / Auto-Approved Events:** ISSUED \-\> CHECKED\_IN \| REVOKED  
* **Paid / Approval-Required Events:** PENDING\_PAYMENT or PENDING\_APPROVAL \-\> ISSUED (triggers QR \+ Email) \-\> CHECKED\_IN \| REJECTED \| REVOKED  
* **Email Delivery Tracking:** email\_status (PENDING \| SENT \| FAILED) \+ audit fields (created\_at, approved\_by, checked\_in\_at, checked\_in\_by).  
- [ ] Generate a random **Ticket UUID** and sign it server-side with **HMAC-SHA256** (ticket\_id.signature) **only after** the ticket reaches ISSUED status—never issue QR codes to unapproved/unpaid registrations.  
- [ ] **Verification:** Confirm tampered signatures fail validation and unapproved tickets cannot generate valid check-in tokens.

**4\. Asynchronous Automated Email Delivery:**

- [ ] Decouple database writes from email dispatch; send emails asynchronously with retry tracking.  
- [ ] Embed QR codes via **inline CID attachment** or **hosted signed URL** (never Base64 data:image/png strings, which Gmail strips).  
- [ ] Include event date/time, venue/map link, ticket tier, and a human-readable fallback Ticket Code.

**5\. Role-Protected On-Site Web Check-In Scanner & Admin Recovery:**

- [ ] Build a mobile-friendly **Staff Check-In Web View** (html5-qrcode) calling an authenticated POST /api/tickets/checkin endpoint with an **atomic conditional update** (ISSUED \-\> CHECKED\_IN) to block simultaneous cloned-screenshot scans.  
- [ ] Provide instant 3-state feedback: **Green** (Valid \+ Name/Tier), **Yellow** (Duplicate — *"Already checked in at \[Timestamp\]"*), and **Red** (Invalid / Forged / Revoked / Unpaid).  
- [ ] Include Admin Failure Recovery: fast search by Name/Email/Ticket Code, one-click **Resend Ticket**, audited **Manual Check-In Override**, ticket revocation, live counts, and CSV attendance export.

---

## 

## **Phase 2: Organizer Groups, Event Builder, Local E-Wallets & Attendee Wallet**

**6\. User Accounts, Security & Privacy-First Profiles:**

- [ ] **Account Registration (Required for Organizers/Staff, Optional for Attendees):**  
* Unique @username, Display Name, Email Address, and optional Display Picture (upload with file size/type limits and compression).  
* Password enforcement using modern standards (minimum 12 characters, breached-password check, Argon2/bcrypt hashing) \+ **6-digit Email OTP verification** with expiration (5–10 mins) and brute-force rate limiting.  
* Optional "Have a Group Invite Code?" field during onboarding (optional—never force group code entry just to sign up).  
- [ ] **Privacy-First User Profile:**  
* **Public by default:** Display Picture, Display Name, @username, and **Public Events Hosted**.  
* **Private by default (opt-in toggle only): Events Attended** and **Groups Joined** (prevents stalking and protects attendee privacy).

**7\. Organizer Groups (Workspaces for Multi-Event Teams):**

- [ ] Enable users to create **Organizer Groups** (e.g., student orgs, clubs, event teams) to manage multiple events under one hub, with group name, picture, description, and member cap (unlimited or max\_members).  
- [ ] Define clear **Group RBAC Roles:**  
* **Owner:** Full control, transfer ownership, delete group, manage Admins/Scanners/Members.  
* **Admin:** Create/edit group events, approve/reject join requests, approve ticket payments, remove non-admin members.  
* **Staff / Scanner:** Access event check-in scanner and attendee lookup only.  
* **Member:** View internal/member-only group events and submit join/event requests.  
- [ ] **Simplified, Secure Invite Flow:**  
* Generate shareable **Invite Link** or **Group Join Code** (with toggle: *Instant Join* vs. *Requires Admin/Owner Approval*).  
* Direct invite by @username or email by Owner/Admin (instant add or invite accept); member-initiated referrals route to the **Pending Approval** queue.  
* Include **Remove Member** (Owner/Admin only) and **Leave Group** (with Owner transfer guardrail so groups are never orphaned).

**8\. Full Event Creator & Philippine E-Wallet Payment Verification:**

- [ ] Allow creating either a **Personal Hosted Event** or a **Group-Hosted Event** (with visibility toggle: Public vs. Unlisted / Link-Only vs. Group Members Only).  
- [ ] Structured event metadata:  
* Event Banner/Picture (resized/compressed in object storage)  
* Location via text address \+ interactive **Map Pin** (Leaflet \+ OpenStreetMap / Nominatim to stay free without Google Maps API billing surprises)  
* Start Date/Time and End Date/Time (stored in UTC with explicit timezone display, e.g., Asia/Manila, plus validation that end \> start)  
* Description, Seat Capacity (unlimited or exact number), and **Require Approval** toggle  
- [ ] **Manual Philippine E-Wallet Payment Flow (GCash, Maya, MariBank, Gotyme, etc.):**  
* Organizer selects supported payment channel(s) and uploads their **Payment QR Image \+ Account Name \+ Mobile/Account Number**.  
* For paid tickets, attendee selects a channel, pays externally, and submits **Proof of Payment (Screenshot)** \+ **Transaction Reference Number** \-\> ticket enters PENDING\_PAYMENT.  
* Backend flags duplicate reference numbers within the same event to prevent receipt reuse scams.  
* Organizer reviews proof in an **Approval Queue** \-\> clicking **Approve** flips ticket to ISSUED, generates the signed HMAC QR, and dispatches the ticket email; clicking **Reject** sets REJECTED with an optional reason.

**9\. Home Ticket Wallet & Focused Discovery Search:**

- [ ] **Home Screen ("My Upcoming Tickets"):** Displays the logged-in user's currently registered upcoming events along with quick-tap QR tickets (and pending approval/payment badges), sorted chronologically from nearest to farthest, with a separate tab/filter for **Past Events**.  
- [ ] **Focused Global Search:**  
* Search **Public Groups** by group name.  
* Search **Public Events** by title/organizer.  
* Search **Public Organizers / Users** by display name or @username (strictly respecting profile privacy settings so private attendees aren't exposed).

---

## 

## **Phase 3: Deferred / Out-of-Scope for MVP (Move to Future Features)**

- [ ] Automated payment gateway integration (PayMongo / Xendit webhooks for instant auto-verification without manual receipt checking).  
- [ ] Full offline-first check-in sync (IndexedDB / PWA cache for zero-signal venues).  
- [ ] Social features (following users, event comments/feeds, friend activity streams).  
- [ ] Apple Wallet / Google Wallet .pkpass export and multi-day / multi-session attendance tracking.

---

# **Project Requirements (Revised v3.1 — Security, Concurrency & Operational Hardening)**

**Scope Verdict & Core Philosophy:**  
EnRow is a **secure, fast, Philippines-ready Event Ticketing & Check-In Platform**—not a social network. Version **3.1** keeps the 3-phase structure from v3.0 while patching critical concurrency, AppSec (IDOR/BOLA, XSS, enumeration), payment fraud, event lifecycle, and PH Data Privacy Act (RA 10173\) gaps discovered during architecture review.  
**Key Upgrades from v3.0 \-\> v3.1:**

* Locked into one unified full-stack architecture (dropped the non-migratable Google Sheets/Apps Script fallback).  
* Added **Seat Reservation TTL (15–30 mins)** \+ EXPIRED state to prevent overselling and unpaid seat squatting.  
* Hardened QR tokens to **versioned, event-bound HMAC signatures** (v1.event\_id.ticket\_id.hmac\_sig) \+ strict scanner-to-event authorization checks.  
* Hardened manual PH E-Wallet verification (private storage buckets with signed URLs, normalized reference-number deduplication, expected-price side-by-side display, and Owner-only payout editing).  
* Added **Event Lifecycle State Machine** (DRAFT \-\> PUBLISHED \-\> REGISTRATION\_CLOSED \-\> COMPLETED \| CANCELLED), **Solo-Event Scanner Invites**, **Guest-to-Account Retroactive Linking**, **Anti-Email Enumeration**, **Admin Undo Check-In**, **Upload Hardening**, and **PH RA 10173** privacy hygiene.

---

## **Phase 1: Core Ticketing & Anti-Cloning MVP (Build & Ship First)**

**1\. Unified Tech Stack Lock-In (No Split Tooling):**

- [ ] Lock in one cohesive full-stack architecture across Phase 1 and Phase 2: **React / Next.js** (Frontend) \+ **FastAPI or Node.js** (Backend API) \+ **PostgreSQL / Supabase** (Auth, Relational DB with RLS, Private & Public Storage) \+ **Resend or SendGrid** (Transactional Email) \+ **html5-qrcode** (In-Browser Scanner) \+ **Leaflet / OpenStreetMap** (Free Map Pinning).  
- [ ] Drop the Google Sheets / Apps Script path from production requirements so auth, RBAC, private buckets, and atomic transactions never require a rewrite.

**2\. Event Lifecycle & Frictionless Guest-Friendly Registration:**

- [ ] Implement an explicit **Event Lifecycle State Machine**: DRAFT \-\> PUBLISHED \-\> REGISTRATION\_CLOSED \-\> COMPLETED \| CANCELLED, with automated bulk attendee email notification if an event is rescheduled or cancelled.  
- [ ] Support **Guest / Quick Registration** (no forced full account creation just to claim a ticket) alongside optional account sign-in to sync tickets to the Home Ticket Wallet.  
- [ ] Collect only necessary attendee data (drop Address unless mailing physical kits): Full Name, Email Address, Organization/Affiliation, Contact Number, Ticket Tier/Session, and an explicit **PH Data Privacy Act (RA 10173\) consent checkbox**.  
- [ ] **Concurrency-Safe Seat Reservation & TTL:**  
* Enforce seat capacity (unlimited or max\_capacity) inside an atomic database transaction.  
* Paid checkouts reserve a seat for **15–30 minutes** (PENDING\_PAYMENT); once payment proof is uploaded, status transitions to PENDING\_VERIFICATION (pausing the timer).  
* Unpaid checkouts that time out automatically flip to EXPIRED and release the seat back to the pool; REJECTED or REVOKED tickets also release their seat.  
- [ ] **Anti-Email Enumeration & Recovery:** Prevent duplicate registrations per email per event without leaking attendance status in the UI—display a neutral confirmation message and dispatch a rate-limited **Ticket Recovery / Resend Link** straight to that email address.  
- [ ] Show an immediate on-screen ticket confirmation / status page as a fallback if email delivery is delayed.

**3\. Payment-Aware Ticket State Machine & Versioned Event-Bound Cryptographic QR:**

- [ ] Implement the hardened ticket lifecycle state machine:  
* **Free / Auto-Approved Events:** ISSUED \-\> CHECKED\_IN \| REVOKED  
* **Paid / Approval-Required Events:** PENDING\_PAYMENT (15–30 min seat hold) \-\> PENDING\_VERIFICATION (or PENDING\_APPROVAL) \-\> ISSUED (mints QR \+ sends email) \-\> CHECKED\_IN \| EXPIRED \| REJECTED \| REVOKED  
* **Email Delivery & Audit Tracking:** email\_status (PENDING \| SENT \| FAILED) plus created\_at, approved\_by, checked\_in\_at, checked\_in\_by, and undo\_checkin\_log.  
- [ ] Mint a random **Ticket UUID** and sign it server-side with **HMAC-SHA256** using a **versioned, event-bound payload** (v1.event\_id.ticket\_id.hmac\_sig) **only after** the ticket reaches ISSUED status—enabling future key rotation and blocking cross-event QR replay.  
- [ ] **Verification:** Confirm (a) altered signatures fail validation, (b) a valid QR from Event A is rejected at Event B's gate, (c) unpaid/expired tickets never receive signed QR payloads, and (d) expired checkouts release seats accurately under concurrent load.

**4\. Asynchronous Automated Email Delivery:**

- [ ] Decouple database writes from email dispatch; send emails asynchronously with retry tracking (email\_status) so slow mail providers never block checkout.  
- [ ] Embed QR codes via **inline CID attachment** or **hosted signed image URL** (never Base64 data:image/png strings, which Gmail strips).  
- [ ] Include event date/time (with explicit timezone, e.g., Asia/Manila), venue/map link, ticket tier, and a human-readable fallback Ticket Code.

**5\. Role-Protected On-Site Web Check-In Scanner & Admin Recovery:**

- [ ] Build a lightweight, mobile-friendly **Staff Check-In Web View** (html5-qrcode) calling an authenticated POST /api/tickets/checkin endpoint (target response latency **\< 500 ms** on mobile data).  
- [ ] **Enforce strict Anti-BOLA & Atomic Check-In Validation on every scan:**  
* Verify the authenticated scanner is explicitly authorized for active\_event\_id.  
* Verify v1.event\_id.ticket\_id.hmac\_sig signature and confirm ticket.event\_id \=== active\_event\_id.  
* Execute an **atomic conditional DB update** (ISSUED \-\> CHECKED\_IN) so simultaneous two-phone scans of a cloned screenshot only succeed once.  
- [ ] Provide instant 3-state visual \+ audio feedback: **Green** (Valid \+ Name/Org/Tier), **Yellow** (Duplicate — *"Already checked in at \[Timestamp\]"*), and **Red** (Invalid / Wrong Event / Forged / Revoked / Unpaid).  
- [ ] **Solo-Event & Gate-Day Recovery Controls:**  
* Support **Event-Scoped Scanner Invites** (assign temporary user scanners for a single personal event or issue a revocable, time-bound Gate Scanner PIN/Link valid only during event hours) so solo hosts never share account passwords.  
* Include fast attendee search (Name/Email/Ticket Code), one-click **Resend Ticket**, audited **Manual Check-In Override**, audited **Admin "Undo Check-In"** (for accidental scans), ticket revocation, live counts, and CSV attendance export.

---

## **Phase 2: Organizer Groups, Event Builder, Hardened PH E-Wallets & Attendee Wallet**

**6\. User Accounts, Retroactive Ticket Linking & Privacy-First Profiles:**

- [ ] **Account Registration (Required for Organizers/Staff, Optional for Attendees):**  
* Unique @username, Display Name, Email Address, and optional Display Picture.  
* Enforce modern password standards (minimum 12 characters, breached-password check, Argon2/bcrypt hashing) \+ **6-digit Email OTP verification** with 5–10 minute expiration and brute-force rate limiting.  
* Optional "Have a Group Invite Code?" field during onboarding (never mandatory to register).  
- [ ] **Guest-to-Account Retroactive Linking:** Upon completing 6-digit OTP email verification, automatically link any prior guest tickets matching that verified email address to the user's new user\_id so they appear immediately in the Home Ticket Wallet.  
- [ ] **Privacy-First User Profile:**  
* **Public by default:** Display Picture, Display Name, @username, and **Public Events Hosted**.  
* **Private by default (opt-in toggle only): Events Attended** and **Groups Joined** (prevents stalking and protects attendee privacy).

**7\. Organizer Groups (Workspaces for Multi-Event Teams):**

- [ ] Enable users to create **Organizer Groups** (student orgs, clubs, event teams) with group name, picture, description, and member cap (unlimited or max\_members).  
- [ ] Enforce strict **Group RBAC Roles:**  
* **Owner:** Full control, transfer ownership, delete group, manage Admins/Scanners/Members, and **exclusive authority to edit group payout/e-wallet accounts** (with audit logging).  
* **Admin:** Create/edit group events (excluding payout account edits), approve/reject join requests, verify ticket payments, remove non-admin members.  
* **Staff / Scanner:** Access event check-in scanner and attendee lookup only.  
* **Member:** View internal/member-only group events and submit join/event requests.  
- [ ] **Simplified, Secure Invite Flow:**  
* Generate shareable **Invite Link** or **Group Join Code** with a single toggle (*Instant Join* vs. *Requires Admin/Owner Approval*).  
* Owner/Admin can invite directly by @username or email; member-initiated referrals route to the **Pending Approval** queue.  
* Include **Remove Member** (Owner/Admin only) and **Leave Group** (with Owner transfer guardrail so groups are never orphaned).

**8\. Full Event Creator & Hardened Philippine E-Wallet Payment Verification:**

- [ ] Allow creating either a **Personal Hosted Event** or a **Group-Hosted Event** with visibility controls (Public, Unlisted / Link-Only, or Group Members Only).  
- [ ] Structured event metadata: Event Banner/Picture, text address \+ **Leaflet / OpenStreetMap Map Pin**, Start & End Date/Time (stored in UTC with explicit timezone display and validation that end \> start), Description, Seat Capacity, and **Require Approval** toggle.  
- [ ] **Hardened Manual PH E-Wallet Payment Flow (GCash, Maya, MariBank, GoTyme, etc.):**  
* Only the **Solo Event Host** or **Group Owner** may configure or edit payout channels (Payment QR Image \+ Account Name \+ Mobile/Account Number), triggering an audit log entry on any change.  
* For paid tickets, attendee pays externally within the 15–30 min seat-hold window and uploads **Proof of Payment (Screenshot)** \+ **Transaction Reference Number** \-\> ticket transitions from PENDING\_PAYMENT to PENDING\_VERIFICATION.  
* **Private Storage & Fraud Checks:**  
  * Store all payment proof screenshots strictly in a **private object storage bucket**, accessible only to authorized event Owner/Admins via **short-lived Signed URLs**.  
  * **Normalize Reference Numbers** (strip spaces/hyphens/punctuation, uppercase) and enforce uniqueness per event to block receipt-reuse scams.  
  * Display the **Expected Ticket Price** prominently side-by-side with the receipt image in the Approval Queue to catch underpayment/₱1 scams.  
* Clicking **Approve** flips the ticket to ISSUED, mints the versioned HMAC QR, and sends the email; clicking **Reject** sets REJECTED (with optional reason) and releases the reserved seat.

**9\. Home Ticket Wallet, Focused Search & Non-Functional Security Hygiene:**

- [ ] **Home Screen ("My Upcoming Tickets"):** Lists the logged-in user's upcoming registered events with quick-tap QR tickets (and live PENDING\_PAYMENT / PENDING\_VERIFICATION badges), sorted chronologically from nearest to farthest, with a separate **Past Events** tab.  
- [ ] **Focused Global Search:** Search **Public Groups**, **Public Events**, and **Public Organizers / Users** (strictly honoring profile privacy settings).  
- [ ] **Upload Hardening & Data Retention (RA 10173 Hygiene):**  
* Enforce server-side MIME verification on all image uploads (avatars, banners, payment proofs): allow only JPEG, PNG, and WEBP (**block SVG** to prevent Stored XSS), cap file sizes at 2–5 MB, and strip EXIF metadata.  
* Enforce **Row-Level Security (RLS)** on database tables so API queries cannot leak attendee lists or payment records across events/tenants.  
* Configure an automated retention job to **purge payment proof screenshots 30–60 days** after event completion.

---

## **Phase 3: Deferred / Out-of-Scope for MVP (Move to Future Features)**

- [ ] Automated payment gateway integration (PayMongo / Xendit webhooks for instant auto-verification without manual receipt checking).  
- [ ] Full offline-first check-in sync (IndexedDB / PWA cache for zero-signal venues).  
- [ ] Social features (following users, event comments/feeds, friend activity streams).  
- [ ] Apple Wallet / Google Wallet .pkpass export and multi-day / multi-session attendance tracking.