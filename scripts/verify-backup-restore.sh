#!/usr/bin/env bash
# Automated backup integrity & restore drill verification (TCVN 14423:2026 4.11.2.1a & 4.11.2.3).
set -euo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/home/nxb/backups/dauthau/automated}"
LATEST_DIR="$(find "$BACKUP_ROOT" -mindepth 2 -maxdepth 2 -type d 2>/dev/null | sort | tail -n 1)"
if [ -z "$LATEST_DIR" ]; then
  echo "[verify-backup] No automated backup found under $BACKUP_ROOT" >&2
  exit 1
fi

echo "[verify-backup] Verifying snapshot: $LATEST_DIR"
(cd "$LATEST_DIR" && sha256sum -c SHA256SUMS)

DUMP_FILE="$LATEST_DIR/qlda_nxb.dump"
TABLE_COUNT="$(docker exec -i dauthaunxb-postgres-1 pg_restore --list < "$DUMP_FILE" | grep -c "TABLE DATA" || true)"
if [ "$TABLE_COUNT" -lt 1 ]; then
  echo "[verify-backup] Invalid pg_dump archive" >&2
  exit 1
fi

DRILL_DB="qlda_nxb_restore_drill_$(date +%s)"
docker exec dauthaunxb-postgres-1 psql -U "${POSTGRES_USER:-postgres}" -d postgres -c "CREATE DATABASE \"$DRILL_DB\";" >/dev/null
trap 'docker exec dauthaunxb-postgres-1 psql -U "${POSTGRES_USER:-postgres}" -d postgres -c "DROP DATABASE IF EXISTS \"$DRILL_DB\";" >/dev/null 2>&1 || true' EXIT
docker exec -i dauthaunxb-postgres-1 pg_restore -U "${POSTGRES_USER:-postgres}" -d "$DRILL_DB" --no-owner --no-privileges < "$DUMP_FILE" >/dev/null
USER_ROWS="$(docker exec dauthaunxb-postgres-1 psql -U "${POSTGRES_USER:-postgres}" -d "$DRILL_DB" -tAc "SELECT count(*) FROM users;")"
echo "[verify-backup] Restore drill PASSED: $TABLE_COUNT tables restored, users=$USER_ROWS"
