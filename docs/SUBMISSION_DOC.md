# CarePulse — Technical & Architectural Explanation (Submission Document)

> Ready to copy directly into Google Docs for final submission. All sections map 1-to-1 to the assignment submission rubric.

---

## 1. Understanding of the Business Challenges

As the healthcare and diagnostic center expanded from a single clinic to a multi-branch network serving thousands of monthly patients with dozens of specialists, manual workflows (phone calls, spreadsheets, and handwritten serial books) broke down along **three systemic fault lines**:

1. **Coordination & Concurrency Failures:** Without atomic database locking or optimistic record versioning, receptionists accidentally double-book the same doctor time slot, employees silently overwrite one another's patient/billing updates, and sudden doctor schedule emergencies force frantic manual phone trees.
2. **Real-Time Visibility & Clinical Handoff Gaps:** Waiting patients constantly interrupt reception to ask for their serial number and wait estimate, or step out and miss their turn. In diagnostics, lab technicians lack barcoded chain-of-custody tracking, reports sit undelivered because patients are never notified automatically, and returning patients must visit physically to reprint prior reports.
3. **Cross-Branch Fragmentation, Financial Leakage & Privacy Risk:** Isolated branch databases force returning patients to re-register at new branches; manual handling of consultation fees, diagnostic charges, discounts, partial payments, outstanding balances, and refunds causes accounting drift; management lacks live branch-wise telemetry; and sensitive Protected Health Information (PHI) lacks strict role isolation, encryption hygiene, and audit accountability.

---

## 2. Problems Identified & Prioritized

Rather than building twenty shallow CRUD screens, I prioritized **four deeply interconnected operational pillars** delivering maximum clinical safety, operational reliability, and financial accuracy:

1. **Priority 1 — Unified Multi-Branch Master Patient Index (MPI) & Conflict-Free Scheduling with Atomic Emergency Cascades:** Eliminates cross-branch re-registration, mathematically eliminates double-booking under parallel load, and automates doctor leave disruptions end-to-end.
2. **Priority 2 — Real-Time Live Queue Synchronization & Multi-Device Waiting Room Display:** Eliminates reception congestion and missed turns via Socket.IO live broadcasts, dynamic rolling ETAs, PHI-masked waiting-room departure boards (`/queue-board`), and mobile patient trackers.
3. **Priority 3 — Four-Eyes Diagnostic Laboratory Pipeline & Automated Email/Portal Report Delivery:** Enforces sample barcode custody, structured test entry with server-computed abnormal flags, strict separation of duties (blocking `LAB_TECH` self-approval), Pathologist SHA-256 digital sign-off, automated clinical HTML email notifications, and cross-branch printable report history.
4. **Priority 4 — Transactional Integer-Cent Billing Ledger, Optimistic Concurrency Control, Immutable Audit Trail & Executive Analytics:** Eliminates floating-point and overpayment/over-refund bugs, stops silent concurrent edits (`409 OPTIMISTIC_LOCK_CONFLICT` with snapshot diff), delivers forensic "who changed what and why" audit trails, and computes live branch-wise revenue, queue wait time, and lab turnaround-time (TAT) analytics directly from PostgreSQL.

---

## 3. Proposed Solution & Reasoning

**CarePulse** is a production-grade modular monolith (`Next.js 15` App Router + `Express.js / TypeScript / Prisma / Socket.IO` API + `Supabase PostgreSQL 17.12` / Docker PostgreSQL 16) built around **7 strictly enforced server-side roles**: `PATIENT`, `RECEPTIONIST`, `DOCTOR`, `LAB_TECH`, `PATHOLOGIST`, `FINANCE_ADMIN`, and `SUPER_ADMIN`.

