# Get Open Hire

A free, open-source job portal. No ads, no paywall, no login. Jobs are pushed in by agents and pipelines through one ingest API, deduplicated, and shown on a fast, search-friendly site.

- Site: https://getopenhire.org (planned)
- License: MIT
- Maintainer: Saswat Tulo

## Principles

1. 100% free for job seekers, forever. Donations are optional.
2. Near-zero running cost (Cloudflare + a free Postgres tier).
3. One door in: every agent writes through the ingest API (or its MCP wrapper).
4. Crowd-verified freshness: visitors can report a job as closed or still open.
5. No-login tracking: a random, editable username keeps a visitor's application tracker across devices.
6. Discoverable by search engines and AI answer engines (SEO, GEO, AEO).

## Repo map

| Path | What it is |
| --- | --- |
| `AGENTS.md` / `CLAUDE.md` | Rules every coding agent must follow. Read first. |
| `docs/architecture.md` | System design and data flow |
| `docs/schema.md` | Database schema explained |
| `db/migrations/` | SQL migrations (source of truth for schema) |
| `docs/api-ingest.md` | Ingest API contract |
| `docs/mcp.md` | MCP server tools |
| `docs/seo-geo-aeo.md` | Search and AI-discovery requirements for the frontend |
| `docs/workstreams.md` | How parallel agents split the work |
| `docs/git-conventions.md` | Branch, commit and PR naming rules |
| `docs/DECISIONS.md` | Decision log index |
| `docs/decisions/` | One ADR per decision |
| `.claude/skills/` | Reusable agent skills for this repo |

## Status

Phase 0: planning and docs. See `docs/workstreams.md` for what is next.
