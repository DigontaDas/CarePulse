# CarePulse — End-to-End System & Business Workflow Guide

Use this guide to understand (and walk reviewers or interviewers through) how every department, database transaction, real-time event, and security control operates across **CarePulse**.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  User["Browser / Phone / Waiting-Room TV\n(Next.js 15 · App Router · Edge Security Middleware)"]
  API["Express.js REST API + Socket.IO\n(CSRF Guard · Sanitizer · Rate Limiter · HS256 JWT · 7-Role RBAC · Idempotency)"]
  DB[("Supabase PostgreSQL 17.12\n20 RLS-Locked Tables · Row Locks · Partial Unique Index · Optimistic Locks")]
  Outbox["Transactional Outbox Worker\n(Resend / SMTP / RFC-2822 HTML Email + Socket.IO Push)"]

  User <-->|"HTTPS JSON + httpOnly Cookie + WebSocket"| API
  API <-->|"ACID Prisma Transactions"| DB
  DB -->|"PENDING Outbox Rows"| Outbox
  Outbox -->|"Branded HTML Email + Live Toast"| User
```

**Core Design Principle:** Every critical action writes the business state, financial ledger row, notification outbox row, and immutable `AuditLog` diff inside **one PostgreSQL ACID transaction**. If anything fails halfway through, PostgreSQL rolls back everything cleanly — zero orphaned invoices, zero phantom emails, zero double-bookings.

---

## 2. End-to-End Clinical & Business Workflows

### Workflow A — Unified Patient Onboarding & Cross-Branch Identity (MPI)
1. **Walk-in or Online Registration:** A patient registers online at `/register` (or reception registers them at `/dashboard/patients`).
2. **Global Deduplication:** Phone numbers are normalized (`normalizePhone`) and checked globally across **Downtown (`DTN`)**, **Northside (`NSD`)**, and **Westgate (`WGT`)**.
   - If a walk-in patient registered at Downtown later creates an online account using the same phone number, CarePulse automatically **links** their existing UHID (`CP-2026-XXXXXX`) and clinical history instead of creating a duplicate!
3. **Concurrent Staff Edit Protection:** Every `PatientProfile` carries an integer `version` column. If two receptionists at different branches open the same chart at `v1` and both click Save:
   - First save succeeds (`v1 → v2`) and writes an `UPDATE` audit diff.
   - Second save is rejected with **`409 OPTIMISTIC_LOCK_CONFLICT`** returning the latest server snapshot so the user reloads instead of silently overwriting clinical allergies — and a **`CONFLICT_REJECTED`** audit entry is durably persisted *outside* the rolled-back transaction.

### Workflow B — Conflict-Free Scheduling & Atomic Doctor Emergency Cascade
1. **Dynamic Slot Discovery (`GET /doctors/:id/slots`):** Computes real-time open slots by merging the doctor's weekly branch schedule, active bookings, and any emergency overrides.
2. **Zero Double-Booking (`POST /appointments`):**
   - Acquires a PostgreSQL row lock (`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`).
   - Protected by a **database-level partial unique index** (`uq_active_doctor_slot` on `(doctor_id, slot_start) WHERE status IN ('CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION')`).
   - Even if 5 patients click Book at the exact same millisecond, **exactly 1 gets `201 Created`** and **4 get `409 SLOT_ALREADY_BOOKED`**.
   - Atomically creates the `Appointment`, generates the consultation `Invoice` (integer cents), enqueues a confirmation **HTML Email**, and logs `AuditLog`.
   - Protected by **`Idempotency-Key`** (persisted *before* flushing HTTP `201`) so shaky Wi-Fi retries never create duplicate bookings.
3. **Doctor Emergency Leave Override (`POST /doctors/:id/overrides`):**
   - If a doctor declares an emergency leave window (`09:00–13:00`), one atomic transaction blocks new bookings in that window (`409 DOCTOR_UNAVAILABLE_OVERRIDE`), flips every overlapping `CONFIRMED` visit to `RESCHEDULE_REQUIRED`, enqueues automated **patient HTML emails** + **reception alerts**, broadcasts over Socket.IO, and populates Reception's **One-Click Recovery Queue** on `/dashboard/appointments`.

### Workflow C — Real-Time Clinical Queue & Obsidian Departure Board
1. **Concurrency-Safe Check-In (`POST /appointments/:id/check-in`):** Reception clicks **Check In** → PostgreSQL `INSERT ... ON CONFLICT DO UPDATE RETURNING` atomically issues gapless per-branch, per-doctor daily serial numbers (`#1`, `#2`, `#3`…).
2. **Live State Machine (`PATCH /queues/:id/status`):**
   - Transitions strictly validated: `WAITING → CALLED → IN_CONSULTATION → COMPLETED` (plus `SKIPPED` / `NO_SHOW` → `WAITING`).
   - Rolling ETA blends the doctor's baseline duration with today's observed consultation times.
   - Every transition pushes immediately via Socket.IO (with automatic 10-second polling fallback if WebSockets drop) to:
     - **Waiting-Room TV Departure Board (`/queue-board`):** Midnight Obsidian board masking patient names for public privacy (`Amina R.`) with an acoustic **NOW CALLING** vermilion beacon.
     - **Patient Mobile Portal (`/dashboard`):** Live odometer serial tracker (`Your Serial #3 · Now Serving #1 · ~20m ETA`).
     - **Staff Console (`/dashboard/queue`):** Touch-swipeable mobile cards (swipe right → `Call Next` / `Start Consult`, swipe left → `Skip`).

