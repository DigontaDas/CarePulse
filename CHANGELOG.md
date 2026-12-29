# Changelog

All notable changes to **CarePulse** are documented in this file following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

---

## [1.0.0] — 2026-12-29

### Added
- **Multi-Branch Relational Schema & Seed (`@carepulse/api`):**
  - 19 normalized PostgreSQL tables (Prisma ORM) with custom partial unique index `uq_active_doctor_slot`, optimistic concurrency `version` columns, and integer-cent billing fields.
  - 100% fictional seed dataset spanning 3 branches (`DTN`, `NSD`, `WGT`), 7 roles, 15 users, 4 doctors, 5 MPI patients, 5 diagnostic catalog tests, live queues, lab orders, invoices, notifications, and audit logs.
- **Core Transactional Domain APIs & Real-Time Engine:**
  - Conflict-free appointment booking (`SELECT ... FOR UPDATE` + `Idempotency-Key`), atomic doctor emergency leave override cascade, and reception recovery queue.
  - Concurrency-safe daily serial token issuance (`INSERT ... ON CONFLICT DO UPDATE RETURNING`) + real-time Socket.IO `/queue-board` (PHI-masked Obsidian TV departure board) and live patient ETA tracker with 10s serverless auto-polling fallback.
  - Four-Eyes diagnostic laboratory pipeline (`ORDERED → SAMPLE_COLLECTED → PROCESSING → PENDING_REVIEW → APPROVED / REVISION_REQUIRED`) with SHA-256 digital sign-off and printable cross-branch reports.
  - Self-service Clinical Store & Checkout (`/dashboard/store`, `POST /billing/self-checkout`, `POST /billing/invoices/:id/self-pay`) with 3 server-priced Preventive Health Bundles (`10%–15%` savings), buyable landing pricing, and row-locked integer-cent ledger.
  - Real SMTP / Resend / Nodemailer RFC-2822 clinical HTML email pipeline (`email.service.ts`) with sandboxed `<iframe sandbox="">` email preview drawer and live test dispatch console.
  - Account & Privacy screen (`/dashboard/profile`) supporting profile updates and two-step confirmed profile deletion (`DELETE /auth/me`: password + `"DELETE MY ACCOUNT"` phrase + GDPR PII anonymization + future slot release + sole Super Admin lockout protection).
  - Interactive OpenAPI 3.0 / Swagger documentation (`/api/docs`, `/api/docs.json`, `docs/openapi.json`) + `docs/WORKFLOW_GUIDE.md` + `docs/SUBMISSION_DOC.md` + `docs/ERD.md`.
- **Swiss Clinical Editorial Frontend (`@carepulse/web`):**
  - Typography-first Command Center (`/dashboard`) in `Manrope` + `DM Sans` + `IBM Plex Mono`, sticky full-height sidebar, top-bar `Profile` & `Sign Out`, circular radial Dark Mode Wipe, `Ctrl+K` Command Palette, native mobile touch-swipe queue actions, 3D depth carousels, and custom runtime error / 404 boundaries.
- **Automated Verification Suite (9 Suites / 17 Tests Verified Live on Supabase PostgreSQL 17.12):**
  - Unit domain invariants, 5-way concurrent slot race, optimistic lock `409` + durable conflict audit, Four-Eyes lab RBAC/IDOR, billing ledger invariants, atomic emergency override cascade, OWASP/CSRF/sanitization/RBAC audit, clinical HTML email outbox, and store checkout + two-step profile deletion.
- **GitHub Governance, Vercel Compatibility & CI/CD:**
  - Multi-branch Git Flow (`main`, `develop`, `release/v1.0.0`, feature/security/ci/chore branches), PR/Issue YAML forms, `CODEOWNERS`, Dependabot, `CONTRIBUTING.md`, `SECURITY.md`, GitHub Actions CI + Security Hygiene pipelines, and Vercel Express/Prisma (`rhel-openssl-3.0.x`) deployment configs.

### Security
- Enabled PostgreSQL Row-Level Security across all 20 public Supabase tables (0 Security Advisor errors/warnings).
- Pinned JWT signing/verification to `HS256`, added brute-force account lockout (`5` failed attempts → `429`), NIST/OWASP password complexity + `128`-char cap, CSRF `Origin` guard (`403 CSRF_ORIGIN_REJECTED`), prototype/null-byte/HPP input sanitization, multi-tier rate limiting, `Cache-Control: no-store` PHI headers, Next.js edge security middleware (`COOP`/`CORP`/`X-Request-Id`), public doctor PII redaction, and least-privilege PHI role partitioning across lab/billing/patient endpoints.
- Fixed two production distributed-systems edge cases caught during live Supabase testing: persisted `CONFLICT_REJECTED` audit entries outside rolled-back transactions, and persisted `IdempotencyRecord` rows *before* flushing HTTP responses to guarantee cloud-latency & serverless idempotency.
