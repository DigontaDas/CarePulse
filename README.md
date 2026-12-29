# CarePulse — Multi-Branch Healthcare & Diagnostic Center Operations Platform

[![CarePulse CI](https://github.com/DigontaDas/CarePulse/actions/workflows/ci.yml/badge.svg)](https://github.com/DigontaDas/CarePulse/actions/workflows/ci.yml)
[![Security Hygiene](https://github.com/DigontaDas/CarePulse/actions/workflows/security.yml/badge.svg)](https://github.com/DigontaDas/CarePulse/actions/workflows/security.yml)
![Next.js 15](https://img.shields.io/badge/Next.js-15-04392C?style=flat-square)
![Express + Prisma](https://img.shields.io/badge/Express%20%2B%20Prisma-PostgreSQL%2017-0E7490?style=flat-square)
![Tests](https://img.shields.io/badge/Vitest-9%20Suites%20%7C%2017%20Passed-16A34A?style=flat-square)

**CarePulse** is a full-stack, transaction-safe multi-branch healthcare and diagnostic center operations platform built to eliminate double-booked appointments, waiting-room chaos, untracked diagnostic samples, manual accounting errors, silent concurrent record overwrites, and fragmented cross-branch patient data.

> All patient records, staff profiles, diagnostic results, and financial entries in this repository are **100% fictional**.

---

## Live Production Deployment

| Surface | Live URL |
| :--- | :--- |
| **Web Application (Next.js 15 on Vercel)** | https://carepulse-web-seven.vercel.app |
| **7-Role One-Click Evaluator Login** | https://carepulse-web-seven.vercel.app/login |
| **Public Waiting-Room Queue TV Board** | https://carepulse-web-seven.vercel.app/queue-board |
| **Interactive Swagger API Docs (39 Endpoints)** | https://carepulse-api.vercel.app/api/docs |
| **OpenAPI 3.0.3 JSON Spec (Postman-Importable)** | https://carepulse-api.vercel.app/api/docs.json |
| **Production API & Supabase DB Health Check** | https://carepulse-api.vercel.app/api/health |

---

## Core Engineering Highlights

| Business Problem | CarePulse Engineering Solution |
| :--- | :--- |
| **Double-booked appointment slots** | PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) + custom partial unique index (`uq_active_doctor_slot` on `(doctor_id, slot_start) WHERE status IN ('CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION')`) + `Idempotency-Key` middleware |
| **Doctor emergency schedule changes** | Atomic override transaction that blocks the window, transitions affected bookings to `RESCHEDULE_REQUIRED`, enqueues SMS/In-App `NotificationOutbox` alerts, writes `AuditLog`, broadcasts Socket.IO events, and populates Reception's one-click Recovery Queue |
| **Waiting-room congestion & missed turns** | Concurrency-safe daily serial token counter (`INSERT ... ON CONFLICT DO UPDATE RETURNING`) + real-time Socket.IO broadcasts to `/queue-board` (PHI-masked TV display) and patients' live mobile tracker with rolling dynamic ETA |
| **Untracked samples & undelivered lab reports** | Four-Eyes diagnostic pipeline (`ORDERED → SAMPLE_COLLECTED [barcode] → PROCESSING → PENDING_REVIEW → APPROVED / REVISION_REQUIRED`). `LAB_TECH` cannot self-approve (`403`); `PATHOLOGIST` digitally signs with a SHA-256 digest and automatically dispatches branded clinical HTML emails (Resend / SMTP / built-in RFC-2822 Sandbox Preview) + printable cross-branch reports |
| **Simultaneous employee edits overwriting data** | Optimistic Concurrency Control (`version` integer column) returning `409 OPTIMISTIC_LOCK_CONFLICT` with the latest server snapshot & UI conflict resolution banner, backed by an append-only `AuditLog` capturing before/after JSON diffs and `X-Request-Id` |
| **Financial & billing discrepancies** | Integer-cent (`*Cents`) financial ledger with row-locked invoice mutations, authorized discounts, partial payments, overpayment blocking, audited refunds with over-refund protection, and idempotent payment/refund retries |
| **Cross-branch patient re-registration** | Unified Master Patient Index (`PatientProfile`) with global `UHID` and unique normalized `phone` / `nationalId` deduplication shared across Downtown (`DTN`), Northside (`NSD`), and Westgate (`WGT`) |
| **Privacy & unauthorized access** | JWT access tokens + rotating hashed `httpOnly` refresh cookies (with reuse detection), strict 7-role server-side RBAC, branch-scoping guards, IDOR ownership checks, Zod request validation, Helmet, and rate limiting |

---

## Tech Stack

- **Frontend (`apps/web`):** Next.js 15 (App Router, TypeScript), Tailwind CSS v4, Socket.IO Client, Recharts, Lucide Icons
- **Backend (`apps/api`):** Node.js, Express.js (TypeScript), Prisma ORM, Socket.IO, Zod, `bcryptjs`, `jsonwebtoken`, OpenAPI 3.0 / Swagger UI
- **Database:** PostgreSQL 16+ (Docker Compose included for instant local setup)
- **Automated Testing:** Vitest + Supertest (unit + real PostgreSQL concurrency, optimistic locking, RBAC/IDOR, billing ledger, and emergency override cascade tests)

---

## Local Setup Instructions

### Prerequisites
- **Node.js** `>= 20` (tested on Node 24) & **npm**
- **Docker Desktop** (for one-command PostgreSQL 16 on port `5433`) **OR** any PostgreSQL 16+ database URL (e.g., local PostgreSQL, Neon, or Supabase)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/DigontaDas/CarePulse.git carepulse
cd carepulse
npm install
```

### 2. Configure Environment Files
Copy the sample env files:
```bash
# Backend
cp apps/api/.env.example apps/api/.env

# Frontend
cp apps/web/.env.example apps/web/.env.local
```
> If you are using a hosted PostgreSQL database (Neon/Supabase) or a local PostgreSQL instance on port `5432`, update `DATABASE_URL` inside `apps/api/.env`.

### 3. Start PostgreSQL & Run Migrations + Fictional Seed
If using Docker Compose (maps PostgreSQL 16 to port `5433` to avoid colliding with local port `5432`):
```bash
docker compose up -d
```
Apply Prisma migrations (including the custom PostgreSQL partial unique index) and seed realistic multi-branch data:
```bash
npm run db:generate
npm run db:deploy
npm run db:seed
```

### 4. Start API & Web Servers
Open two terminals (or run in separate panes):
```bash
# Terminal 1 — Express API + Socket.IO + Swagger (http://localhost:4000)
npm run dev:api

# Terminal 2 — Next.js Clinical Workspace (http://localhost:3000)
npm run dev:web
```

- **Web App:** `http://localhost:3000`
- **Public Waiting-Room Live Queue TV Board:** `http://localhost:3000/queue-board`
- **Interactive Swagger API Docs:** `http://localhost:4000/api/docs`
- **Raw OpenAPI 3.0 Spec (Postman-importable):** `http://localhost:4000/api/docs.json`
- **Health Check:** `http://localhost:4000/api/health`

---

## Demo Credentials (7 Implemented Roles)

All seeded demo accounts use the password **`CarePulse@2026`** (and can also be launched with a single click from the `/login` Role Evaluator):

| Role | Email | Branch Scope | Recommended Walkthrough |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `admin@carepulse.health` | All 3 Branches | View Branch Analytics, Audit Trail JSON diffs, and Transactional Outbox Inspector |
| **Patient** | `patient@carepulse.health` | Unified MPI (`CP-2026-100001`) | Check live personal Queue Tracker (`Serial #3`), book a slot, view & print approved Lipid Panel report |
| **Receptionist** | `reception.downtown@carepulse.health` | Downtown (`DTN`) | Register/search cross-branch MPI patients, check patients into Live Queue, manage Emergency Recovery Queue, collect partial payments |
| **Doctor** | `doctor@carepulse.health` | Downtown & Northside | Call/start/complete consultations on Live Queue, order diagnostic lab tests, trigger an Emergency Leave Override Cascade |
| **Lab Technician** | `labtech@carepulse.health` | Downtown (`DTN`) | Collect sample barcode (`LAB-2026-0004`), enter structured HbA1c results (`LAB-2026-0003`) & route to Pathologist |
| **Pathologist** | `pathologist@carepulse.health` | Downtown (`DTN`) | Review `PENDING_REVIEW` CBC order (`LAB-2026-0002`), request revision or digitally sign & publish (SHA-256) |
| **Finance Admin** | `finance@carepulse.health` | Downtown (`DTN`) | Apply authorized discounts, collect partial payments, and issue audited refunds on the integer-cent ledger |

---

## Running Automated Tests

Ensure PostgreSQL is running, migrations are deployed, and seed data is loaded (`npm run db:deploy && npm run db:seed`), then run:

```bash
npm test
```

### What the Test Suite Proves
1. **`tests/unit.domain.test.ts`** — Pure unit tests for financial status derivation, phone normalization, PHI name masking, SHA-256 report digest integrity, and PostgreSQL unique constraint translation.
2. **`tests/concurrency.appointment.test.ts`** — Fires **5 parallel booking requests (`Promise.all`)** for the exact same doctor slot and asserts **exactly 1 succeeds (`201`)** while **4 fail (`409 SLOT_ALREADY_BOOKED`)**, verifies cancellation releases the slot via the partial unique index, and verifies `Idempotency-Key` safe replay (`X-Idempotency-Replayed: true`).
3. **`tests/concurrency.optimistic-lock.test.ts`** — Simulates two employees editing the same patient at version `V` simultaneously; asserts one succeeds (`v+1`), the second fails with `409 OPTIMISTIC_LOCK_CONFLICT` carrying the latest server snapshot, and verifies both `UPDATE` and `CONFLICT_REJECTED` entries appear in `AuditLog`.
4. **`tests/lab.workflow-rbac.test.ts`** — Verifies the full Four-Eyes sample lifecycle, blocks Lab Tech self-approval (`403`), blocks patients from viewing unpublished drafts (`403 REPORT_NOT_PUBLISHED`), blocks cross-patient IDOR access (`403 IDOR_BLOCKED`), and verifies Pathologist SHA-256 sign-off unlocks the report.
5. **`tests/billing.ledger.test.ts`** — Verifies server-side integer-cent arithmetic, discount validation, partial payments, idempotent payment replay, overpayment rejection (`400 OVERPAYMENT_BLOCKED`), RBAC refund restriction (`403`), over-refund rejection (`400 OVER_REFUND_BLOCKED`), and audited refunds.
6. **`tests/emergency.override-cascade.test.ts`** — Verifies atomic emergency leave cascade: flags overlapping bookings `RESCHEDULE_REQUIRED`, writes `SCHEDULE_OVERRIDE_ALERT` outbox notifications, logs `OVERRIDE_CASCADE` audit entry, and blocks new bookings inside the window (`409 DOCTOR_UNAVAILABLE_OVERRIDE`).
7. **`tests/security.rbac-audit.test.ts`** — Verifies OWASP security controls: unauthenticated blocks (`401`), strict Helmet CSP & `Cache-Control: no-store` PHI headers, public doctor PII redaction, cross-branch isolation (`403 CROSS_BRANCH_DENIED`), least-privilege role partitioning across billing & clinical lab endpoints, and patient privilege escalation blocks (`403`).
8. **`tests/notifications.email-outbox.test.ts`** — Verifies branded clinical HTML email rendering, strict XSS escaping, Transactional Outbox email dispatch (`PENDING → SENT` with `Message-ID` & `htmlPreview`), transport status inspection, and open-relay protection (`403` for non-admin external recipients).
9. **`tests/commerce-and-profile.test.ts`** — Verifies server-authoritative preventive bundle checkout (`10%–15%` savings, `LabOrder` creation, `PAID` invoice, `Idempotency-Key` replay), patient invoice self-pay IDOR protection (`403 IDOR_BLOCKED`), two-step verified profile deletion (`DELETE MY ACCOUNT` phrase + password verification + PII anonymization + slot release), and sole Super Admin lockout protection (`400 LAST_ADMIN_PROTECTED`).

### Email Notifications Configuration (Optional Live Delivery)
Out of the box, CarePulse dispatches clinical emails through the **Transactional Outbox** using a built-in **Nodemailer RFC-2822 Sandbox Preview** (viewable right inside the **Inbox → Preview Email** or **Audit & Email Outbox** panel). To deliver live emails to real inboxes, add either of these to `apps/api/.env` (or Vercel environment variables):
- **Resend API:** `RESEND_API_KEY="re_..."` + `SMTP_FROM="CarePulse Alerts <alerts@yourdomain.com>"`
- **Any SMTP Provider (Gmail App Password, Brevo, Mailgun, SES):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

---

## API Docs & Database Schema (ERD)

- **Live Swagger UI:** https://carepulse-api.vercel.app/api/docs (local: `http://localhost:4000/api/docs`)
- **OpenAPI 3.0.3 JSON (Postman-importable):** https://carepulse-api.vercel.app/api/docs.json
- **Prisma Schema:** [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma)

```mermaid
erDiagram
    Branch ||--o{ User : employs
    Branch ||--o{ PatientProfile : registers_home
    Branch ||--o{ DoctorSchedule : hosts
    Branch ||--o{ DoctorScheduleOverride : scopes
    Branch ||--o{ Appointment : schedules
    Branch ||--o{ QueueCounter : counts
    Branch ||--o{ QueueEntry : tracks
    Branch ||--o{ LabOrder : processes
    Branch ||--o{ Invoice : bills
    Branch ||--o{ PaymentTransaction : settles
    Branch ||--o{ NotificationOutbox : routes
    Branch ||--o{ AuditLog : scopes

    User ||--o{ RefreshToken : authenticates
    User ||--o| PatientProfile : claims
    User ||--o| DoctorProfile : operates
    User ||--o{ AuditLog : performs
    User ||--o{ NotificationOutbox : receives

    PatientProfile ||--o{ Appointment : attends
    PatientProfile ||--o{ QueueEntry : waits_in
    PatientProfile ||--o{ LabOrder : undergoes
    PatientProfile ||--o{ Invoice : owes

    DoctorProfile ||--o{ DoctorSchedule : defines
    DoctorProfile ||--o{ DoctorScheduleOverride : declares
    DoctorProfile ||--o{ Appointment : conducts
    DoctorProfile ||--o{ QueueCounter : sequences
    DoctorProfile ||--o{ QueueEntry : serves

    DoctorScheduleOverride ||--o{ Appointment : impacts
    Appointment ||--o| QueueEntry : checks_into
    Appointment ||--o{ LabOrder : triggers
    Appointment ||--o{ Invoice : generates

    LabTestCatalog ||--o{ LabOrder : templates
    LabOrder ||--o{ LabOrderEvent : custody_logs

    Invoice ||--o{ InvoiceItem : itemizes
    Invoice ||--o{ PaymentTransaction : ledger_entries
```
