#!/usr/bin/env bash
# Applies migrations and seed to an EMPTY scratch database, then runs every test.
# Usage: DATABASE_URL=postgres://user@localhost:5432/goh_test db/tests/run.sh
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL to an empty scratch database}"
cd "$(dirname "$0")/.."
psql_() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }

for f in migrations/*.sql; do echo "migrate $f"; psql_ -f "$f"; done
echo "seed"; psql_ -f seed.sql >/dev/null
for f in tests/0*.sql; do psql_ -f "$f"; done
echo "ALL TESTS PASSED"
