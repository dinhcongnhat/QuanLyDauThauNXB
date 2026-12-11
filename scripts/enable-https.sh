#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -f .env || { echo 'Create .env from .env.example first.'; exit 1; }
mkdir -p runtime/acme-challenge runtime/letsencrypt
docker compose -f docker-compose.yml up -d --no-deps nginx
docker run --rm \
  -v "$PWD/runtime/letsencrypt:/etc/letsencrypt" \
  -v "$PWD/runtime/acme-challenge:/var/www/certbot" \
  certbot/certbot certonly --webroot --webroot-path /var/www/certbot \
  --domain dauthau.nxbctqg.net --agree-tos --register-unsafely-without-email --non-interactive
# Enable TLS only after the CA has verified that this server owns the domain.
python3 - <<'PY'
from pathlib import Path
path = Path('.env')
values = {'APP_URL': 'https://dauthau.nxbctqg.net',
          'COMPOSE_FILE': 'docker-compose.yml:docker-compose.tls.yml'}
lines = path.read_text().splitlines()
lines = [line for line in lines if line.split('=', 1)[0] not in values]
path.write_text('\n'.join(lines) + '\n' + ''.join(k + '=' + v + '\n' for k, v in values.items()))
path.chmod(0o600)
PY
docker compose up -d --no-deps backend nginx
docker compose exec -T nginx nginx -t
echo 'HTTPS enabled. Install daily certificate renewal using scripts/renew-https.sh.'
