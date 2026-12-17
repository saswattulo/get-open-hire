# ADR-0016: Best-effort in-isolate rate limiting for ingest

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

`sources.rate_limit_per_min` must be enforced per source. Durable Objects and KV counters add cost or write limits on the free plan. The Workers Rate Limiting binding has a fixed limit per binding, not per source. Database counters would add a write per request against the free-tier compute budget.

## Decision

Enforce a fixed one-minute window per source inside the Worker isolate, behind a `RateLimiter` interface. Limits come from the source row. Exceeding the limit returns 429 with `Retry-After`. The limit is per isolate, so the effective global ceiling can exceed the configured number when Cloudflare runs several isolates. It is a guard against runaway agents, not a security boundary: API keys, batch caps (100 rows) and the 21-day expiry cap the damage a rogue source can do, and revoking is one SQL update.

## Consequences

Cost stays at zero. Limits are approximate. If strict limits are needed, implement `RateLimiter` with a Durable Object or a database counter and log a new ADR.