Every clinical and financial department runs on a single ACID transactional backbone:
- **Booking → Billing → Email:** Reserving a doctor slot locks the doctor row, enforces the partial unique index, generates the consultation invoice in integer cents, writes an immutable audit entry, and enqueues an HTML confirmation email in the Transactional Outbox — all inside one database transaction.
- **Check-In → Live Queue → Departure Board:** Checking in a confirmed appointment atomically increments a per-branch, per-doctor daily serial counter and pushes live updates over Socket.IO to both the Obsidian TV Departure Board (`/queue-board`) and the patient's live mobile tracker.
- **Sample Collection → Four-Eyes Sign-Off → Automated Delivery:** Lab technicians barcode samples and enter results against reference schemas, but results remain hidden from patients until a `PATHOLOGIST` signs off (computing a SHA-256 integrity digest), immediately unlocking the printable report across all branches and dispatching a clinical email alert.
- **Mobile-First & Typography-First UX:** Built with `Manrope` + `DM Sans` + `IBM Plex Mono`, zero icon clutter, `Ctrl+K` command navigation, circular radial dark-mode wipe, native mobile touch-swipe queue actions (`SwipeActionRow`), 3D depth branch/queue carousels, and rolling odometer counters.

---

## 4. Important Technical & Architectural Decisions

