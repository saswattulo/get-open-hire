# CI

All workflows live in `.github/workflows/`, use only the `pull_request` trigger (so fork PRs get no secrets), and run with read-only `contents` permission. Rationale: [ADR-0020](decisions/0020-ci-workflows.md).

| Workflow | Runs on | What it does | Run locally |
| --- | --- | --- | --- |
| `ci.yml` | every PR, push to `main` | `npm ci`, typecheck and test for `packages/shared`, `apps/api`, `packages/mcp`, then build `apps/web` | `npm ci && npm run ci` |
| `db.yml` | PRs and pushes touching `db/**`, manual | Postgres 16: apply migrations in order, seed twice (row counts must match), run `db/tests/run.sh` | `PG_URL=postgres://postgres:pg@localhost:5432/postgres npm run ci:db` |
| `web-checks.yml` | PRs and pushes touching `apps/web/**`, manual | build, `astro preview`, JSON-LD check, Playwright layout check on phone, tablet and laptop viewports; screenshots uploaded as an artifact | `npm ci && npm run ci:web` (add `PW_NO_DEPS=1` if you cannot sudo) |
| `security.yml` | every PR, push to `main`, weekly | dependency review (blocks new high/critical runtime vulnerabilities); `npm audit --omit=dev --audit-level=high` (informational, never blocks) | `npm audit --omit=dev --audit-level=high` |
| `pr-conventions.yml` | every PR | branch name and PR title format ([git conventions](git-conventions.md)) | n/a |

Dependabot opens weekly PRs for npm and GitHub Actions versions (`.github/dependabot.yml`).

## Notes

- One lockfile: the root `package-lock.json` covers every workspace, including `packages/mcp` and `apps/web`. CI runs `npm ci` once at the root.
- `ci:db` needs a Postgres 15+ server and a role that can create databases and extensions. It creates and drops `goh_seed_twice` and `goh_test`. See `db/README.md` for starting Postgres with Docker.
- `ci:web` installs Playwright 1.66.0 and Chromium without changing `package.json`.
- `db.yml` and `web-checks.yml` are path-filtered, so do not mark them as required checks in branch protection. Require `CI` and `PR conventions`.
- Writing a new workflow: pass PR titles, branch names and bodies through `env:`, never `${{ }}` inside `run:`; keep `permissions` minimal; do not use `pull_request_target`.

## Dependabot PRs

Dependabot branches are named `dependabot/...`. The `PR conventions` check skips the branch-name rule only when the PR author is `dependabot[bot]`; the title rule still applies (Dependabot is configured with `chore(repo)` style prefixes).

The `Dependency review` job needs the repository's dependency graph. If it fails with `Forbidden`, enable it in GitHub: Settings, Advanced Security (Code security), Dependency graph.
