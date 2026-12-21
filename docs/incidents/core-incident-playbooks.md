# MediCore Core Healthcare Incident Playbooks

## 1. Unauthorized Record Access Attempt (Consent / RBAC Breach)

- **Severity**: SEV-1
- **Root cause**: Caller attempts cross-patient IDOR access, invokes a clinical endpoint from a non-clinical role (e.g., billing reading encounters), or accesses a record whose patient consent was revoked.
- **Impact**: Risk of unintended exposure of protected clinical data if server-side checks regress.
- **Detection**: Spike in `403 FORBIDDEN` responses, immutable `audit_logs` entries with `outcome: "denied"` and `reason` (`cross_patient_access`, `consent_revoked`), correlated by `X-Request-Id`.
- **Containment**: Revoke caller JWT access `jti` and refresh token family via `/api/v1/auth/logout` or token denylist; suspend account if repeated probing persists.
- **Remediation**: Patch authorization guard/filter logic, confirm no unauthorized payload exited the API, and notify Security Lead per escalation matrix.
- **Prevention**: Automated regression tests (`tests/incident-regression.test.ts`, `tests/privacy-workflow-regression.test.ts`), least-privilege RBAC, and mandatory PR review under `.github/CODEOWNERS`.

## 2. Overlapping Doctor Appointment Conflict Under Concurrency

- **Severity**: SEV-2
- **Root cause**: Two or more concurrent booking requests target the same provider and overlapping `startTime`/`endTime` window before a prior transaction commits.
- **Impact**: Double-booked clinic slot causing operational delays and patient rescheduling.
- **Detection**: Elevated `409 CONFLICT` rates on booking endpoints and `audit_logs` entries with `reason: "overlapping_slot"`.
- **Containment**: Re-check provider schedule via `/api/v1/appointments`, confirm only one active booking occupies the slot, and place any overflow request onto the waitlist.
- **Remediation**: Keep per-provider serialization mutex active in `CareWorkflowEngine` alongside PostgreSQL `ex_appointments_no_double_booking` `btree_gist` exclusion constraint.
- **Prevention**: Multi-request concurrency collision tests in CI confirming exactly one winner (`201`) and all competing requests rejected (`409`).

## 3. Delayed Sandbox Email / SMS Notifications

- **Severity**: SEV-2
- **Root cause**: Transient SMTP/SMS gateway slowdown, rate throttling, or exhausted retry attempts.
- **Impact**: Delayed appointment reminders or lab-ready notices; core scheduling and clinical workflows remain unaffected.
- **Detection**: Rising `NOTIFICATION_DELIVERY_ERROR` (`502`) responses, `attempts > 1` in delivery logs, and `WorkerQueueDepthHigh` Prometheus alert.
- **Containment**: Pause non-urgent bulk reminders, keep idempotency keys intact so retries never duplicate messages, and switch downstream transport to sandbox holding queue if outage continues.
- **Remediation**: Replay failed notifications after gateway recovery using original idempotency keys; use `POST /api/v1/interop/notifications/:id/cancel` to compensate erroneous queued notices.
- **Prevention**: Bounded exponential backoff retries, masked recipient logging, and failure-path tests in `tests/interop-mcp.test.ts`.

## 4. Temporary PostgreSQL Database Outage and Recovery

- **Severity**: SEV-1
- **Root cause**: Container restart, disk saturation, memory pressure, or network partition on `backend_internal`.
- **Impact**: Write operations pause and readiness probe (`/ready`) fails until database connectivity recovers.
- **Detection**: Container health check failure (`pg_isready`), API `503`/`500` spike, `HighApiErrorRate` alert.
- **Containment**: Hold traffic at reverse proxy / mark instance unready, inspect `docker compose logs postgres`, and prevent blind retries of non-idempotent mutations.
- **Remediation**: Restore service health; if data corruption is detected, execute `infra/scripts/restore-verify.sh <backup-dump>` against a scratch DB before controlled cutover and replay idempotent queued jobs.
- **Prevention**: Automated daily `infra/scripts/backup-db.sh` backups with SHA-256 verification, persistent named volumes, memory limits, and isolated internal networking.

## 5. Incorrect Lab Result Association

- **Severity**: SEV-1
- **Root cause**: Wrong `lab_order_id` selected during specimen intake or missing unit/reference-range metadata on manual entry.
- **Impact**: Risk of displaying an incorrect observation value on a patient chart.
- **Detection**: Discrepancy flagged by clinician/lab reviewer, invalid-unit quarantine alerts from `services/analytics`, or `audit_logs` trace on `UPDATE_LAB_RESULT`.
- **Containment**: Immediately suspend/flag the affected order record, restrict patient visibility until verified by a laboratory lead, and capture the `X-Request-Id` audit trail.
- **Remediation**: Reconcile physical barcode identifier against `lab_orders.id`, post verified result with complete `resultValue`, `unit`, and `referenceRange`, and document corrective action in audit review notes.
- **Prevention**: Composite tenant foreign keys, `UNIQUE (tenant_id, lab_order_id)` on `lab_results`, strict Zod + Pydantic unit/reference validation, and mandatory finalized-field checks.
