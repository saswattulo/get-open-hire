# Schema

Source of truth: `db/migrations/*.sql`. This file explains intent.

## Tables

| Table | Purpose |
| --- | --- |
| `sources` | One row per agent or pipeline. Holds the hashed API key, scopes and rate limit. Revoke one agent by setting `active = false`. |
| `companies` | Normalised companies (slug, name, website, logo). Optional link from jobs. |
| `jobs` | The job itself. Generic across all job boards. |
| `job_sightings` | Every report of a job by any source. The dedupe trail. |
| `job_reports` | Crowd votes: `closed`, `still_open`, `scam`, `wrong_info`. |
| `tracker_users` | No-login visitors with a random editable username. |
| `applications` | A tracker user's status per job. |

## Dedupe hash

```
dedupe_hash = sha256(
  normalise(company_name) + "|" + normalise(title) + "|" + normalise(city or country or "remote")
)
```

Normalise means lowercase, strip punctuation and legal suffixes (inc, llc, ltd, pvt), collapse whitespace. A job with the same hash from a second source adds a `job_sightings` row and bumps `last_seen_at` instead of creating a new job. If `apply_url` differs, keep the first and store others in `raw.alt_apply_urls`.

## Status lifecycle

`active` -> `likely_closed` (crowd confidence low) -> `expired` (not seen for N days, or source marked expired) -> `removed` (scam or takedown, hidden from search, kept for audit).

Never hard-delete.

## Crowd confidence

```
net = reports_closed - reports_open
confidence = clamp(1 - 0.25 * max(net, 0) + 0.15 * max(-net, 0), 0, 1)
status -> likely_closed when reports_closed >= 3 and reports_closed >= 2 * reports_open
```

Thresholds are starting values. Tune later and log it in an ADR.

Implemented in `db/migrations/0002_functions.sql` (ADR-0012):

- `recompute_job_confidence(job_id)` recounts `closed` and `still_open` votes, sets counters, confidence and status. Only `active` and `likely_closed` jobs change status; the job returns to `active` when the rule no longer holds.
- `apply_job_report(job_id, visitor_hash, report_type)` upserts the visitor's single vote (latest wins) and returns the new counters. A trigger on `job_reports` keeps the job in sync for any write.
- `scam` and `wrong_info` are stored but do not touch counters or status.

## Stale expiry

Maintenance cron: `select expire_stale_jobs();` (default 21 days, or pass a number of days) sets `expired` on `active` and `likely_closed` jobs whose `last_seen_at` is older, and returns how many. Per-source overrides allowed later.

## Constraints and indexes

All constraints are named (`jobs_status_check`, `job_reports_one_vote_per_visitor`, ...) so API error handling and later `ALTER`s can refer to them. `job_sightings` uses `UNIQUE NULLS NOT DISTINCT` so a missing `source_url` cannot create duplicate sightings (needs Postgres 15+). Listing, expiry and country indexes are partial on live statuses to stay small as expired rows accumulate.

## Salary

Stored as min, max, currency (ISO 4217) and period. Never convert currencies in the database.

## Search

`jobs.search` is a generated weighted tsvector (title A, company B, location C, description D) with GIN index. `pg_trgm` on title helps typos. Revisit external search only if this stops being enough (new ADR).

## Privacy

- API keys: SHA-256 hash only.
- Visitor hash: SHA-256 of IP + user agent + daily rotating salt. Raw IP never stored.
- Tracker username is public-ish by design. Do not store anything sensitive in notes. Show a warning in the UI.
