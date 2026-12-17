# ADR-0003: Single ingest door and deduplication

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Many agents and sources will report the same job. We need one validated way in and no duplicates.

## Decision

Only the ingest Worker writes job rows. Each job gets dedupe_hash = sha256(normalised company | title | city or country or remote). A repeat hash records a row in job_sightings and bumps last_seen_at. Raw source payload is kept in jobs.raw. Existing Notion and GitHub pipelines are not rewritten; small sync jobs post their data to the ingest API.

## Consequences

One place to enforce validation, auth and rate limits. Hash can miss near-duplicates (different title wording); a fuzzy-match pass using pg_trgm can be added later via a new ADR. Last_seen_at drives auto-expiry.
