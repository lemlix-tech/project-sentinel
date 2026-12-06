#!/usr/bin/env bash
# ==============================================================================
# PROJECT SENTINEL: Automated Logical Backup Routine
# Course: COMP 018 - Database Administration | PUP Unisan Campus
# Backs up the Supabase database via pg_dump. Never prints passwords.
# Refuses to run twice at once (lock directory). Keeps the latest 7 verified
# backups plus sentinel_backup_plan0.dump. Writes a manifest per backup.
# On Windows, use backups/backup_routine.ps1 instead. This script is for
# Linux / Git Bash, where DATABASE_URL or DB_HOST/DB_PORT/DB_NAME/DB_USER
# plus DB_PASSWORD in .env are used.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TIMESTAMP="$(date +"%Y%m%d_%H%M%S")"
BACKUP_FILE="${BACKUP_DIR}/sentinel_backup_${TIMESTAMP}.dump"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"
MANIFEST_FILE="${BACKUP_FILE}.manifest.json"
LOCK_DIR="${BACKUP_DIR}/.backup.lock"
FAILURE_LOG="${BACKUP_DIR}/backup_failures.log"

if [ -f "${BACKUP_DIR}/../.env" ]; then
    # shellcheck disable=SC1091
    set -a
    source "${BACKUP_DIR}/../.env"
    set +a
fi

cleanup() {
    rmdir "${LOCK_DIR}" 2>/dev/null || true
}
trap cleanup EXIT

if ! mkdir "${LOCK_DIR}" 2>/dev/null; then
    echo "ERROR: Backup already running or a previous run crashed. Lock exists: ${LOCK_DIR}" >&2
    exit 2
fi

# Build DATABASE_URL from DB_* variables when it is not already set.
if [ -z "${DATABASE_URL:-}" ]; then
    for var in DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD; do
        if [ -z "${!var:-}" ]; then
            echo "ERROR: ${var} is not set in environment or .env file." >&2
            exit 1
        fi
    done
    export PGPASSWORD="${DB_PASSWORD}"
    DATABASE_URL="postgresql://${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
fi

echo "================================================================"
echo "PROJECT SENTINEL: Automated Logical Backup"
echo "Timestamp: ${TIMESTAMP}"
echo "Target File: ${BACKUP_FILE}"
echo "================================================================"

fail() {
    echo "$(date +"%Y-%m-%d %H:%M:%S") BACKUP FAILED: $1" >> "${FAILURE_LOG}"
    rm -f "${BACKUP_FILE}" "${CHECKSUM_FILE}" "${MANIFEST_FILE}"
    echo "ERROR: $1" >&2
    exit 1
}

echo "Step 1: Executing pg_dump custom format archive..."
pg_dump --format=custom --compress=9 --verbose --schema=public --file="${BACKUP_FILE}" "${DATABASE_URL}" || fail "pg_dump failed."

echo "Step 2: Generating and verifying SHA-256 integrity checksum..."
sha256sum "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
sha256sum -c "${CHECKSUM_FILE}" || fail "Checksum verification failed."
cat "${CHECKSUM_FILE}"

echo "Step 3: Verifying backup archive header with pg_restore..."
TOC_ENTRIES="$(pg_restore --list "${BACKUP_FILE}" | wc -l)" || fail "pg_restore --list verification failed."
SIZE_BYTES="$(stat -c%s "${BACKUP_FILE}" 2>/dev/null || stat -f%z "${BACKUP_FILE}")"
SHA256="$(cut -d' ' -f1 "${CHECKSUM_FILE}")"

cat > "${MANIFEST_FILE}" <<EOF
{
  "timestamp": "${TIMESTAMP}",
  "database": "${DB_NAME:-postgres}",
  "file": "$(basename "${BACKUP_FILE}")",
  "sha256": "${SHA256}",
  "size_bytes": ${SIZE_BYTES},
  "toc_entries": ${TOC_ENTRIES},
  "verified": true,
  "restore_prerequisite": "Target database must have schema extensions plus uuid-ossp and pgcrypto before pg_restore, or tables using extensions.uuid_generate_v4() fail."
}
EOF

echo "Step 4: Retention - keep the latest 7 verified backups plus the Plan 0 restore point..."
# shellcheck disable=SC2012
ls -1t "${BACKUP_DIR}"/sentinel_backup_*.dump 2>/dev/null | tail -n +8 | while read -r old; do
    if [ "$(basename "${old}")" != "sentinel_backup_plan0.dump" ]; then
        rm -f "${old}" "${old}.sha256" "${old}.manifest.json"
    fi
done

echo "================================================================"
echo "Backup successfully created and verified!"
echo "Archive Size: $(du -h "${BACKUP_FILE}" | cut -f1)"
echo "TOC entries: ${TOC_ENTRIES}"
echo "================================================================"