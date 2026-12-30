#!/usr/bin/env bash
# Chuẩn bị chứng chỉ, mật khẩu và cấu hình cho Wazuh + OpenDLP. Chạy lại được: thứ đã có thì giữ nguyên.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
STATE="${DLP_STATE:-$ROOT/runtime/dlp}"; ENV="$STATE/secrets.env"
AUDIT="${QLDT_AUDIT_LOGS:-$ROOT/runtime/audit-logs}"; NGINX="${QLDT_NGINX_LOGS:-$ROOT/runtime/nginx-logs}"
umask 077
mkdir -p "$STATE/certs" "$STATE/security" "$STATE/manager/rules" "$AUDIT"
random() { openssl rand -hex "$1"; }

if [ ! -f "$ENV" ]; then
  cat > "$ENV" <<EOF
# Do setup.sh sinh ra. Không đưa vào Git, không gửi cho ai.
DLP_STATE=$STATE
QLDT_AUDIT_LOGS=$AUDIT
QLDT_NGINX_LOGS=$NGINX
OPENDLP_TOKEN=$(random 24)
WAZUH_ADMIN_PASSWORD=$(random 20)
WAZUH_DASHBOARD_PASSWORD=$(random 20)
WAZUH_API_PASSWORD=Qd-$(random 16)A.7
WAZUH_READER_PASSWORD=$(random 20)
WAZUH_ENROLL_PASSWORD=$(random 16)
WAZUH_CLUSTER_KEY=$(random 16)
EOF
fi
set -a; . "$ENV"; set +a

if [ ! -f "$STATE/certs/root-ca.pem" ]; then
  docker run --rm --hostname wazuh-certs-generator -e CERT_TOOL_VERSION=4.14 -e CERT_TOOL_REPOSITORY=prod \
    -v "$STATE/certs:/certificates" -v "$HERE/config/certs.yml:/config/certs.yml:ro" wazuh/wazuh-certs-generator:0.0.5
  # Tệp do container tạo thuộc root. Mỗi dịch vụ chạy bằng tài khoản khác nhau nên phải đọc được; thư mục cha chỉ chủ máy vào được.
  docker run --rm -v "$STATE/certs:/c" --entrypoint sh alpine:3.25 -c "chown -R $(id -u):$(id -g) /c && chmod 755 /c && chmod 644 /c/*"
fi

IMAGE=wazuh/wazuh-indexer:4.14.12; SEC=/usr/share/wazuh-indexer/config/opensearch-security
if [ ! -f "$STATE/security/internal_users.yml" ]; then
  hash() { docker run --rm -e PW="$1" --entrypoint bash "$IMAGE" -c 'JAVA_HOME=/usr/share/wazuh-indexer/jdk bash /usr/share/wazuh-indexer/plugins/opensearch-security/tools/hash.sh -env PW 2>/dev/null' | grep '^\$2'; }
  A="$(hash "$WAZUH_ADMIN_PASSWORD")"; D="$(hash "$WAZUH_DASHBOARD_PASSWORD")"; R="$(hash "$WAZUH_READER_PASSWORD")"
  [ -n "$A" ] && [ -n "$D" ] && [ -n "$R" ] || { echo "Không tạo được mã băm mật khẩu" >&2; exit 1; }
  docker run --rm --entrypoint cat "$IMAGE" "$SEC/roles.yml" > "$STATE/security/roles.yml"
  docker run --rm --entrypoint cat "$IMAGE" "$SEC/roles_mapping.yml" > "$STATE/security/roles_mapping.yml"
  cat >> "$STATE/security/roles.yml" <<'EOF'

# Trang quản trị QLDT chỉ đọc được cảnh báo, không sửa, không xóa.
qldt_reader:
  reserved: true
  cluster_permissions: ["cluster:monitor/health", "cluster:monitor/main"]
  index_permissions:
    - index_patterns: ["wazuh-alerts-*"]
      allowed_actions: ["read"]
EOF
  cat >> "$STATE/security/roles_mapping.yml" <<'EOF'

qldt_reader:
  reserved: true
  users: ["qldt_reader"]
EOF
  cat > "$STATE/security/internal_users.yml" <<EOF
_meta: { type: "internalusers", config_version: 2 }
admin: { hash: "$A", reserved: true, backend_roles: ["admin"], description: "Quản trị" }
kibanaserver: { hash: "$D", reserved: true, description: "Màn hình Wazuh" }
qldt_reader: { hash: "$R", reserved: true, description: "QLDT đọc cảnh báo" }
EOF
fi
sed "s/@CLUSTER_KEY@/$WAZUH_CLUSTER_KEY/" "$HERE/config/ossec.conf.template" > "$STATE/manager/ossec.conf"
cp "$HERE/config/qldt_rules.xml" "$STATE/manager/rules/qldt_rules.xml"
# Tìm tệp nhật ký mới mỗi 10 giây thay vì 64 giây.
printf 'logcollector.vcheck_files=10\n' > "$STATE/manager/local_internal_options.conf"
printf '%s\n' "$WAZUH_ENROLL_PASSWORD" > "$STATE/manager/authd.pass"
chmod 700 "$STATE"; chmod 755 "$STATE/security" "$STATE/manager" "$STATE/manager/rules"; chmod 644 "$STATE"/security/*.yml "$STATE/manager/ossec.conf" "$STATE/manager/local_internal_options.conf" "$STATE/manager/rules/"*.xml; chmod 640 "$STATE/manager/authd.pass"
chmod 755 "$AUDIT"
echo "Xong. Chạy tiếp: docker compose -f deploy/dlp/docker-compose.yml --env-file ${ENV#"$ROOT"/} up -d"
