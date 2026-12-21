## Summary

<!-- Briefly describe what changed and why. Link related issue(s) if applicable. -->

## Change Type

- [ ] Feature
- [ ] Bug fix
- [ ] Database migration
- [ ] Security / RBAC / Consent
- [ ] Infrastructure / Docker / CI
- [ ] AI prompt / tool / agent artifact
- [ ] Documentation

## Clinical & Security Checklists

### Access Control, Consent & Audit Impact
- [ ] Server-side RBAC and record-relationship checks are enforced (never UI-only).
- [ ] Patient consent revocation/restriction is respected for affected reads and writes.
- [ ] Audit log hooks record access/mutation outcomes without logging passwords, tokens, clinical notes, or raw prompts.

### Database & Migration Safety (if applicable)
- [ ] Migration is versioned, deterministic, and backward-compatible with active services.
- [ ] Transaction boundaries, concurrency constraints, and indexes are reviewed.
- [ ] Rollback / recovery procedure is documented.

### AI Prompt, Tool & Agent Review (if applicable)
- [ ] Prompt/tool/agent version identifier, owner, and change rationale are updated under `ai/`.
- [ ] Before/after behavior, security, cost, and regression risks are documented.
- [ ] Rollback path to the previously approved artifact version is verified.
- [ ] `npm run eval:ai` passes locally using deterministic mocks.

### Hygiene & Verification
- [ ] No `.env` files, credentials, API keys, or real patient data are included.
- [ ] Synthetic data only is used in tests, fixtures, and examples.
- [ ] Automated tests and checks pass locally (attach summary below).

## Verification Results

<!-- Paste command outputs or test pass counts. -->
