## Summary

<!-- Explain what this PR changes and which CarePulse clinical or operational challenge it addresses. -->

- **Branch / Type:** `feat` | `fix` | `security` | `refactor` | `docs` | `ci`
- **Target Branch:** `develop` (or `main` for `release/*` / `hotfix/*`)
- **Affected Workspaces:** `@carepulse/api` | `@carepulse/web` | `prisma` | `docs`

---

## Key Changes

-
-

---

## Concurrency, Data Integrity & Security Checklist

- [ ] **No Secrets Committed:** Verified `.env` / `.env.local` / credentials are excluded from the diff.
- [ ] **Server-Side RBAC & Branch Isolation:** Enforced via `requireAuth`, `requireRoles`, and `assertBranchScope` (no client-only authorization checks).
- [ ] **PHI Minimization:** Unauthenticated endpoints expose zero personal PII; patients cannot access unapproved lab drafts or other patients' records (IDOR-safe).
- [ ] **Transaction Safety:** Row locks (`SELECT ... FOR UPDATE`), optimistic locking (`version`), or idempotency keys verified for concurrent writes.
- [ ] **Audit Accountability:** State mutations emit `AuditLog` entries with before/after snapshots (and conflict rejections persist outside rolled-back transactions).
- [ ] **Database Migrations:** Tested cleanly with `npm run db:deploy` & `npm run db:seed` (if schema changed).

---

## Verification Evidence

```bash
npm run typecheck
npm test
npm run build
```

- [ ] API Typecheck (`@carepulse/api`) passed
- [ ] All 7 Vitest suites (`12/12` tests) passed against PostgreSQL
- [ ] Next.js production build (`17/17` routes) passed
- [ ] Manual role walkthrough verified (desktop + mobile viewport)
