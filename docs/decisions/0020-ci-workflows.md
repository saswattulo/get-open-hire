# ADR-0020: CI workflows on GitHub Actions

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context
The repo had only a branch and title check. We need typecheck, tests, database tests and web checks on every PR, free for a public repo (ADR-0001), safe for fork PRs, and runnable locally with one command each.

Facts found while setting this up:
- The root `package-lock.json` already contains every workspace, including `packages/mcp` and `apps/web`. `packages/mcp/package-lock.json` and `apps/web/package-lock.json` are not used by a root `npm ci`.
- `apps/web/scripts/check-layout.mjs` needs `playwright`, which is not a dependency anywhere.
- `npm audit --omit=dev --audit-level=high` currently exits non-zero on main: a critical advisory in `vite` and moderate ones in `astro`'s tree. These are build-time tools, not code shipped to users.

## Decision
- `ci.yml`: one `npm ci` at the root, then root `typecheck`, `test` and `build:web`. Root npm scripts `ci`, `ci:db`, `ci:web` run the same commands locally.
- `db.yml`: Postgres 16 service container, runs `scripts/ci-db.sh` (migrations in order, seed twice with row counts compared, then `db/tests/run.sh`). Only on `db/**` changes, plus manual dispatch.
- `web-checks.yml`: `scripts/ci-web-checks.sh` builds, runs `astro preview`, installs Chromium and runs the JSON-LD and layout checks. Playwright is installed with `--no-save` at a pinned version instead of becoming a dependency, to avoid lockfile churn while other workstreams edit `package.json`. Revisit if the checks grow.
- `security.yml`: `actions/dependency-review-action` blocks a PR only for new high or critical runtime-scope vulnerabilities. A separate `npm audit --omit=dev --audit-level=high` job runs weekly and on PRs with `continue-on-error`, so it reports in the job summary but never blocks.
- Security: only `pull_request` triggers (never `pull_request_target`), `permissions: contents: read`, no secrets used, `persist-credentials: false`, no PR text in shell. Actions are pinned to major versions; Dependabot (weekly, npm and github-actions) keeps them current.
- Path-filtered workflows (`db.yml`, `web-checks.yml`) must not be made required status checks, because they do not run on every PR.

## Consequences
- The audit job is informational until the vite/astro advisories have an upstream fix; then drop `continue-on-error`.
- Dependabot branches are named `dependabot/...` and fail the branch-name check in `pr-conventions.yml`; that check needs an exemption (follow-up).
- The stale per-package lockfiles in `packages/mcp` and `apps/web` could be deleted in a separate cleanup.
