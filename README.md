<div align="center">

<img src="apps/web/src/app/icon.svg" width="76" height="76" alt="CarePulse Logo" />

# CarePulse

**Multi-Branch Healthcare & Diagnostic Center Operations Platform**

[![CarePulse CI](https://github.com/DigontaDas/CarePulse/actions/workflows/ci.yml/badge.svg)](https://github.com/DigontaDas/CarePulse/actions/workflows/ci.yml)
[![Security Hygiene](https://github.com/DigontaDas/CarePulse/actions/workflows/security.yml/badge.svg)](https://github.com/DigontaDas/CarePulse/actions/workflows/security.yml)
[![Live App](https://img.shields.io/badge/Live_App-Vercel-04392C?style=flat-square&logo=vercel)](https://carepulse-web-seven.vercel.app)
[![API Docs](https://img.shields.io/badge/Swagger_UI-40_Endpoints-0E7490?style=flat-square&logo=swagger)](https://carepulse-api.vercel.app/api/docs)
[![Demo Video](https://img.shields.io/badge/Demo_Video-YouTube-D94826?style=flat-square&logo=youtube)](https://youtu.be/2nAh891jPE0)
[![Tests](https://img.shields.io/badge/Vitest-9_Suites_|_17_Passed-16A34A?style=flat-square)](apps/api/tests)

[Live Web App](https://carepulse-web-seven.vercel.app) · [Watch Demo Video](https://youtu.be/2nAh891jPE0) · [Swagger API Docs](https://carepulse-api.vercel.app/api/docs) · [Live Queue Board](https://carepulse-web-seven.vercel.app/queue-board) · [API Health](https://carepulse-api.vercel.app/api/health)

</div>

CarePulse is a full-stack, transaction-safe multi-branch healthcare and diagnostic operations platform built with Next.js 15, Express, TypeScript, Prisma, Socket.IO, and Supabase PostgreSQL 17. It solves double-booked appointments, sudden doctor schedule emergencies, waiting-room congestion, untracked lab samples, silent concurrent record overwrites, financial ledger drift, and cross-branch patient fragmentation.

> All patient profiles, staff accounts, diagnostic reports, and financial transactions in this repository are 100% fictional.

## Live Links & Resources

| Resource | Link |
| :--- | :--- |
| **Live Web Application (Vercel)** | https://carepulse-web-seven.vercel.app |
| **7-Role One-Click Evaluator Login** | https://carepulse-web-seven.vercel.app/login |
| **Public Waiting-Room Queue TV Board** | https://carepulse-web-seven.vercel.app/queue-board |
| **Full Feature Walkthrough Video (YouTube)** | https://youtu.be/2nAh891jPE0 |
| **Interactive Swagger API Docs (40 Endpoints)** | https://carepulse-api.vercel.app/api/docs |
| **OpenAPI 3.0.3 JSON (Postman Import)** | https://carepulse-api.vercel.app/api/docs.json |
| **Production API & Supabase DB Health Check** | https://carepulse-api.vercel.app/api/health |

## Video Walkthrough

<div align="center">
  <a href="https://youtu.be/2nAh891jPE0" target="_blank" rel="noopener noreferrer">
    <img src="https://img.youtube.com/vi/2nAh891jPE0/maxresdefault.jpg" width="760" alt="CarePulse Full Feature Walkthrough Video" />
  </a>
  <br />
  <sub>Click the preview above to watch the full platform walkthrough on YouTube: <a href="https://youtu.be/2nAh891jPE0">https://youtu.be/2nAh891jPE0</a></sub>
</div>

## System Architecture

<div align="center">
  <img src=".github/assets/carepulse-architecture.png" width="100%" alt="CarePulse Full-Stack System Architecture" />
</div>

### Repository Layout

```text
carepulse/
├── apps/
│   ├── api/                 # Express + TypeScript + Prisma + Socket.IO REST API (Vercel sin1)
│   │   ├── prisma/          # Schema, PostgreSQL partial unique index migration, fictional seed
│   │   ├── src/
│   │   │   ├── config/      # Env validation, Supabase :6543 pooler Prisma client, Swagger spec
│   │   │   ├── middleware/  # HS256 JWT auth, CSRF origin guard, rate limiters, sanitizer, idempotency
│   │   │   ├── modules/     # auth, branches, patients, doctors, appointments, queues, lab, billing, notifications, audit, analytics
│   │   │   └── realtime/    # Socket.IO live room broadcasts
│   │   └── tests/           # 9 Vitest + Supertest integration, concurrency & security suites
│   └── web/                 # Next.js 15 App Router + Tailwind CSS v4 frontend (Vercel Edge)
│       ├── public/          # Clinic photography & media assets
│       └── src/
│           ├── app/         # Public landing, /queue-board, /login, /register, /dashboard/*
│           ├── components/  # AppShell, CarePulse3DLogo, CraftPrimitives, MotionPrimitives
│           └── middleware.ts# Edge CSP, HSTS, X-Frame-Options, PHI no-store cache headers
├── .github/
│   ├── assets/              # System architecture blueprint image
│   └── workflows/           # CI build pipeline & Security Hygiene secret/schema checks
└── docker-compose.yml       # Optional local PostgreSQL 16 container (port 5433)
```

## Core Engineering Solutions

| Business Challenge | Engineering Solution |
| :--- | :--- |
| **Double-booked appointment slots** | PostgreSQL row-level lock (`SELECT ... FOR UPDATE`) paired with custom partial unique index `uq_active_doctor_slot` on `(doctor_id, slot_start)` for active statuses, plus `Idempotency-Key` middleware so retries never duplicate bookings. |
| **Sudden doctor schedule emergencies** | Atomic override transaction blocks the schedule window, moves affected bookings to `RESCHEDULE_REQUIRED`, enqueues patient and reception alerts in `NotificationOutbox`, writes `AuditLog`, and populates Reception's Recovery Queue. |
| **Waiting-room congestion & missed turns** | Concurrency-safe daily serial counter (`INSERT ... ON CONFLICT DO UPDATE RETURNING`) feeds the PHI-masked `/queue-board` TV display and patients' live mobile tracker with rolling dynamic ETAs. |
| **Untracked lab samples & undelivered reports** | Four-Eyes diagnostic pipeline (`ORDERED -> SAMPLE_COLLECTED -> PROCESSING -> PENDING_REVIEW -> APPROVED`). `LAB_TECH` cannot self-approve (`403`); `PATHOLOGIST` signs with a SHA-256 integrity hash, unlocking cross-branch printable reports and triggering HTML email delivery. |
| **Unverified cash/card payments & ledger drift** | Integer-cent ledger (`*Cents`) protected by a mandatory two-phase pre-payment verification gate (`POST /verify-payment` verifies patient UHID, unique voucher code, high-value cash RBAC at $200+, and optimistic version before issuing a 5-minute HMAC-SHA256 `verificationToken`). |
| **Simultaneous employee edits** | Optimistic Concurrency Control (`version`) rejects stale writes with `409 OPTIMISTIC_LOCK_CONFLICT` carrying the latest server snapshot, and logs both `UPDATE` and `CONFLICT_REJECTED` entries in the append-only `AuditLog`. |
| **Cross-branch patient fragmentation** | Unified Master Patient Index (`PatientProfile`) deduplicates patients globally across Downtown (`DTN`), Northside (`NSD`), and Westgate (`WGT`) via `UHID`, normalized phone, and optional National ID. |
| **Patient privacy & enterprise security** | Row-Level Security (RLS) active across all 20 Supabase tables (0 Security Advisor warnings), HS256 memory-only JWTs, rotating `httpOnly SameSite=None` cookies with reuse revocation, CSRF Origin Guard (`403`), account lockout (`429`), strict PHI role partitioning, and two-step GDPR account deletion. |

## Tech Stack

- **Frontend (`apps/web`):** Next.js 15 (App Router, TypeScript), Tailwind CSS v4, Socket.IO Client, Recharts, Lucide Icons
- **Backend (`apps/api`):** Node.js 22, Express.js (TypeScript), Prisma ORM, Socket.IO, Zod, Nodemailer, `bcryptjs`, `jsonwebtoken`, Swagger UI
- **Database:** Supabase PostgreSQL 17.12 (runtime Transaction Pooler `:6543`, Prisma migrations `:5432`) with Docker Compose PostgreSQL 16 for local dev
- **Testing & CI:** Vitest, Supertest, GitHub Actions (`ci.yml`, `security.yml`)

## Demo Credentials (7 Implemented Roles)

All seeded accounts use the password **`CarePulse@2026`** and support one-click login at [https://carepulse-web-seven.vercel.app/login](https://carepulse-web-seven.vercel.app/login).

| Role | Email | Branch Scope | Recommended Walkthrough |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `admin@carepulse.health` | All 3 Branches | Branch Analytics, Audit Trail JSON diffs, Email Outbox Inspector |
| **Patient** | `patient@carepulse.health` | Unified MPI (`CP-2026-100001`) | Clinical Store checkout, live Queue Tracker, signed Lab Report, Profile Settings |
| **Receptionist** | `reception.downtown@carepulse.health` | Downtown (`DTN`) | Cross-branch MPI search, booking, queue check-in, Emergency Recovery Queue |
| **Doctor** | `doctor@carepulse.health` | Downtown & Northside | Live Queue consultation controls, Lab Orders, Emergency Leave Override Cascade |
| **Lab Technician** | `labtech@carepulse.health` | Downtown (`DTN`) | Sample barcode collection, structured results entry (self-approval blocked `403`) |
| **Pathologist** | `pathologist@carepulse.health` | Downtown (`DTN`) | Four-Eyes diagnostic review, revision request, SHA-256 digital sign-off |
| **Finance Admin** | `finance@carepulse.health` | Downtown (`DTN`) | Authorized discounts, 2-step verified payments, audited refunds (PHI isolated) |

## Local Setup Instructions

### Prerequisites
- Node.js `>= 20` and npm
- Docker Desktop (for local PostgreSQL 16 on port `5433`) or any PostgreSQL 16+ URL (Supabase / Neon / local)

### 1. Clone and Install
```bash
git clone https://github.com/DigontaDas/CarePulse.git carepulse
cd carepulse
npm install
```

### 2. Configure Environment Files
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```
Update `DATABASE_URL` in `apps/api/.env` if connecting to Supabase or an external PostgreSQL instance.

### 3. Start PostgreSQL, Migrate, and Seed
```bash
docker compose up -d
npm run db:generate
npm run db:deploy
npm run db:seed
```

### 4. Start Backend and Frontend Servers
```bash
# Terminal 1: Express API, Socket.IO & Swagger (http://localhost:4000)
npm run dev:api

# Terminal 2: Next.js Clinical Workspace (http://localhost:3000)
npm run dev:web
```

- Web App: `http://localhost:3000`
- Waiting-Room Queue TV Board: `http://localhost:3000/queue-board`
- Interactive Swagger UI: `http://localhost:4000/api/docs`
- OpenAPI 3.0.3 JSON: `http://localhost:4000/api/docs.json`
- Health Probe: `http://localhost:4000/api/health`

### Optional Live Email Delivery
By default, CarePulse delivers clinical alerts through the Transactional Outbox using a built-in Nodemailer RFC-2822 HTML Sandbox Preview (viewable safely inside the Inbox and Email Outbox panels). To dispatch live external emails, configure either option in `apps/api/.env` or Vercel environment variables:
- **Resend API:** `RESEND_API_KEY` and `SMTP_FROM`
- **SMTP Provider:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`

## Running Automated Tests

Ensure PostgreSQL is running, migrations are deployed, and seed data is loaded, then run:

```bash
npm test
```

| Test Suite | Tests | Verified Guarantees |
| :--- | :---: | :--- |
| `tests/unit.domain.test.ts` | 5 | Ledger math, phone normalization, PHI masking, SHA-256 digest integrity, PostgreSQL error mapping |
| `tests/concurrency.appointment.test.ts` | 1 | 5-way parallel slot booking race (`1x 201`, `4x 409`), cancel-to-rebook, `Idempotency-Key` replay |
| `tests/concurrency.optimistic-lock.test.ts` | 1 | Concurrent edit rejection (`409 OPTIMISTIC_LOCK_CONFLICT`) with persistent `CONFLICT_REJECTED` audit log |
| `tests/lab.workflow-rbac.test.ts` | 1 | Barcode custody, `LAB_TECH` sign-off block (`403`), draft/IDOR block (`403`), Pathologist SHA-256 sign-off |
| `tests/billing.ledger.test.ts` | 1 | 2-phase HMAC payment verification, UHID mismatch block, duplicate voucher block (`409`), $200+ cash RBAC (`403`), overpayment/over-refund blocks |
| `tests/emergency.override-cascade.test.ts` | 1 | Atomic override cascade flagging bookings, blocking slots (`409`), enqueuing notifications, logging `OVERRIDE_CASCADE` |
| `tests/security.rbac-audit.test.ts` | 3 | `401` auth gates, CSP & `no-store` PHI headers, PII redaction, cross-branch `403`, CSRF Origin block (`403`), sanitizer |
| `tests/notifications.email-outbox.test.ts` | 2 | Clinical HTML email XSS escaping, Outbox dispatch (`PENDING -> SENT`), open-relay abuse block (`403`) |
| `tests/commerce-and-profile.test.ts` | 2 | Verified bundle checkout (`10%` to `15%` savings + idempotency), IDOR self-pay block (`403`), 2-step deletion + sole Super Admin guard |

## Database Schema & Entity Relationship Diagram (ERD)

- **Prisma Schema:** [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma)
- **Live Swagger API Docs:** [https://carepulse-api.vercel.app/api/docs](https://carepulse-api.vercel.app/api/docs)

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
