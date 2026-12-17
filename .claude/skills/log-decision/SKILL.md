---
name: log-decision
description: Record an architecture or product decision as an ADR and update the decision log. Use whenever you choose a technology, change the schema or an API contract, add a dependency, affect cost, or reverse an earlier decision.
---

# Log a decision

1. Find the next number: list `docs/decisions/` and take the highest `NNNN` plus one.
2. Create `docs/decisions/NNNN-short-title.md` with this template:

```
# ADR-NNNN: Title

- Date: YYYY-MM-DD
- Status: Proposed | Accepted | Superseded by ADR-XXXX
- Deciders: Saswat Tulo

## Context
What problem, what constraints, what options were considered.

## Decision
What we chose, in plain words.

## Consequences
Trade-offs, risks, follow-ups.
```

3. Add a row to the table in `docs/DECISIONS.md`.
4. If this replaces an older decision, set the old ADR's status to `Superseded by ADR-NNNN`. Never delete ADRs.
5. Mention the ADR number in the PR description.
6. Commit as Saswat Tulo. No AI attribution.
