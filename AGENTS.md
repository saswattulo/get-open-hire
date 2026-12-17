# AGENTS.md

Rules for any coding agent (Claude Code, Codex, Cursor, others) working on Get Open Hire. `CLAUDE.md` points here.

## Read before you touch anything

1. `docs/architecture.md`
2. `docs/DECISIONS.md` (do not contradict an accepted decision; supersede it with a new ADR instead)
3. The doc for your workstream in `docs/workstreams.md`

## Commit and authorship rules (important)

- All commits, PRs and comments are made on behalf of **Saswat Tulo**.
- Git identity: `user.name = Saswat Tulo`, `user.email = saswattulo@gmail.com`.
- Do NOT add `Co-Authored-By: Claude`, "Generated with Claude Code", or any AI attribution to commits, PR bodies, issues or code comments.
- Write commit messages and PR text in the first person plural or neutral voice, like a normal maintainer. Follow `docs/git-conventions.md` exactly:
  - Branch: `type/scope-short-description`, for example `feat/api-batch-ingest-endpoint`. Never `wip`, `test`, `patch-1` or auto-generated names.
  - Commit: `type(scope): imperative summary`, with a body that explains why.
  - PR title: same format as a commit. Fill in the PR template. One concern per PR.

## Decision logging (mandatory)

Every non-trivial decision gets an ADR in `docs/decisions/NNNN-title.md` and a line in `docs/DECISIONS.md`. Use the `log-decision` skill. Non-trivial means: a tech choice, schema change, API contract change, new dependency, cost-affecting choice, or reversing an earlier decision.

## Hard constraints

- Cost: stay inside free tiers. Any change that could create a bill needs an ADR and Saswat's approval.
- Only the ingest Worker writes job rows. Nothing else gets database write access for jobs.
- API keys and visitor codes are stored hashed. Never log raw keys, IPs or full user agents.
- Never auto-delete jobs. Expire or demote them.
- Schema changes only through new files in `db/migrations/`. Never edit an applied migration.
- Public pages must meet `docs/seo-geo-aeo.md`.
- No secrets in the repo. Use environment variables and `.env.example`.

## Style

- TypeScript for Workers, MCP server and frontend. SQL for migrations.
- Small PRs, one concern each. Add or update docs in the same PR.
- Tests for dedupe, auth and validation are required.

## Definition of done

Code, tests, docs updated, ADR logged if a decision was made, `docs/DECISIONS.md` updated.