### Workflow D — Self-Service Store Checkout & Four-Eyes Diagnostic Lab Pipeline
1. **Buying Preventive Bundles or Lab Panels (`/dashboard/store` & Landing `#pricing`):**
   - Visitors or logged-in patients browse **3 Preventive Health Bundles** (`10%–15%` server-calculated bundle savings) or individual tests (`CBC`, `TSH`, `HbA1c`, `Lipid Panel`, `LFT`).
   - `POST /billing/self-checkout` computes every dollar strictly from PostgreSQL `LabTestCatalog` (preventing price tampering), atomically creates all `LabOrder`s (`ORDERED`), generates the `Invoice`, records instant payment (`CARD` / `MOBILE_BANKING` / `INSURANCE`) or `PAY_AT_CLINIC`, broadcasts to the lab bench, and dispatches an **HTML Email Receipt**.
2. **Four-Eyes Laboratory Separation (`/dashboard/lab`):**
   - `LAB_TECH` collects the sample (`SAMPLE_COLLECTED` + unique branch barcode `SMP-DTN-...`), starts bench processing (`PROCESSING`), enters numeric readings (server auto-flags `LOW` / `NORMAL` / `HIGH` / `CRITICAL`), and routes to `PENDING_REVIEW`.
   - **`LAB_TECH` is strictly blocked (`403`) from self-approving reports.**
   - `PATHOLOGIST` reviews observed values vs reference intervals and either returns for revision (`REVISION_REQUIRED`) or signs off (`APPROVED`) — generating a tamper-evident **SHA-256 report digest**, automatically dispatching a **Lab Report Ready HTML Email**, and unlocking the cross-branch printable PDF report for the patient.
   - Patients can NEVER see unpublished draft values (`403 REPORT_NOT_PUBLISHED`) or another patient's report (`403 IDOR_BLOCKED`).

### Workflow E — Transactional Billing Ledger, Patient Self-Pay & Branch Analytics
1. **Row-Locked Integer-Cent Ledger (`/dashboard/billing`):**
   - All money is stored as integer cents (`totalCents`, `paidCents`, `refundedCents`, `balanceDueCents`).
   - Patients can click **`Pay Online Now`** (`POST /billing/invoices/:id/self-pay`, IDOR-protected) for partial or full settlement.
   - Receptionists collect counter payments; only `FINANCE_ADMIN` / `SUPER_ADMIN` can authorize discounts (optimistic-locked) or audited refunds (hold-to-confirm, over-refund blocked with `400 OVER_REFUND_BLOCKED`).
2. **Live Executive Analytics (`/dashboard/analytics` & `/dashboard`):**
   - Aggregates live PostgreSQL data across branches: net revenue, receivables (AR), collection rate, avg queue wait time, avg lab turnaround time (TAT), and branch-by-branch scorecards — zero manual spreadsheet compilation.

### Workflow F — Two-Step Verified Profile Deletion & Privacy Governance
1. **Profile & Privacy (`/dashboard/profile`):** Any user can update their contact info or trigger **Two-Step Confirmed Account Deletion (`DELETE /auth/me`)**:
   - **Step 1:** Review impact (cancels future booked appointments, revokes all refresh tokens, anonymizes PII per GDPR while preserving clinical/financial audit foreign keys) + check consent box.
   - **Step 2:** Type exact confirmation phrase **`DELETE MY ACCOUNT`** + enter current account password (`bcrypt`-verified) + hold confirmation button.
   - **Sole Admin Protection:** Blocks deleting the last remaining `SUPER_ADMIN` (`400 LAST_ADMIN_PROTECTED`).

---

## 3. Recommended 5-Minute Live Judge Walkthrough
1. **Landing Page (`/`):** Click **Buy Bundle →** on the *Cardiac & Metabolic Bundle* → redirects cleanly into `/login?next=/dashboard/store?package=CARDIO-MET`.
2. **Patient (`patient@carepulse.health`):** Click 1-click launch → complete checkout on `/dashboard/store` → see confirmed Invoice + Lab Orders + open **Inbox → Preview Email** to inspect the rendered HTML receipt → check live **Serial #3 Queue Tracker** on `/dashboard` → print the signed **Lipid Panel** report on `/dashboard/lab`.
3. **Receptionist (`reception.downtown@carepulse.health`):** Check in a confirmed booking on `/dashboard/appointments` → watch `/queue-board` update in real time → test optimistic lock conflict on `/dashboard/patients` by editing a patient with a lowered `expectedVersion`.
4. **Doctor (`doctor@carepulse.health`):** Advance a patient in `/dashboard/queue` → declare an Emergency Leave Override on `/dashboard/doctors` → verify affected bookings automatically enter Reception's Recovery Queue.
5. **Lab Tech (`labtech@carepulse.health`) → Pathologist (`pathologist@carepulse.health`):** Enter results as Lab Tech (cannot approve) → switch to Pathologist → sign off with SHA-256 digest → report unlocks instantly.
6. **Super Admin (`admin@carepulse.health`):** Switch branches in `/dashboard` Command Home → inspect `/dashboard/analytics` charts → inspect JSON before/after diffs & dispatch a live test email in `/dashboard/audit`.
