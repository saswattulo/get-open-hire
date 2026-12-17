# ADR-0022: No Dependabot version updates for now

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0020 added weekly Dependabot updates. In practice they opened many PRs, hit merge conflicts on the shared lockfile and decision log, failed the branch-name check, and included risky major bumps (vitest 2 to 5, TypeScript 7) that need manual care.

## Decision

Remove `.github/dependabot.yml` and close the open Dependabot PRs. Update dependencies by hand in deliberate, small PRs. Keep the dependency review job and the weekly `npm audit` job so known vulnerabilities are still reported. Revisit with a new ADR once the codebase is stable, preferably with grouped updates and a monthly schedule.

## Consequences

Less PR noise. Dependencies can drift and security fixes need a human to act on audit results.
