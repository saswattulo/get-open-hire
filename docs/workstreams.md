# Workstreams for parallel agents

Four tracks. Schema lands first; the others build against the contracts in `docs/` while it does.

| # | Workstream | Owns | Depends on | Done when |
| --- | --- | --- | --- | --- |
| 1 | Database | `db/`, `docs/schema.md` | none | Migration applies cleanly on Neon and Supabase, seed script, tests for dedupe hash and triggers |
| 2 | Ingest + read API Worker | `apps/api/`, `docs/api-ingest.md` | 1 (contract only to start) | Auth, validation, dedupe upsert, sightings, report endpoint, tracker endpoints, tests, rate limiting |
| 3 | MCP server | `packages/mcp/`, `docs/mcp.md` | 2 (contract) | Four tools work against a local Worker, published as `@getopenhire/mcp` |
| 4 | Frontend | `apps/web/`, `docs/seo-geo-aeo.md` | 2 (contract) | Responsive on phone, tablet, laptop; search, job page, report button, tracker dashboard, JSON-LD, sitemap, llms.txt |

Later tracks: source sync jobs (Notion, GitHub leads, Twitter agents), maintenance cron, donation page, admin CLI for keys.

## Rules for parallel work

- Each agent works in its own directory and on short-lived branches named per `docs/git-conventions.md`, for example `feat/db-initial-schema`, `feat/api-batch-ingest-endpoint`, `feat/mcp-push-jobs-tool`, `feat/web-responsive-job-list`. No generic names like `ws/db` or `wip`.
- Contracts in `docs/` are the interface. Change a contract only with an ADR and note it in the PR title.
- Rebase on `main` often. Small PRs.
- Shared types live in `packages/shared/` (zod schemas for job payloads). The Worker, MCP and frontend all import them.
- Every PR updates docs and, if it carries a decision, adds an ADR.

## Suggested repo layout

```
apps/api        Cloudflare Worker (ingest + read + report + tracker)
apps/web        Frontend (Cloudflare Pages)
packages/shared zod schemas, dedupe and normalisation functions
packages/mcp    MCP server
db/migrations   SQL
scripts/        key generation, seed, sync jobs
docs/           all documentation and ADRs
.github/        workflows (CI, sync cron)
```

## First tasks per agent

1. DB: finalise `0001_init.sql`, add `seed.sql`, write tests proving dedupe hash stability and the confidence function.
2. API: scaffold Worker with Hono, implement `POST /v1/jobs`, key auth, tests.
3. MCP: scaffold with the MCP TypeScript SDK, implement `push_jobs` and `check_duplicate` against the contract.
4. Web: scaffold, responsive shell, job list and detail with JSON-LD, using mocked API data.
