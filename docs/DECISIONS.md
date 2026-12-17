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
| [0011](decisions/0011-mcp-server-implementation.md) | 2026-12-17 | MCP server: official SDK over stdio, env-only config, auto-split batches, local types until shared lands | Accepted |
| [0012](decisions/0012-derived-vote-counters-and-expiry-function.md) | 2026-12-17 | Vote counters are derived from job_reports; SQL functions for reports and stale expiry | Accepted |
| [0013](decisions/0013-astro-static-frontend.md) | 2026-12-17 | Astro static pre-rendering for the frontend (rebuild strategy to be decided) | Superseded by 0018 |
| [0014](decisions/0014-postgres-js-driver-for-worker.md) | 2026-12-17 | postgres.js behind a Queryable interface in the Worker | Accepted |
| [0015](decisions/0015-allow-ai-crawlers.md) | 2026-12-17 | Allow AI crawlers in robots.txt | Accepted |
| [0016](decisions/0016-in-isolate-rate-limiting.md) | 2026-12-17 | Best-effort per-isolate rate limiting for ingest | Accepted |
| [0017](decisions/0017-neon-postgres.md) | 2026-12-17 | Neon free tier as the Postgres provider | Accepted |
| [0018](decisions/0018-server-side-rendering-on-workers.md) | 2026-12-17 | Server-side render on Workers with ~5 min edge cache; supersedes static-only (ADR-0013) | Accepted |
| [0019](decisions/0019-public-endpoints-visitor-hash-and-limits.md) | 2026-12-17 | Public endpoints: daily-salted visitor hash, per-visitor limits, edge cache headers, trigram typo search | Accepted |
| [0020](decisions/0020-ci-workflows.md) | 2026-12-17 | CI on GitHub Actions: root lockfile, DB service container, pinned Playwright, informational npm audit | Accepted |
| [0022](decisions/0022-no-dependabot.md) | 2026-12-17 | Remove Dependabot version updates for now; keep audit and dependency review | Accepted |
| [0023](decisions/0023-vercel-services-single-project.md) | 2026-12-17 | One Vercel project: web at /, api under /api, web-to-api binding; MCP stays a local stdio tool | Accepted |
| [0021](decisions/0021-vercel-for-initial-frontend-hosting.md) | 2026-12-17 | Deploy the frontend on Vercel first; API stays on Workers; Cloudflare Pages is the fallback | Accepted |

To add one, use `.claude/skills/log-decision/SKILL.md`.
