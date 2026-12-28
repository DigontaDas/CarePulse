# CarePulse — Technical & Architectural Explanation (Submission Document)

> Ready to copy directly into Google Docs for final submission.

---

## 1. Understanding of the Business Challenges

As the healthcare and diagnostic business scaled from a single clinic to a multi-branch operation serving thousands of monthly patients with dozens of doctors, manual workflows (spreadsheets, phone calls, and handwritten registers) broke down along **three systemic fault lines**:

1. **Coordination & Concurrency Failures:** Without atomic scheduling locks or shared record versioning, reception desks double-book doctor slots, staff overwrite one another's edits silently, and sudden doctor schedule changes trigger frantic manual phone trees.
2. **Real-Time Visibility & Handoff Gaps:** Patients lack visibility into live queue progress (causing constant reception interruptions and missed turns) and diagnostic report readiness (causing undelivered reports and unnecessary physical return visits). Meanwhile, labs lack clear chain-of-custody tracking from sample collection to authorized pathologist sign-off.
3. **Cross-Branch Fragmentation, Financial Leakage & Privacy Risk:** Isolated branch records force returning patients to re-register, manual billing across consultation fees, diagnostic tests, discounts, partial payments, and refunds creates reconciliation errors, and management lacks live branch-wise performance telemetry—all while sensitive medical data lacks strict role-based isolation and accountability.

---

## 2. Problems Identified & Prioritized

Rather than building twenty shallow CRUD screens, I prioritized **four deeply interconnected operational pillars** that solve the highest-cost patient safety, operational throughput, and financial integrity risks:

1. **Priority 1 — Unified Multi-Branch Patient Identity (MPI) & Conflict-Free Scheduling with Emergency Cascades:** Eliminates re-registration across branches, mathematically prevents double-booking under simultaneous requests, and automates doctor leave disruptions.
2. **Priority 2 — Real-Time Live Queue Management & Waiting Room Synchronization:** Eliminates reception serial inquiries and missed consultations through zero-refresh Socket.IO updates, dynamic ETAs, and PHI-safe waiting-room displays.
3. **Priority 3 — Four-Eyes Diagnostic Lab Lifecycle & Digital Report Publishing:** Enforces sample barcode custody, structured test entry with automatic abnormal flags, mandatory Pathologist approval (blocking Technician self-approval), automated patient delivery, and cross-branch printable report history.
4. **Priority 4 — Transactional Billing Ledger, Optimistic Concurrency Control, Immutable Audit Trail & Branch Analytics:** Guarantees zero floating-point or overpayment/over-refund drift, stops silent concurrent edits via `409 Conflict` resolution, provides complete "who changed what and why" forensics, and gives leadership real-time branch-wise operational & lab turnaround-time (TAT) metrics.

---

## 3. Proposed Solution & Reasoning

**CarePulse** is a modular monolith full-stack web platform (`Next.js 15` frontend + `Express.js / TypeScript / Prisma / Socket.IO` API + `PostgreSQL 16` database) organized around 7 strictly enforced roles: `PATIENT`, `RECEPTIONIST`, `DOCTOR`, `LAB_TECH`, `PATHOLOGIST`, `FINANCE_ADMIN`, and `SUPER_ADMIN`.

Why these workflows work together seamlessly:
- Booking an appointment atomically locks the doctor slot **and** generates the consultation invoice.
- Checking a patient in atomically mints a gapless daily serial token **and** broadcasts live updates to both the public TV board (`/queue-board`) and the patient's mobile portal.
- Ordering a lab test creates the sample workflow **and** bills the diagnostic fee; once the Pathologist signs off, the report becomes immutable (SHA-256 digest), is immediately unlocked across all branches, and triggers a patient alert via the Transactional Outbox.
- Every state change feeds directly into live Branch Analytics and the append-only Audit Trail without manual spreadsheet compilation.

---

## 4. Important Technical & Architectural Decisions

