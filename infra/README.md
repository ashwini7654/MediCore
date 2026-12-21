# Infrastructure

This directory will house containerization, orchestration, reverse-proxy, database initialization, backup/restore, and deployment configurations for MediCore.

Planned layout:

- `docker/` — service Dockerfiles and container configurations
- `compose/` — local and staging Docker Compose definitions
- `nginx/` — HTTPS reverse-proxy rules and security headers
- `scripts/` — operational, backup, and restore verification scripts
