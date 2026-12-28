# Contributing to CarePulse

Thank you for contributing to **CarePulse**. This repository follows production Git Flow discipline, Conventional Commits, strict server-side RBAC/PHI invariants, and automated verification in CI.

---

## Branching Strategy (Git Flow)

| Branch Pattern | Purpose | Base Branch | Merges Into |
| :--- | :--- | :--- | :--- |
| `main` | Production-ready, tagged releases (`v1.0.0`, etc.). Protected; never push unverified work directly. | — | — |
| `develop` | Primary integration branch aggregating completed features and fixes ahead of the next release. | `main` | `release/*` |
| `feat/<scope>` | New clinical workflows, UI modules, or API endpoints (e.g., `feat/lab-pdf-export`). | `develop` | `develop` (via PR) |
| `fix/<scope>` | Bug fixes and transactional edge-case patches (e.g., `fix/optimistic-lock-audit`). | `develop` | `develop` (via PR) |
| `security/<scope>` | OWASP hardening, RBAC isolation, CSP, and dependency security fixes. | `develop` | `develop` (or `main` if hotfix) |
| `ci/<scope>` / `chore/<scope>` | CI/CD pipelines, GitHub governance, tooling, and documentation updates. | `develop` | `develop` (via PR) |
| `release/vX.Y.Z` | Release stabilization, changelog & deployment readiness before tagging `vX.Y.Z`. | `develop` | `main` + back-merge `develop` |
| `hotfix/<scope>` | Emergency production patches when `main` requires an immediate fix. | `main` | `main` + `develop` |

### Merge Hygiene
- Merge feature/chore branches into `develop` via Pull Requests (or `git merge --no-ff` locally to preserve branch topology).
- Keep commits small, atomic, and strictly scoped.
- Never commit `.env`, `.env.local`, database passwords, or private keys.

---

## Commit Message Convention

We follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <concise imperative summary>
```

Allowed types: `feat`, `fix`, `security`, `refactor`, `perf`, `test`, `docs`, `ci`, `chore`.

Examples:
- `feat(queue): add rolling consultation ETA weighting per doctor`
- `fix(audit): persist CONFLICT_REJECTED audit log outside rolled-back transaction`
- `security(api): pin HS256 JWT algorithm and enforce PHI no-store caching`
- `ci(github): run PostgreSQL 16 integration tests on develop and release branches`

---

## Local Verification Before Opening a PR

```bash
# 1. Generate Prisma client & verify schema migrations + seed
npm run db:generate
npm run db:deploy
npm run db:seed

# 2. Typecheck both API and Web workspaces
npm run typecheck

# 3. Execute all 7 Vitest suites (unit, concurrency, optimistic lock, four-eyes lab, billing, override cascade, OWASP RBAC)
npm test

# 4. Build production bundles
npm run build
```

All PRs targeting `develop` or `main` must pass the **CarePulse CI** and **Security Hygiene** GitHub Actions checks before merging.