| Architectural Decision | Business & Engineering Benefit | Trade-off / Limitation |
| :--- | :--- | :--- |
| **PostgreSQL Row Locking (`SELECT ... FOR UPDATE`) + Partial Unique Index (`uq_active_doctor_slot`)** | Double-booking is mathematically impossible even across horizontally scaled API instances, while cancelled slots become immediately rebookable without deleting historical rows. | Serializes concurrent booking writes per doctor (negligible at clinical slot throughput). |
| **Optimistic Concurrency Control (`version` + `409 Conflict`) + Out-of-Transaction Conflict Audit** | Prevents silent lost updates when two staff edit the same patient, lab order, or invoice concurrently without holding long DB locks while typing. Crucially, `CONFLICT_REJECTED` audit logs persist outside the rolled-back transaction so security/compliance conflicts are never lost. | Frontend clients must render a conflict snapshot and guide users to reload/merge (implemented directly in CarePulse's MPI editor). |
| **Transactional Outbox Pattern (`notification_outbox`) + Real Clinical Email Pipeline (`Nodemailer` / Resend / SMTP)** | Notifications commit inside the **exact same ACID transaction** as the clinical event — zero phantom emails on rollback, guaranteed retry on transient outage. Supports live **Resend API** or **SMTP** (Gmail/Brevo/SES) in production and falls back cleanly to a built-in **RFC-2822 HTML Sandbox Preview** (rendered safely in a sandboxed `<iframe sandbox="">`) with zero paid keys required. | Adds ~4s polling interval for background email dispatch (offset visually by instant Socket.IO in-app pushes and manual admin flush). |
| **Integer-Cent Billing Ledger (`*Cents`) & Append-Only `PaymentTransaction`** | Zero IEEE-754 floating-point rounding drift; row-locked invariant checks mathematically block overpayments (`400 OVERPAYMENT_BLOCKED`) and over-refunds (`400 OVER_REFUND_BLOCKED`). | Requires presentation-layer formatting (`cents / 100`). |
| **Idempotency Keys (`Idempotency-Key` header scoped per user + route)** | Safe retries under shaky clinic Wi-Fi or double-clicks on bookings, payments, and refunds replay cached responses (`X-Idempotency-Replayed: true`) and reject payload mismatches (`422`). | Requires periodic TTL pruning of `idempotency_records`. |
| **Defense-in-Depth Security (Supabase RLS + HS256 JWT + Rotating `httpOnly` Cookies + PHI Role Partitioning)** | All 20 Supabase public tables enforce Row-Level Security with zero public `anon` access (0 Security Advisor errors/warnings). Access tokens are `HS256`-pinned and memory-only (never `localStorage`); rotating refresh tokens detect reuse; `Cache-Control: no-store` protects PHI; public `/doctors` strips personal email/phone PII; `FINANCE_ADMIN` cannot access pathology reports; `DOCTOR`/`LAB_TECH`/`PATHOLOGIST` cannot access billing ledgers; strict CSP & HSTS harden both Express and Next.js. | Cross-origin cloud deployment (Vercel + Render) requires HTTPS with `COOKIE_SECURE=true` (`SameSite=None`). |

---

## 5. Business Assumptions & Trade-offs

- **Unified Patient Identity:** Normalized phone number (and optional National ID) uniquely identifies a patient across Downtown (`DTN`), Northside (`NSD`), and Westgate (`WGT`). Walk-in patients registered by reception automatically link to their existing longitudinal history if they later register online with the same phone number.
- **Zero-Cost External Provider Boundaries:** Email delivery works live with any free Resend/SMTP account **and** includes a full RFC-2822 HTML preview transport out of the box; SMS and card terminals follow the same clean provider boundary so evaluators never need paid credentials.
- **UTC Slot Normalization:** Appointment timestamps and queue dates are stored and queried in UTC for deterministic cross-region behavior, while branch timezones are stored on `branches` for future regional localization.
- **Modular Monolith over Microservices:** Chosen deliberately so cross-domain workflows (e.g., emergency doctor override + appointment flagging + outbox email enqueue + audit log) commit atomically in a single PostgreSQL ACID transaction without distributed saga complexity.

---

## 6. How CarePulse Addresses Every Selected Business Challenge

1. **Double-Booking & Availability:** Real-time slot grids evaluate branch schedules, booked slots, and emergency overrides; proven by an automated **5-way parallel booking race test** (`tests/concurrency.appointment.test.ts` — 1 succeeds `201`, 4 reject `409 SLOT_ALREADY_BOOKED`).
2. **Sudden Doctor Schedule Changes:** Atomic emergency leave overrides flag affected appointments `RESCHEDULE_REQUIRED`, enqueue patient emails & reception alerts, log `OVERRIDE_CASCADE`, and populate a one-click Recovery Queue (`tests/emergency.override-cascade.test.ts`).
3. **Waiting-Room Chaos & Missed Turns:** Public Obsidian Departure Board (`/queue-board`) and patient portal stream live token transitions and dynamic rolling ETAs with zero page refreshes (`queues.routes.ts`).
4. **Untracked Samples & Undelivered Lab Reports:** Unique branch barcodes, structured abnormal flags (`LOW`/`NORMAL`/`HIGH`/`CRITICAL`), mandatory Pathologist SHA-256 sign-off, automated HTML email notifications, and cross-branch printable reports (`tests/lab.workflow-rbac.test.ts`).
5. **Concurrent Staff Edits & Accountability:** Versioned optimistic locks catch stale updates with `409` snapshots, and immutable JSON before/after diffs are inspectable in `/dashboard/audit` (`tests/concurrency.optimistic-lock.test.ts`).
6. **Financial Discrepancies & Management Visibility:** Row-locked integer-cent ledger governs discounts, partial payments, and refunds (`tests/billing.ledger.test.ts`), while `/dashboard/analytics` computes live branch-wise revenue, receivables, queue wait times, and lab TAT.
7. **Privacy, Security & Email Delivery:** Verified end-to-end by dedicated OWASP RBAC/IDOR/PII tests (`tests/security.rbac-audit.test.ts`) and clinical HTML email XSS/outbox/open-relay tests (`tests/notifications.email-outbox.test.ts`) — **8 suites / 14 tests passing 100% live against Supabase PostgreSQL 17.12**.

---

## 7. Known Limitations & Potential Future Improvements

- **Horizontal WebSocket Scaling:** Adding `@socket.io/redis-adapter` enables multi-instance horizontal scaling of live waiting-room broadcasts without application code changes.
- **External SMS & Payment Gateway Webhooks:** Plugging Twilio (SMS) and Stripe/SSLCommerz webhooks into the existing `OutboxWorker` and `PaymentTransaction` boundaries requires zero database schema changes.
- **Clinical Interoperability & Blob Storage:** Integrating HL7/FHIR lab analyzer feeds, encrypted S3/Supabase Storage for DICOM radiology/PDF attachments, and insurance EDI claims reconciliation.
- **Scheduled Retention Jobs:** Adding a cron worker to purge expired `idempotency_records` and revoked `refresh_tokens`, plus alerting on `FAILED` outbox dead-letter rows.
- **Offline-Resilient Reception PWA:** Adding service-worker caching and queued sync for reception desks during temporary clinic internet outages.
