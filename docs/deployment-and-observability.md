# MediCore Deployment, Backups, and AI Observability

## HTTPS Deployment Topology

- Public traffic terminates TLS 1.2/1.3 at Nginx (`infra/nginx/medicore.conf`) with HSTS, CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Request-Id` forwarding.
- Only `web:3000` and `api:4000` are reachable via the reverse proxy.
- `postgres`, `redis`, `analytics`, and `worker` stay isolated on `backend_internal` with no host ports published.
- Secrets are injected from an external secret manager using `.env.production.example` as the placeholder reference only.

## Backup, Restore Verification, and Audit Retention

- **Backup**: `infra/scripts/backup-db.sh` creates compressed custom-format `pg_dump` archives with SHA-256 checksums and prunes archives older than `BACKUP_RETENTION_DAYS` (default `30` days).
- **Restore verification**: `infra/scripts/restore-verify.sh <dump-file>` verifies the checksum, restores into a temporary scratch database, checks restored table count, and cleans up the scratch DB automatically.
- **Audit retention**: Append-only `audit_logs` records are retained according to `AUDIT_RETENTION_DAYS` (default `2555` days / 7 years in placeholder policy) without storing passwords, tokens, clinical notes, or raw prompt text.

## Incident Contacts and Escalation Matrix

| Severity | Scope | Primary Contact | Escalation Target | Target Ack |
| --- | --- | --- | --- | --- |
| SEV-1 | Unauthorized record access, DB outage, HTTPS failure | On-Call Platform (`oncall-platform@medicore.local`) | Security Lead (`security@medicore.local`) | 15 min |
| SEV-2 | Appointment conflicts, AI provider outage, worker stall | Clinical Ops (`ops@medicore.local`) | Engineering Lead (`eng-lead@medicore.local`) | 30 min |
| SEV-3 | Elevated latency, minor alert warning, prompt drift | Service Owner (`service-owners@medicore.local`) | Triage Queue | Next business day |

## AI Observability, Feature Flags, and Budgets

- **Observability signals** (`infra/monitoring/alert-rules.yml`): HTTP error rate & p95 latency, AI fallback frequency, AI latency, hourly token budget burn, retrieval confidence ratio, MCP tool-call failure rate, and background queue depth — tracked strictly without logging raw prompt content.
- **Cost & latency budget**:
  - Core API p95 latency target: `<= 500 ms` (alert at `> 1200 ms`).
  - AI generation p95 latency target: `<= 3000 ms` (alert at `> 5000 ms`).
  - Max completion cap per clinical summary: `448` tokens; hourly alert at `250,000` tokens.
  - Acceptable fallback rate baseline: `< 2%` (alert at `> 10%`).
- **Feature-flag disablement & rollback**:
  1. Set `AI_ENABLED=false` and `NEXT_PUBLIC_AI_ENABLED=false` to immediately isolate AI endpoints while preserving all core hospital workflows.
  2. To roll back a prompt version, update `activePrompts.<key>` in `ai/config/environments.json` to the prior approved version (e.g., `clinical_summary@1.0.0`) and run `npm run eval:ai`.
  3. Verify provider fallback via `/api/v1/retrieval/query` returning `grounding_status: "degraded_fallback"` with `verified_evidence` intact.
