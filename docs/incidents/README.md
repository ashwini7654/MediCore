# MediCore Incident Readiness

This directory contains operational playbooks, root-cause templates, and exercise reports for MediCore core hospital services and AI/agentic workflows.

## Contents

- [core-incident-playbooks.md](./core-incident-playbooks.md) — Playbooks covering unauthorized record access, overlapping appointment conflicts, delayed notifications, temporary PostgreSQL outages, and incorrect lab result association.
- [ai-incident-exercise-report.md](./ai-incident-exercise-report.md) — Controlled exercise report tracing detection, containment, rollback/fallback recovery, and preventive tests for AI provider outages and unsafe tool proposals.

## Severity Reference

| Severity | Description | Ack Target |
| --- | --- | --- |
| SEV-1 | Unauthorized record access, data integrity defect, DB outage, HTTPS failure | 15 min |
| SEV-2 | Appointment conflicts, AI provider outage, notification backlog | 30 min |
| SEV-3 | Minor latency warnings or non-blocking operational degradation | Next business day |

All exercises use synthetic records only and never include real patient information or secrets.
