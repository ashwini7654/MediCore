# Branch Protection and Clinical Change Review

## Branch Strategy

- `main` — Production-ready release branch. Direct pushes and force pushes are disabled.
- `dev` — Integration branch receiving reviewed feature branches (`feat/*`, `fix/*`, `chore/*`, `docs/*`). Direct pushes and force pushes are disabled.

## Recommended GitHub Branch Protection Rules

For both `main` and `dev`:

- Require a pull request before merging (at least 1 approving review; 2 approvals recommended for `main` releases).
- Dismiss stale pull request approvals when new commits are pushed.
- Require review from code owners (`.github/CODEOWNERS`).
- Require status checks to pass before merging:
  - Typecheck, lint, build, and automated tests (`@medicore/api`, `@medicore/web`, `services/analytics`).
  - Deterministic AI artifact evaluation (`npm run eval:ai`).
- Require conversation resolution before merging.
- Disable branch deletion and force pushes.

## High-Risk Review Policies

1. **Access Control, Consent & Audit Changes** — Must verify least-privilege RBAC, IDOR defenses, revoked-consent exclusion, and absence of sensitive payloads in logs.
2. **Database Migrations** — Every change under `services/api/src/db/migrations/` requires explicit review of tenant isolation, exclusion/unique constraints, transaction boundaries, and rollback steps.
3. **AI Prompt, Tool & Agent Changes** — Every update under `ai/` requires a version bump, owner, change rationale, before/after review note, passing `npm run eval:ai` output, and a documented rollback version.

## Issue Tracking and Commit Conventions

- Track features, defects, migrations, and security reviews via GitHub Issues labeled by area (`web`, `api`, `analytics`, `db`, `security`, `infra`, `ai`).
- Use Conventional Commits (`feat(...)`, `fix(...)`, `chore(...)`, `docs(...)`, `test(...)`).
- Never include real patient records, credentials, or `.env` files in commits, issues, or pull requests.
