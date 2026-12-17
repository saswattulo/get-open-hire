# @openhire/api

The ingest Worker for Get Open Hire: Cloudflare Workers + Hono + TypeScript. It is the only writer of job rows. Contract: [`docs/api-ingest.md`](../../docs/api-ingest.md).

## Endpoints

| Method and path | Scope | What it does |
| --- | --- | --- |
| `POST /v1/jobs` | `write` | Batch (max 100) or single job. Per-row `created`, `duplicate` or `rejected`. |
| `POST /v1/jobs/check` | `write` or `read` | Which jobs would be duplicates. No writes. |
| `POST /v1/jobs/{id}/expire` | `write` | Marks a job `expired`, records the source. |
| `GET /v1/search`, `GET /v1/jobs/{slug}` | none | Public search and job detail, cached at the edge. See [`docs/api-public.md`](../../docs/api-public.md). |
| `POST /v1/jobs/{id}/report` | none | Crowd report (closed, still_open, scam, wrong_info), one vote per visitor per job. |
| `/v1/tracker/...` | none | No-login application tracker. |
| `GET /healthz` | none | Liveness. |

## Layout

```
src/app.ts        Hono app: API-key auth, rate limit, ingest routes (no I/O of its own)
src/public.ts     Public routes: search, detail, reports, tracker, CORS, per-visitor limits
src/http.ts       Shared error body and JSON body reader
src/db.ts         Db interface the app depends on
src/pg-db.ts      Postgres implementation (all SQL lives here) + postgres.js connection
src/ratelimit.ts  Per-source limiter (best effort per isolate, ADR-0016)
src/index.ts      Worker entry, wires the real pieces
test/             Fake DB for HTTP tests, PGlite tests for the SQL, opt-in real-driver e2e
```

Validation, normalisation, URL canonicalisation, HTML sanitising and the dedupe hash live in [`packages/shared`](../../packages/shared) so the MCP server and sync jobs use the same code.

## Run locally

```bash
npm install                      # at the repo root
cp apps/api/.dev.vars.example apps/api/.dev.vars   # then fill DATABASE_URL and VISITOR_HASH_SALT_SECRET
psql "$DATABASE_URL" -f db/migrations/0001_init.sql -f db/migrations/0002_functions.sql
npm run dev -w @openhire/api     # http://localhost:8787
```

Create a source and key (the key is shown once, only its hash is stored):

```bash
KEY="goh_live_$(openssl rand -base64 24 | tr '+/' '-_' | tr -d '=\n')"
HASH=$(printf %s "$KEY" | sha256sum | cut -d' ' -f1)
psql "$DATABASE_URL" -c "insert into sources (name, type, api_key_hash) values ('local-dev', 'manual', '$HASH')"
echo "$KEY"
```

Push a job:

```bash
curl -s localhost:8787/v1/jobs -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"jobs":[{"title":"AI Engineer","company_name":"Acme AI","apply_url":"https://acme.ai/careers/ai-engineer"}]}'
```

## Test and typecheck

```bash
npm run typecheck                 # whole workspace
npm test                          # unit tests, fake DB, PGlite (real SQL on the real migration)

# optional: also exercise the real postgres.js driver against a Postgres 15+ with 0001 and 0002 applied
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/goh npm test -w @openhire/api
```

## Deploy

```bash
npx wrangler secret put DATABASE_URL     # never commit secrets
npx wrangler secret put VISITOR_HASH_SALT_SECRET   # long random string, needed by the public endpoints
npm run deploy -w @openhire/api
```

`wrangler.toml` has no secrets. The `nodejs_compat` flag is required by postgres.js. Bundle is about 175 KB gzipped (wrangler dry run), well inside the free plan.

## Notes and limits

- Rate limiting is per Worker isolate, so it is approximate (ADR-0016).
- The Worker opens one short-lived Postgres connection per request (ADR-0014). Add Hyperdrive via a new ADR if connection setup becomes a bottleneck.
- Rows in a batch are processed sequentially so in-batch duplicates are detected. A 100-row batch is up to 100 round trips; keep an eye on Worker CPU time on the free plan.
- Nothing logs raw keys, IPs or user agents.

## Vercel

The same app also runs on Vercel as the `api` service (root `vercel.json`, entry `src/vercel.ts`). Vercel hands the service the original request path, so every route is under `/api` (for example `POST /api/v1/jobs`), and settings come from `process.env` instead of Worker bindings. Set `DATABASE_URL` (Neon pooled connection string), `VISITOR_HASH_SALT_SECRET` and, if needed, `SITE_ORIGIN` in the Vercel project's environment variables. The Worker entry (`src/index.ts`, `wrangler.toml`) is unchanged. See ADR-0023.
