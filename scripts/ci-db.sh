#!/usr/bin/env bash
# Database checks used by CI and runnable locally. Needs a Postgres 15+ server and a role that can create
# databases and extensions (superuser locally).
# Usage: PG_URL=postgres://postgres:pg@localhost:5432/postgres scripts/ci-db.sh
#   1. goh_seed_twice: apply db/migrations in order, run db/seed.sql twice, row counts must not change.
#   2. goh_test:       run db/tests/run.sh on an empty database (migrate, seed, SQL assertions).
set -euo pipefail
: "${PG_URL:?set PG_URL to a server URL, e.g. postgres://postgres:pg@localhost:5432/postgres}"
cd "$(dirname "$0")/.."

# Swap the database name in PG_URL (everything after the last slash, before any query string).
url_for() { printf '%s' "$PG_URL" | sed -E "s#/[^/?]*(\?.*)?\$#/$1\1#"; }
psql_() { psql -v ON_ERROR_STOP=1 -q "$@"; }

for db in goh_seed_twice goh_test; do
  psql_ "$PG_URL" -c "drop database if exists $db" -c "create database $db"
done

echo "== migrations in order, seed twice"
SEED_URL=$(url_for goh_seed_twice)
for f in db/migrations/*.sql; do echo "migrate $f"; psql_ "$SEED_URL" -f "$f"; done
counts() { psql_ "$SEED_URL" -At -c "select (select count(*) from jobs) || ',' || (select count(*) from sources)"; }
psql_ "$SEED_URL" -f db/seed.sql >/dev/null
first=$(counts)
psql_ "$SEED_URL" -f db/seed.sql >/dev/null
second=$(counts)
if [ "$first" != "$second" ]; then echo "seed is not idempotent: $first then $second" >&2; exit 1; fi
echo "seed idempotent (jobs,sources = $first)"

echo "== db/tests/run.sh"
DATABASE_URL=$(url_for goh_test) db/tests/run.sh
