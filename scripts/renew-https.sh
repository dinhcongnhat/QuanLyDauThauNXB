#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker run --rm \
  -v "$PWD/runtime/letsencrypt:/etc/letsencrypt" \
  -v "$PWD/runtime/acme-challenge:/var/www/certbot" \
  certbot/certbot renew --webroot --webroot-path /var/www/certbot --non-interactive "$@"
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
