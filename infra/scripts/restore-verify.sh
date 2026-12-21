#!/usr/bin/env bash
set -euo pipefail

# Verifies backup checksum and validates restore into a temporary scratch database.
BACKUP_FILE="${1:?Usage: restore-verify.sh <path-to-dump-file>}"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"
SCRATCH_DB="${SCRATCH_DB:-medicore_restore_verify}"

: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL must be set to create temporary verification database}"

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

if [ -f "${CHECKSUM_FILE}" ]; then
  sha256sum --check "${CHECKSUM_FILE}"
fi

psql "${ADMIN_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${SCRATCH_DB};"
psql "${ADMIN_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${SCRATCH_DB};"

trap 'psql "${ADMIN_DATABASE_URL}" -c "DROP DATABASE IF EXISTS ${SCRATCH_DB};" >/dev/null 2>&1 || true' EXIT

pg_restore --no-owner --no-privileges --dbname="${SCRATCH_DB}" "${BACKUP_FILE}"

TABLE_COUNT="$(psql "${SCRATCH_DB}" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")"
echo "Restore verification passed: ${TABLE_COUNT} tables restored cleanly."
