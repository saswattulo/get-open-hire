# ADR-0006: API key authentication and MCP server

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Many agents write into the system. We need to know who sent what, revoke one without affecting others, and make it easy for any agent to push jobs.

## Decision

One API key per source in the form goh_live_<random>, stored only as a SHA-256 hash in sources.api_key_hash. Scopes: write (ingest) and read. Keys cannot delete. Per-source rate limits. An MCP server wraps the same API with tools push_jobs, check_duplicate, search_jobs and mark_job_expired. The MCP server holds no database credentials.

## Consequences

Key loss means revoke and reissue. Auth logic lives in one place (the Worker). MCP transport starts as stdio; hosted HTTP transport is a later ADR.
