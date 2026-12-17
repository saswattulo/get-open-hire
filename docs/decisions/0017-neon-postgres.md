# ADR-0017: Neon as the Postgres provider

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0002 left the free Postgres provider open between Neon and Supabase. The Worker uses postgres.js behind a Queryable interface (ADR-0014), so either works.

## Decision

Use Neon's free tier. It is plain Postgres with pg_trgm and pgcrypto, has a serverless driver, and fits Cloudflare Workers well. Supabase stays a fallback because nothing in the code is provider specific.

## Consequences

Compute scales to zero when idle, so the first request after a quiet period is slower. The free tier has storage and compute-hour caps; monitor them and keep a scripted export. Migrations must apply cleanly on Neon (not yet verified). Revisit with a new ADR if limits bite.
