#!/usr/bin/env bash
set -euo pipefail

# Automated compressed PostgreSQL backup with SHA-256 checksum and retention pruning.
BACKUP_DIR="${BACKUP_DIR:-/var/backups/medicore}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/medicore-${TIMESTAMP}.dump"

: "${DATABASE_URL:?DATABASE_URL must be set via secret manager}"

mkdir -p "${BACKUP_DIR}"
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${BACKUP_FILE}"
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"

# Remove backups older than retention window
find "${BACKUP_DIR}" -type f \( -name 'medicore-*.dump' -o -name 'medicore-*.sha256' \) -mtime +"${RETENTION_DAYS}" -delete

echo "Backup completed: ${BACKUP_FILE}"
