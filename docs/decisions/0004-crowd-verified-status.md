# ADR-0004: Crowd-verified job status

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Applicants often find a job already closed. Visitors can tell us, and the site should show consensus, for example 3 visitors checked and 2 say closed.

## Decision

No-login reports of closed, still_open, scam and wrong_info. One vote per visitor per job using sha256(ip + user agent + daily salt). Jobs keep reports_closed and reports_open counters plus a confidence score. A job becomes likely_closed when reports_closed is at least 3 and at least twice reports_open. Still-open votes cancel closed votes so a single troll cannot bury a job. Jobs are never auto-deleted from reports. A likely_closed job is shown with a badge and ranked lower.

## Consequences

Hash-based voting is imperfect (shared IPs, VPNs). Thresholds are starting values and need tuning. Rate limit reports. Log any threshold change in a new ADR.
