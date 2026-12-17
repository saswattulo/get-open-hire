# ADR-0001: Product scope and cost

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Saswat has been job hunting and runs many lead pipelines (APIs, Grok to Notion, Claude to GitHub, Twitter agents). He wants a job portal that holds all of those jobs. It must be 100% free for job seekers. The operator pays running costs, so they must be minimal. Donations from applicants are acceptable.

## Decision

Job seekers never pay and never see ads or paywalls. Running cost must stay on free tiers. Donations are voluntary and handled by an external provider (for example GitHub Sponsors, Ko-fi or Open Collective), not by our database. Any change that can cause a bill needs an ADR and approval.

## Consequences

Constrains every tech choice to free tiers. Limits (requests, storage, compute hours) must be monitored. Revisit if traffic outgrows free tiers.
