# Git conventions: branches, commits, PRs

Goal: anyone can tell what a branch, commit or PR does from its name alone. No random names like `wip`, `test2`, `fix-stuff`, `patch-1` or auto-generated agent names.

## Scopes

Use one of these in branch names, commit scopes and PR titles.

| Scope | Area |
| --- | --- |
| `db` | `db/`, schema, migrations |
| `api` | `apps/api` ingest, read, report, tracker endpoints |
| `mcp` | `packages/mcp` |
| `web` | `apps/web` frontend |
| `shared` | `packages/shared` schemas and helpers |
| `sync` | Notion, GitHub and scraper sync jobs |
| `seo` | SEO, GEO, AEO, sitemaps, structured data |
| `docs` | documentation and ADRs |
| `ci` | GitHub Actions and tooling |
| `repo` | repo-wide housekeeping |

## Types

`feat`, `fix`, `docs`, `refactor`, `test`, `perf`, `chore`, `ci`, `build`, `revert`.

## Branch names

```
<type>/<scope>-<short-kebab-description>
```

Examples:

- `feat/api-batch-ingest-endpoint`
- `feat/db-job-reports-table`
- `fix/web-mobile-filter-drawer-overflow`
- `docs/seo-add-llms-txt-requirements`
- `chore/ci-add-pr-title-check`

Rules: lowercase, hyphens only, 3 to 6 words after the scope, describes the change not the person or the tool. One concern per branch. Delete the branch after merge. Long-lived branches are not allowed; `main` is the only long-lived branch.

## Commit messages

```
<type>(<scope>): <imperative summary, max 72 chars, no period>

<body: why this change, what changed, anything surprising. Wrap at 80.>

Refs: ADR-0004, #12
```

Examples:

- `feat(api): add batch job ingest endpoint with per-row results`
- `fix(web): stop filter drawer overflowing on 360px screens`
- `docs(seo): document JobPosting structured data rules`
- `feat(db): add job_reports table with one vote per visitor`

Rules: one logical change per commit, imperative mood ("add", not "added"), the body explains why. Commits are made as Saswat Tulo with no AI attribution (ADR-0009).

## Pull requests

- Title uses the commit format: `feat(api): add batch job ingest endpoint`.
- Body follows `.github/pull_request_template.md`: what, why, how tested, docs updated, ADR link, screenshots for UI (phone and laptop).
- One concern per PR, small enough to review in one sitting.
- Squash merge, using the PR title as the squash commit title so `main` history reads cleanly.
- CI checks the branch name and PR title (`.github/workflows/pr-conventions.yml`).

## Issues and labels

Issue titles say what is wrong or wanted. Labels: one `type:` (`type:feat`, `type:bug`, `type:docs`), one `scope:` from the table above, and optionally `good-first-issue`.

## Tags and releases

Semantic versioning once there is something to release: `v0.1.0`. Release notes are generated from PR titles.
