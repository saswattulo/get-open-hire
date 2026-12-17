---
name: add-ingest-source
description: Add a new job source (agent, scraper, API or sync job) that pushes jobs into Get Open Hire through the ingest API or MCP server.
---

# Add an ingest source

1. Create a source row and key with `DATABASE_URL=... node scripts/create-source.mjs <name> <type> [scopes] [rate_limit_per_min]` (see `docs/deploy.md`). The key is shown once. Store it as a secret (GitHub Actions secret or agent env var `OPENHIRE_API_KEY`). Never commit it.
2. Map the source's fields to the job payload in `docs/api-ingest.md`. Required: `title`, `company_name`, `apply_url`. Pass the original record in `raw`. Set `source_url`.
3. Call `check_duplicate` first for big batches, then `push_jobs` (max 100 per call).
4. Do not invent data. Leave a field out if the source does not provide it.
5. Handle per-row results: `created`, `duplicate`, `rejected`. Log rejects, do not retry them unchanged.
6. Respect the source's rate limit. On 429 wait for `Retry-After`.
7. Add a short note on the new source to `docs/sources.md` (what it is, schedule, owner).
8. If the source needs a new field or contract change, log an ADR with the `log-decision` skill first.