| Decision | Benefit | Trade-off / Limitation |
| :--- | :--- | :--- |
| **PostgreSQL Partial Unique Index + `SELECT ... FOR UPDATE`** | Double-booking is impossible even across horizontally scaled API containers, while cancelled slots become rebookable immediately without deleting history. | Row locking serializes simultaneous bookings per doctor (negligible at clinical slot volume, though huge burst traffic would benefit from queue/partitioning). |
| **Optimistic Concurrency Control (`version` + `409 Conflict`)** | Prevents silent lost updates when two staff edit a patient chart, lab order, or invoice concurrently—without holding long-lived DB locks while a user types in a form. | Clients must handle `409` responses gracefully by presenting the latest snapshot for reload/merge (implemented directly in the CarePulse UI). |
| **Transactional Outbox Pattern (`notification_outbox`)** | Notifications are written inside the **same ACID transaction** as the clinical/financial event. If a transaction fails halfway, zero phantom notifications are sent; if delivery fails transiently, retries handle recovery. | Adds slight polling latency (~4s in default worker) compared to fire-and-forget direct calls; solved visually by combining immediate Socket.IO emits with durable outbox persistence. |
| **Integer-Cent Financial Ledger & Append-Only `PaymentTransaction`** | Zero IEEE-754 floating-point drift; full audit history of partial payments, discounts, and refunds; row-locked invariant checks block overpayments and over-refunds. | Requires formatting conversion (`cents / 100`) at the presentation boundary. |
| **Idempotency Keys (`Idempotency-Key` header)** | Network timeouts or double-clicks on booking, payment, or refund submissions safely replay cached responses instead of duplicating clinical or financial records. | Requires periodic TTL cleanup of expired `idempotency_records`. |
| **JWT Access + Rotating Hashed `httpOnly` Refresh Cookies** | Access tokens stay short-lived (15m, memory-only, immune to XSS localStorage theft), while rotating refresh cookies detect token replay/theft and revoke sessions automatically. | Cross-domain production deployments (e.g., Vercel + Render) require `COOKIE_SECURE=true` and `SameSite=None` over HTTPS. |
| **Four-Eyes RBAC + IDOR Guards + Defense-in-Depth Security** | `LAB_TECH` cannot approve reports (`403`); `PATIENT` cannot read unpublished drafts (`403`) or other patients' records (`403 IDOR_BLOCKED`); branch staff (`RECEPTIONIST`/`LAB_TECH`/`PATHOLOGIST`) are branch-isolated on reschedules, cancellations, overrides, and report reads; constant-time dummy `bcrypt.compare` prevents login email enumeration; production enforces ≥32-char JWT secrets; strict Helmet CSP + `X-Frame-Options: DENY` + `X-Content-Type-Options: nosniff` headers harden both API and Next.js. | Slightly stricter UX for staff needing cross-branch actions, intentionally controlled via `SUPER_ADMIN` escalation. |

---

## 5. Business Assumptions & Trade-offs

- **Unified Patient Identity:** Normalized phone number (and optional National ID) uniquely identifies a patient across all branches. Walk-in patients registered by reception automatically link to their existing clinical history when they later self-register online with the same phone number.
- **Simulated External Providers:** SMS/Email delivery and POS/card terminals are modeled via realistic provider boundaries and the live **Transactional Outbox Inspector**, avoiding paid third-party API keys while preserving production retry/audit mechanics.
- **Slot Timezone Normalization:** Appointment slots and queue dates are stored and computed in UTC for deterministic cross-environment consistency, with branch timezone metadata stored on `branches` for future regional localization.
- **Modular Monolith vs. Microservices:** Chosen intentionally to guarantee ACID multi-entity transactions (e.g., emergency override + booking updates + outbox + audit log in one commit) without distributed saga overhead at current multi-branch scale.

---

## 6. How CarePulse Addresses the Selected Challenges

1. **Double-Booking & Doctor Availability:** Real-time slot grids reflect active schedules, existing bookings, and emergency overrides; proven by an automated 5-way parallel booking concurrency test (`concurrency.appointment.test.ts`).
2. **Emergency Schedule Disruptions:** A single atomic action flags impacted bookings, queues patient & reception notifications, and surfaces a one-click Recovery Queue (`emergency.override-cascade.test.ts`).
3. **Waiting-Room Congestion:** Both the public TV display (`/queue-board`) and authenticated patient dashboard update live via Socket.IO with rolling dynamic ETAs derived from actual consultation durations.
4. **Diagnostic Sample Tracking & Delivery:** Every sample receives a unique branch barcode, structured parameter flags (`LOW`/`NORMAL`/`HIGH`/`CRITICAL`), mandatory Pathologist SHA-256 sign-off, automatic outbox alerts, and a printable cross-branch clinical report (`lab.workflow-rbac.test.ts`).
5. **Concurrent Staff Edits & Accountability:** Versioned optimistic locks catch stale updates (`concurrency.optimistic-lock.test.ts`), and every critical action is inspectable with side-by-side before/after JSON diffs in `/dashboard/audit`.
6. **Billing Accuracy & Executive Visibility:** Row-locked integer-cent ledger enforces all payment/discount/refund invariants (`billing.ledger.test.ts`), while `/dashboard/analytics` presents live branch-wise revenue, receivables, queue wait times, and lab turnaround times.

---

## 7. Known Limitations & Potential Future Improvements

- **Horizontal WebSocket Scaling:** Currently uses an in-memory Socket.IO adapter; scaling to multiple API instances would simply add the official `@socket.io/redis-adapter`.
- **Real Transport Adapters:** Plugging Twilio (SMS), Resend/SES (Email), and Stripe/SSLCommerz (Payments) into the existing `OutboxWorker` and `PaymentTransaction` boundaries requires zero schema changes.
- **Clinical Interoperability & Document Storage:** Integrating HL7/FHIR lab analyzer feeds, S3/GCS encrypted PDF/DICOM imaging storage, and insurance EDI claims processing.
- **Automated Outbox Dead-Letter & Scheduled Cleanup:** Adding a cron/worker job to prune expired `idempotency_records` and `refresh_tokens`, plus alerting on `FAILED` outbox rows.
- **Offline-Resilient Branch Reception:** Progressive Web App (PWA) caching for reception desks during temporary clinic ISP outages.
