# ADR-0011: MCP server implementation choices

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0006 says an MCP server wraps the Ingest API and holds no database credentials, and `docs/mcp.md` says to start with stdio. The server needs concrete choices, and `packages/shared` does not exist yet.

## Decision

- Use the official `@modelcontextprotocol/sdk` (stdio transport) and `zod` for tool input schemas. Both are MIT licensed and free.
- Publish as `@getopenhire/mcp` with a `getopenhire-mcp` bin. Config comes only from `OPENHIRE_API_URL` and `OPENHIRE_API_KEY`.
- `push_jobs` accepts more than 100 jobs and splits them into requests of at most 100 (the API limit). A failed request marks only its own rows as `not sent`; other rows keep their real results, and the key is never echoed.
- `check_duplicate`, `search_jobs` and `mark_job_expired` return the API response as JSON text. `search_jobs` applies `limit` client side because the contract has no limit parameter.
- Job payload types are a local copy in `packages/mcp/src/types.ts`, pointing at `docs/api-ingest.md`. Switch to `@getopenhire/shared` once it lands.
- Streamable HTTP transport stays a later ADR, as `docs/mcp.md` says.

## Consequences

Local types can drift from the contract until the switch to `@getopenhire/shared`. Tool input validation in the MCP is light on purpose: the Worker stays the single source of validation, so the MCP only checks the three required fields and shapes. The `mark_job_expired` request body (`{ "reason": ... }`) and the `check` and `search` response shapes are not fully specified in `docs/api-ingest.md`; the server passes them through unchanged. The API workstream should confirm them.
