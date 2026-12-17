# Database

Postgres 15 or newer (uses `UNIQUE NULLS NOT DISTINCT`, `pg_trgm`, `pgcrypto`). Verified on Postgres 16. Schema intent lives in `docs/schema.md`.

```
db/
  migrations/   0001_init.sql, 0002_functions.sql  (apply in order, never edit applied files)
  seed.sql      sample data for local development, idempotent, not for production
  tests/        plain SQL assertions + run.sh
```

## Run locally

Any local Postgres works. With Docker:

```bash
docker run --rm -d --name goh-pg -e POSTGRES_PASSWORD=pg -p 5432:5432 postgres:16
export DATABASE_URL=postgres://postgres:pg@localhost:5432/postgres
psql "$DATABASE_URL" -c 'create database goh_dev'
export DATABASE_URL=postgres://postgres:pg@localhost:5432/goh_dev
```

Apply migrations and seed:

```bash
for f in db/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql
```

The extensions need a role allowed to create them (superuser locally; on Neon and Supabase `pg_trgm` and `pgcrypto` are available to the project owner).

## Run the tests

Use an empty scratch database. The runner applies migrations and seed, then every `db/tests/0*.sql`:

```bash
psql "$DATABASE_URL" -c 'create database goh_test'
DATABASE_URL=postgres://postgres:pg@localhost:5432/goh_test db/tests/run.sh
```

Expected last line: `ALL TESTS PASSED`. Each test file runs in a transaction that is rolled back, and the files also pass on an unseeded database (except `05_seed.sql`, which checks the seed). To run one file: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/02_confidence.sql`.

## Handy functions

```sql
-- record a visitor vote (one per visitor per job, latest wins); returns new counters
select * from apply_job_report('<job uuid>', '<sha256 hex of visitor>', 'closed');

-- recount votes for a job (normally done by the job_reports trigger)
select recompute_job_confidence('<job uuid>');

-- maintenance cron: expire jobs not seen for N days (default 21), returns count
select expire_stale_jobs();
select expire_stale_jobs(30);
```

## Adding a migration

Create `db/migrations/NNNN_short_name.sql`, add tests, update `docs/schema.md`, and log an ADR if it is a schema or contract decision (`.claude/skills/log-decision/SKILL.md`).

## Applying to a real database

`DATABASE_URL=... node scripts/migrate.mjs` applies the migrations once each and records them in `schema_migrations`. See `docs/deploy.md`.
