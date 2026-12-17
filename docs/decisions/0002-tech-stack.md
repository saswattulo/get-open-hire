# ADR-0002: Tech stack

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Need near-zero cost, low ops, fast global delivery, and a stack that many agents can work on in parallel.

## Decision

Frontend on Cloudflare Pages. API, ingest and cron on Cloudflare Workers (Hono, TypeScript). Database is Postgres on Neon or Supabase free tier with full-text search (tsvector plus pg_trgm). Scheduled sync and scraping on GitHub Actions (free for public repos). Shared zod schemas in a shared package. Alternatives considered: Cloudflare D1 (cheaper but weaker search and fewer extensions), Elasticsearch or Meilisearch (extra cost and ops), Vercel (bandwidth limits).

## Consequences

Postgres gives real FTS and room to grow. Free-tier database may pause or cap; keep exports scripted. Neon vs Supabase final pick is left to the DB workstream and must be logged as a new ADR.
