# Decision log

Newest last. Every decision has an ADR in `docs/decisions/`. Status: Accepted, Superseded, Proposed.

| ADR | Date | Decision | Status |
| --- | --- | --- | --- |
| [0001](decisions/0001-product-scope-and-cost.md) | 2026-12-17 | Free forever, near-zero cost, donations optional | Accepted |
| [0002](decisions/0002-tech-stack.md) | 2026-12-17 | Cloudflare Pages + Workers, Postgres free tier, GitHub Actions cron | Accepted |
| [0003](decisions/0003-single-ingest-door-and-dedupe.md) | 2026-12-17 | One ingest API is the only writer; dedupe by hash; sightings table | Accepted |
| [0004](decisions/0004-crowd-verified-status.md) | 2026-12-17 | Crowd closed/still-open reports, no login, no auto-delete | Accepted |
| [0005](decisions/0005-no-login-tracker-username.md) | 2026-12-17 | Random editable username instead of recovery code; optional email | Accepted |
| [0006](decisions/0006-api-key-auth-and-mcp.md) | 2026-12-17 | Per-source hashed API keys, write scope, MCP wraps the API | Accepted |
| [0007](decisions/0007-naming-domain-license-donations.md) | 2026-12-17 | Name Get Open Hire, getopenhire.org, MIT, donations outside DB | Accepted |
| [0008](decisions/0008-seo-geo-aeo-and-responsive.md) | 2026-12-17 | Frontend must be responsive, SEO, GEO and AEO friendly | Accepted |
| [0009](decisions/0009-authorship-and-agent-rules.md) | 2026-12-17 | Commits on behalf of Saswat Tulo, no AI attribution; mandatory decision logging | Accepted |
| [0010](decisions/0010-git-naming-conventions.md) | 2026-12-17 | Branch, commit and PR naming: type/scope-description, CI enforced | Accepted |
| [0011](decisions/0011-postgres-js-driver-for-worker.md) | 2026-12-17 | postgres.js behind a Queryable interface for the Worker; Neon/Supabase stays open | Accepted |
| [0012](decisions/0012-in-isolate-rate-limiting.md) | 2026-12-17 | Best-effort per-isolate rate limiting for ingest, no paid primitives | Accepted |

To add one, use `.claude/skills/log-decision/SKILL.md`.
