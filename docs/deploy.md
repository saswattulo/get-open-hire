# Deploy: Neon database and Vercel

Order: database, then environment variables, then first API key, then check.

## 1. Neon (Postgres)

1. Create a free project at neon.tech (any region near your Vercel functions; Postgres 16 or newer).
2. Copy the **pooled** connection string (host contains `-pooler`). It looks like `postgres://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`.
3. From your machine, apply the schema:

```bash
DATABASE_URL='postgres://...' node scripts/migrate.mjs
```

It applies `db/migrations/*.sql` in order, once each, and is safe to re-run.
Optional sample data for a preview: `psql "$DATABASE_URL" -f db/seed.sql` (do not seed production).

## 2. Vercel environment variables

Project settings, Environment Variables (Production and Preview):

| Name | Value |
| --- | --- |
| `DATABASE_URL` | the pooled Neon string |
| `VISITOR_HASH_SALT_SECRET` | a long random string, for example `openssl rand -hex 32` |
| `SITE_ORIGIN` | optional; comma-separated extra origins allowed by CORS |

Redeploy after adding them. (The Neon integration in the Vercel marketplace can add `DATABASE_URL` for you; check it is the pooled string.)

## 3. First API key

```bash
DATABASE_URL='postgres://...' node scripts/create-source.mjs my-first-agent agent
```

Prints the key once. Store it as a secret for the agent (GitHub Actions secret, or `OPENHIRE_API_KEY` for the MCP server). Create one source per agent so each can be revoked alone (`update sources set active = false where name = '...'`).

## 4. Check

```bash
curl https://YOUR_DOMAIN/api/healthz
curl -X POST https://YOUR_DOMAIN/api/v1/jobs \
  -H "Authorization: Bearer goh_live_..." -H "Content-Type: application/json" \
  -d '{"jobs":[{"title":"Test Engineer","company_name":"Example Co","apply_url":"https://example.com/jobs/1"}]}'
```

Expect `created`, then `duplicate` if you send it again. Then `GET /api/v1/search?q=test`.

## Limits to watch (free tiers)

Neon: storage and compute hours, and the first request after idle is slower. Vercel Hobby: usage caps and a non-commercial clause (ADR-0021, ADR-0023).
