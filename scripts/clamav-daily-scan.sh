#!/usr/bin/env bash
# Daily ClamAV malware scan for DauThauNXB application files & temp dirs (TCVN 14423:2026 4.10.2.1).
set -euo pipefail
LOG_DIR="/home/nxb/DauThauNXB/runtime/security-logs"
mkdir -p "$LOG_DIR"
STAMP="$(date -u +%Y%m%d)"
LOG_FILE="$LOG_DIR/clamav-${STAMP}.log"
clamscan -ri --exclude-dir="node_modules|\.git|\.next" /home/nxb/DauThauNXB /tmp > "$LOG_FILE" 2>&1 || true
find "$LOG_DIR" -name "clamav-*.log" -mtime +35 -delete
