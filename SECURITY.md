# Security Policy — CarePulse

CarePulse handles simulated Protected Health Information (PHI), multi-branch clinical operations, diagnostic reports, and financial ledgers. Security and privacy-by-design are treated as first-class engineering invariants.

---

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` (`main`) | Active |
| `develop` | Pre-release integration |

---

## Implemented Defense-in-Depth Controls

1. **Authentication & Session Security**
   - Passwords hashed with `bcryptjs` (cost factor 12) + constant-time login response to prevent user enumeration.
   - Strict NIST/OWASP password policy on registration (`8–128 chars` requiring uppercase, lowercase, number, and symbol; `128`-char cap prevents bcrypt CPU DoS).
   - Per-account brute-force lockout (`5` consecutive failed attempts → temporary `429 ACCOUNT_TEMPORARILY_LOCKED`) plus immutable `LOGIN_FAILED` / `ACCOUNT_LOCKED` / `TOKEN_REUSE_DETECTED` security audit events.
   - Short-lived JWT access tokens pinned explicitly to `HS256` (`algorithms: ['HS256']`), stored exclusively in memory on the client (never `localStorage` or `sessionStorage`).
   - Rotating SHA-256 hashed `httpOnly` refresh cookies (`SameSite`, `Secure` in production) with automatic token-reuse revocation across the entire token family.
   - Multi-tier rate limiting (`apiRateLimiter`, `authRateLimiter`, and `sensitiveWriteRateLimiter` on checkout, self-pay, deletion, and email dispatch).
   - Two-step verified self-service account deletion (`DELETE /api/v1/auth/me`: password + exact phrase `"DELETE MY ACCOUNT"` + sole-Super-Admin lockout protection + GDPR PII anonymization).
2. **Input, CSRF & Edge Hardening**
   - `csrfOriginGuard` blocks cross-origin browser `POST`/`PUT`/`PATCH`/`DELETE` requests whose `Origin` header does not match the strict `CORS_ORIGIN` allowlist (`403 CSRF_ORIGIN_REJECTED`).
   - `sanitizeInputMiddleware` strips prototype pollution keys (`__proto__`, `constructor`, `prototype`), null bytes (`\u0000`), and collapses duplicate HTTP Parameter Pollution query strings before validation.
   - Next.js Edge Middleware (`apps/web/src/middleware.ts`) emits `X-Request-Id`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-site`, `X-Permitted-Cross-Domain-Policies: none`, and `Cache-Control: no-store` on `/dashboard/*`.
2. **Authorization, Branch Isolation & Minimum-Necessary PHI**
   - Server-side 7-role RBAC (`PATIENT`, `RECEPTIONIST`, `DOCTOR`, `LAB_TECH`, `PATHOLOGIST`, `FINANCE_ADMIN`, `SUPER_ADMIN`) verified on every API endpoint.
   - Cross-branch guards (`assertBranchScope`) preventing branch-bound staff from mutating or reading another branch's records (`403 CROSS_BRANCH_DENIED`).
   - Strict Four-Eyes laboratory separation (`LAB_TECH` cannot self-approve reports; `PATIENT` cannot read unpublished drafts or another patient's record — `403 IDOR_BLOCKED`).
   - Role-based PHI partitioning: `FINANCE_ADMIN` cannot read raw pathology reports; `DOCTOR`/`LAB_TECH`/`PATHOLOGIST` cannot query financial invoice ledgers; `GET /api/v1/doctors` redacts personal email and phone PII publicly.
3. **Database & Transport Hardening**
   - Supabase PostgreSQL Row-Level Security (`RLS`) enabled across all 20 public tables with zero public `anon` policies (0 Supabase Security Advisor errors/warnings).
   - Wildcard CORS credential reflection disabled on both Express and Socket.IO.
   - Strict Helmet CSP + HSTS + `Cache-Control: no-store, private` on all `/api/v1/*` PHI responses, plus Next.js CSP, HSTS, `X-Frame-Options: DENY`, and disabled `X-Powered-By`.
   - Production startup guard enforcing `>= 32`-character JWT secrets.
4. **Immutable Auditability**
   - Append-only `AuditLog` storing actor, role, branch, request ID, IP address, and before/after JSON snapshots — including `CONFLICT_REJECTED` entries persisted outside rolled-back transactions.

---

## Reporting a Vulnerability

If you discover a security or privacy issue:
1. **Do not** open a public GitHub issue containing exploit details or credentials.
2. Contact the maintainer directly via GitHub (`@DigontaDas`) with reproduction steps, affected endpoint/file, and potential impact.
3. Rotate any exposed database or JWT secrets immediately and revoke active refresh token sessions.

> Note: All clinical, patient, and financial data seeded in CarePulse is **100% fictional**. Never load real patient PHI into demo or staging environments.
