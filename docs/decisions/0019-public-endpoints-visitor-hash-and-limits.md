# ADR-0019: Public endpoints: visitor hash, per-visitor limits, caching and typo search

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context
The frontend needs unauthenticated search, job detail, crowd reports and the no-login tracker (ADR-0004, ADR-0005). They share the Worker with the ingest API, so they must not weaken API-key auth, must not store raw IPs (AGENTS.md), and must stay inside free tiers (ADR-0001). Reports are one vote per visitor per job, which needs a stable but private visitor identity.

## Decision
- **Routing.** Public routes are registered before the API-key middleware, one route at a time, so ingest auth is unchanged and an unknown `/v1/*` path still answers 401.
- **Visitor hash.** `visitor_hash = sha256(ip | user_agent | daily_salt)` and `daily_salt = sha256(VISITOR_HASH_SALT_SECRET : YYYY-MM-DD UTC)`. IP comes from `CF-Connecting-IP`, then `X-Forwarded-For`. Nothing raw is stored or logged. The daily rotation means a visitor can vote again the next day, and the hash cannot be linked across days without the secret. The same hash is the rate-limit key. If the secret is not configured the endpoints answer 503 instead of hashing with a weak salt.
- **Rate limits.** Per visitor hash and per bucket, in memory per isolate (same trade-off as ADR-0016): 120/min reads, 20/min reports, 20/min tracker, 10/min tracker creation. 429 carries `Retry-After`.
- **Caching.** `Cache-Control: public, s-maxage=300` on 200 responses of search and job detail (matches the 5 minute edge cache in the SSR plan). Everything else, and every error, is `no-store`. The Worker only sets headers; it does not use the Cache API.
- **CORS.** Only on public routes, for the origins in `SITE_ORIGIN` (comma separated, default `https://getopenhire.org` and `https://www.getopenhire.org`). Ingest stays without CORS.
- **Search.** Weighted tsvector match (`websearch_to_tsquery`, so no user input can raise a syntax error) OR trigram similarity on the title (`%` and `<%`) as typo fallback, both index backed. Score is `ts_rank_cd` with weights title 1.0, company 0.5, location 0.2, description 0.05, plus `0.4 * word_similarity(q, title)`, times 0.4 for `likely_closed`. Expired and removed jobs are hidden. Facet counts ignore the remote and type filters.
- **Tracker.** The username is the only credential (ADR-0005): anyone who knows it can read and edit that tracker. Chosen names are validated (3 to 32 chars, `a-z0-9` and single hyphens, reserved words blocked); generated names are `adjective-animal-NN`. Applications to removed jobs are hidden, applications to expired jobs stay visible.

## Consequences
- Rate limits are approximate and per isolate; a determined client can exceed them across isolates. The unique vote per (job, visitor_hash) still bounds report abuse per day per visitor identity, but not a client that rotates IP and user agent. Revisit with Cloudflare rate limiting rules if abuse shows up.
- Typo tolerance is trigram based: missing or extra letters and multi-word queries work, a transposed short word such as `pyhton` alone does not (word similarity 0.29). Adding `fuzzystrmatch` would need a migration.
- The trigram branch only covers the title. Company typos are not matched. Both can be revisited with a new ADR.
- `VISITOR_HASH_SALT_SECRET` becomes a required Worker secret. Rotating it resets everyone's votes for that day.
- The listing without a query sorts by `likely_closed` first, which cannot use `jobs_listing_idx` for ordering; fine at current size, revisit if the table grows large.
