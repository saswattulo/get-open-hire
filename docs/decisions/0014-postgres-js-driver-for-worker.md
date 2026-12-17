# ADR-0014: postgres.js as the Worker database driver

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0002 leaves the Neon vs Supabase pick to the DB workstream. The ingest Worker needs a driver now. Options: `@neondatabase/serverless` (HTTP and WebSocket, Neon only in practice), `postgres` (postgres.js, plain TCP via Workers sockets, works with any Postgres), `pg` (heavier, needs more Node shims).

## Decision

Use `postgres` (postgres.js) behind a tiny `Queryable` interface (`query(text, params) -> rows`). All SQL lives in one module, so swapping the driver, or moving to Hyperdrive, only touches the adapter. Tests run the real SQL against PGlite (in-process Postgres) and use an in-memory fake for HTTP-level tests. Requires the `nodejs_compat` compatibility flag. The connection string is a Worker secret (`DATABASE_URL`).

## Consequences

Neither Neon nor Supabase is locked in. TCP connections from Workers are opened per request (`max: 1`); if connection setup latency or limits become a problem, put Cloudflare Hyperdrive in front (free tier) via a new ADR. PGlite is a dev dependency only.
