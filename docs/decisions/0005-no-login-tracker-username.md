# ADR-0005: No-login application tracker with username

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Applicants want to track which jobs they saved, applied to, or rejected as not a fit, across phone, tablet and laptop, without creating an account. An earlier idea was a six-word recovery code. Saswat judged that hard to remember and said exposure of a tracker is low risk.

## Decision

Use a short random username (for example quiet-otter-42), editable by the user and optional. The same username on any device loads the same dashboard. Optional email can be added later for recovery. Statuses: saved, applied, interview, offer, rejected, not_a_fit, plus an optional note. This supersedes the recovery-code idea.

## Consequences

Anyone who guesses or learns a username can view that tracker. Accepted trade-off. Show a clear warning not to put sensitive info in notes. Generate usernames with enough entropy to resist guessing at scale, rate limit lookups, and let users change their username. If abuse appears, add an optional PIN via a new ADR.
