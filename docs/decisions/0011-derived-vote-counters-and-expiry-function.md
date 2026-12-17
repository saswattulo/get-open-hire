# ADR-0011: Derived vote counters and SQL maintenance functions

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0004 defines crowd-verified status with counters on `jobs`. Counters kept by incrementing and decrementing drift when a visitor changes their vote, a report is deleted, or a write fails halfway. We also need a single tested implementation of the confidence formula and stale expiry that the Workers can call instead of re-implementing it in TypeScript.

## Decision

- `recompute_job_confidence(job_id)` recounts `closed` and `still_open` rows in `job_reports` every time and sets `reports_closed`, `reports_open`, `confidence` and status. No incremental counting.
- An `AFTER INSERT/UPDATE/DELETE` trigger on `job_reports` calls it, so counters are correct even for direct SQL writes.
- `apply_job_report(job_id, visitor_hash, report_type)` upserts the single vote per visitor (latest wins) and returns the new counters.
- `scam` and `wrong_info` are stored but never change counters or status. A moderator decides `removed`.
- Crowd votes only move a job between `active` and `likely_closed`, in both directions, so enough `still_open` votes restore a job. `expired` and `removed` are never changed by votes.
- `expire_stale_jobs(days default 21)` sets `expired` on live jobs not seen for `days` days, returns the count, never deletes.
- Formula and thresholds are unchanged from `docs/schema.md` and ADR-0004.

## Consequences

Each report costs one count query over that job's reports (small, covered by the unique index). Logic lives in Postgres, so the Worker must connect with a role allowed to call these functions; the "only the ingest Worker writes jobs" rule is enforced by roles, which are not defined yet (follow-up). Changing thresholds means a new migration that replaces the function plus a new ADR.
