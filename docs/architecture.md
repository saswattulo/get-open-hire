# Architecture

## Goals

Free for users, near-zero operating cost, easy for many agents to push jobs, discoverable by search and AI engines.

## Components

```
 Agents / pipelines                                   Visitors
 (APIs, Grok->Notion, GitHub leads,                       |
  Twitter scrapers, other agents)                         v
        |                                       Cloudflare Pages (frontend, SSR/static)
        v                                                 |
  MCP server  ---->  Ingest Worker  <---- Public read API (Worker)
  (wraps ingest)     (auth, validate,                     |
        ^             normalise, dedupe)                  |
        |                    |                            |
  Sync jobs (GitHub          v                            |
  Actions cron: Notion,   Postgres (Neon or Supabase free) <+
  GitHub repos -> ingest)
```

## Components in detail

1. **Postgres** (Neon or Supabase free tier). Full-text search via `tsvector` and `pg_trgm`. See `schema.md`.
2. **Ingest Worker** (Cloudflare Workers). The only writer of jobs. API-key auth, zod validation, normalisation, dedupe upsert, sighting log. See `api-ingest.md`.
3. **MCP server**. Thin wrapper over the ingest and read APIs so any agent can call tools: `push_jobs`, `check_duplicate`, `search_jobs`, `mark_job_expired`. See `mcp.md`.
4. **Public read + report API** (Worker). Search, job detail, closed/open reports, tracker endpoints. Rate limited.
5. **Frontend** (Cloudflare Pages). Server-rendered or pre-rendered for SEO. See `seo-geo-aeo.md`.
6. **Sync jobs** (GitHub Actions cron). Pull from Notion and GitHub lead stores and post to ingest. Existing pipelines are not rewritten.
7. **Maintenance cron** (Worker cron trigger). Expires stale jobs using `last_seen_at`, recomputes freshness scores, regenerates sitemaps.

## Data flow: ingest

1. Agent sends job(s) with `Authorization: Bearer <key>`.
2. Worker hashes the key, looks up the source, checks `write` scope and rate limit.
3. Payload validated and normalised (company slug, location, salary, URL canonicalisation).
4. `dedupe_hash` computed. Upsert into `jobs`. Insert a row in `job_sightings` (job, source, source_url, seen_at).
5. `last_seen_at` bumped. Raw payload stored in `raw`.

## Data flow: crowd verification

Visitors report `closed`, `still_open`, `scam` or `wrong_info`. One vote per visitor per job (hashed IP + UA + daily salt). Counters and a confidence score on `jobs` drive a "likely closed" badge and lower ranking. Jobs are never auto-deleted from reports. See ADR-0004.

## Data flow: application tracker

Visitor gets a random editable username (for example `quiet-otter-42`). No login. It maps to `tracker_users`, and `applications` rows record status per job (`saved`, `applied`, `interview`, `offer`, `rejected`, `not_a_fit`) with an optional note. The same username on another device shows the same dashboard. Optional email can be added for recovery. See ADR-0005.

## Cost model

| Piece | Service | Cost |
| --- | --- | --- |
| Frontend | Cloudflare Pages | free |
| API + ingest | Cloudflare Workers free plan | free until about 100k requests/day |
| Database | Neon or Supabase free tier | free |
| Cron | GitHub Actions on a public repo + Worker cron | free |
| Domain | getopenhire.org | about 8.50 USD per year |

Watch items: Worker request limits, database storage cap, Neon compute hours. Revisit with an ADR if any limit is near.

## Non-goals (for now)

User accounts and passwords, employer accounts, paid placements, applying inside the site (we link out to the original apply URL).
