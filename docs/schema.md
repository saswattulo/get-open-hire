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

## Stale expiry

Maintenance cron: if `last_seen_at < now() - interval '21 days'`, set `expired`. Per-source overrides allowed later.

## Salary

Stored as min, max, currency (ISO 4217) and period. Never convert currencies in the database.

## Search

`jobs.search` is a generated weighted tsvector (title A, company B, location C, description D) with GIN index. `pg_trgm` on title helps typos. Revisit external search only if this stops being enough (new ADR).

## Privacy

- API keys: SHA-256 hash only.
- Visitor hash: SHA-256 of IP + user agent + daily rotating salt. Raw IP never stored.
- Tracker username is public-ish by design. Do not store anything sensitive in notes. Show a warning in the UI.
