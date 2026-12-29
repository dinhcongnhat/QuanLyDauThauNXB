#!/usr/bin/env bash
# Daily Nginx access/error log rotation keeping >= 31 daily archives (TCVN 14423:2026 4.8.2.1).
set -euo pipefail
LOG_DIR="/home/nxb/DauThauNXB/runtime/nginx-logs"
KEEP_DAYS="${NGINX_LOG_KEEP_DAYS:-35}"
STAMP="$(date -u +%Y%m%d)"
mkdir -p "$LOG_DIR"
rotated=0
for name in access.log error.log; do
  if [ -s "$LOG_DIR/$name" ]; then
    mv "$LOG_DIR/$name" "$LOG_DIR/${name}.${STAMP}"
    rotated=1
  fi
done
if [ "$rotated" = "1" ]; then
  docker exec dauthaunxb-nginx-1 nginx -s reopen 2>/dev/null || true
  for name in access.log error.log; do
    [ -f "$LOG_DIR/${name}.${STAMP}" ] && gzip -f "$LOG_DIR/${name}.${STAMP}"
  done
fi
find "$LOG_DIR" -name "*.log.*.gz" -mtime +"$KEEP_DAYS" -delete
