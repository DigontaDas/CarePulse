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
  - Concurrency-safe daily serial token issuance (`INSERT ... ON CONFLICT DO UPDATE RETURNING`) + real-time Socket.IO `/queue-board` (PHI-masked TV display) and live patient ETA tracker.
  - Four-Eyes diagnostic laboratory pipeline (`ORDERED → SAMPLE_COLLECTED → PROCESSING → PENDING_REVIEW → APPROVED / REVISION_REQUIRED`) with SHA-256 digital sign-off and printable cross-branch reports.
  - Row-locked integer-cent billing ledger supporting authorized discounts, partial payments, overpayment/over-refund guards, and audited refunds.
  - Transactional Outbox notification worker with exponential outage backoff + immutable `AuditLog` diff inspector + branch performance & lab TAT analytics.
  - Interactive OpenAPI 3.0 / Swagger documentation at `/api/docs` and `/api/docs.json`.
- **Swiss Clinical Editorial Frontend (`@carepulse/web`):**
  - Typography-first Command Center (`/dashboard`) with interactive branch switching, click-to-filter multi-branch telemetry matrix, asymmetric hero telemetry, and inline 1-click queue/check-in operational workbench.
  - Domain-grouped indexed sidebar (`01`–`09`), live Socket.IO rail counts, morphing top/bottom navigation, and keyboard-driven `Ctrl+K` Command Palette.
  - Interactive 3D CarePulse brand mark, 60fps GPU crossfade clinical showcase, creative footer, and 7-role one-click evaluator login (`/login`).
- **Automated Verification Suite (7 Suites / 12 Tests Verified Live on Supabase PostgreSQL 17.12):**
  - Unit domain invariants, 5-way concurrent slot race, optimistic lock `409` + audit persistence, Four-Eyes lab RBAC/IDOR, billing ledger invariants, atomic emergency override cascade, and OWASP security/RBAC audit suite.
- **GitHub Governance & CI/CD:**
  - Multi-branch Git Flow (`main`, `develop`, `release/v1.0.0`, feature/ci/chore branches), PR/Issue YAML forms, `CODEOWNERS`, Dependabot, `CONTRIBUTING.md`, `SECURITY.md`, and GitHub Actions CI + Security Hygiene pipelines.

### Security
- Enabled PostgreSQL Row-Level Security across all 20 public Supabase tables (0 Security Advisor errors/warnings).
- Pinned JWT signing/verification to `HS256`, added rate limiting to `/auth/refresh`, matched logout cookie-clear attributes, disabled wildcard CORS credential reflection, enforced `Cache-Control: no-store` on PHI responses, redacted personal doctor PII from public directory, enforced least-privilege PHI partitioning across lab/billing/patient endpoints, and added strict Next.js CSP/HSTS headers.
- Fixed transaction-rollback edge case so `CONFLICT_REJECTED` audit entries persist durably outside rolled-back optimistic-lock transactions.
