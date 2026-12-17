# ADR-0009: Authorship, agent rules and decision logging

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Many agents will work on this repo in parallel and over time. Saswat wants everything documented so future agents do not break things, and wants all commits and comments to be on his behalf.

## Decision

Git identity is Saswat Tulo (saswattulo@gmail.com). No Co-Authored-By trailers and no AI attribution in commits, PRs, issues or code comments. Every non-trivial decision gets an ADR plus a line in docs/DECISIONS.md. Agent rules live in AGENTS.md, with CLAUDE.md pointing to it. Reusable repo skills live in .claude/skills/.

## Consequences

Anyone reviewing history sees a single maintainer identity. Documentation must be kept current in the same PR as the change.
