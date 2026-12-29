#!/usr/bin/env bash
# Automated application backup for DauThauNXB (TCVN 14423:2026 4.11.2, complements daily VM host Snapshot).
# Backs up PostgreSQL qlda_nxb (-Fc), deployment configs, TLS certs & SHA-256 checksums with 14d/8w/12m retention.
set -euo pipefail

REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-/home/nxb/backups/dauthau/automated}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-12}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
DOW="$(date -u +%u)"
DOM="$(date -u +%d)"

TIER="daily"
if [ "$DOM" = "01" ]; then
  TIER="monthly"
elif [ "$DOW" = "7" ]; then
  TIER="weekly"
fi

TARGET_DIR="$BACKUP_ROOT/$TIER/$STAMP"
umask 077
mkdir -p "$TARGET_DIR"

echo "[backup-dauthau] Starting $TIER backup at $STAMP -> $TARGET_DIR"

# 1. PostgreSQL qlda_nxb
docker exec dauthaunxb-postgres-1 pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-qlda_nxb}" -Fc \
  > "$TARGET_DIR/qlda_nxb.dump"

# 2. Deployment configs, Nginx, Prisma schema & FileMau templates
tar -czf "$TARGET_DIR/configs.tar.gz" -C "$REPO_DIR" \
  docker-compose.yml docker-compose.tls.yml nginx.conf nginx-tls.conf nginx-locations.conf \
  backend/prisma/schema.prisma deploy

# 3. MinIO bucket data (qldanxb) streamed via stdout to preserve nxb ownership & 0600 permissions
if docker volume inspect dauthaunxb_minio_data >/dev/null 2>&1; then
  docker run --rm -v dauthaunxb_minio_data:/data:ro dauthaunxb-nginx \
    tar -czf - -C /data . > "$TARGET_DIR/minio_data.tar.gz" 2>/dev/null || \
  docker exec dauthaunxb-minio-1 tar -czf - -C /data . > "$TARGET_DIR/minio_data.tar.gz" 2>/dev/null || true
fi

# 4. Optional GPG AES-256 encryption
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && [ -r "$BACKUP_PASSPHRASE_FILE" ]; then
  for f in "$TARGET_DIR"/*; do
    gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "${f}.gpg" "$f"
    rm -f "$f"
  done
fi

# 5. SHA-256 integrity manifest
(cd "$TARGET_DIR" && sha256sum * > SHA256SUMS)
chmod 600 "$TARGET_DIR"/*

# 6. Optional off-host rsync sync
SYNCED_REMOTE="false"
if [ -n "${BACKUP_REMOTE_TARGET:-}" ]; then
  rsync -az --mkpath "$TARGET_DIR/" "${BACKUP_REMOTE_TARGET}/${TIER}/${STAMP}/"
  SYNCED_REMOTE="true"
fi

# 7. Tiered retention pruning
prune_tier() {
  local dir="$BACKUP_ROOT/$1" keep="$2"
  [ -d "$dir" ] || return 0
  ls -1dt "$dir"/* 2>/dev/null | tail -n +"$((keep + 1))" | xargs -r rm -rf --
}
prune_tier daily "$KEEP_DAILY"
prune_tier weekly "$KEEP_WEEKLY"
prune_tier monthly "$KEEP_MONTHLY"

STATUS_FILE="$BACKUP_ROOT/last-status.json"
cat > "$STATUS_FILE" <<JSON
{"ok":true,"tier":"$TIER","timestamp":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","path":"$TARGET_DIR","encrypted":$( [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && echo true || echo false ),"remoteSynced":$SYNCED_REMOTE}
JSON
chmod 600 "$STATUS_FILE"
echo "[backup-dauthau] Completed successfully: $TARGET_DIR"
