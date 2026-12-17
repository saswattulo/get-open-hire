# ADR-0010: Branch, commit and PR naming conventions

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Many agents will open branches and PRs in parallel. Saswat wants every branch, commit and PR to say clearly what it does, with no random names.

## Decision

Branches are `type/scope-short-description`. Commits and PR titles are `type(scope): imperative summary`. Scopes are a fixed list (db, api, mcp, web, shared, sync, seo, docs, ci, repo). A PR template is required and a GitHub Action checks the branch name and PR title. PRs are squash merged using the PR title. Full rules are in docs/git-conventions.md. This replaces the generic ws/<name> branch idea in the first workstream draft.

## Consequences

Readable history and easy review for humans and agents. Agents must pick a scope; new scopes need a docs change to git-conventions.md and the CI regex.
