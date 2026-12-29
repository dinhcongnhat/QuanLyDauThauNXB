#!/bin/sh
set -e

echo "Running Prisma migrations..."
node node_modules/prisma/build/index.js migrate deploy

echo "Seeding required default access data..."
# The seed is idempotent: it creates the initial administrator only when it
# does not exist and keeps existing accounts/passwords intact.
node dist/prisma/seed.js

echo "Starting backend..."
exec node dist/src/main
