# MCP server

Purpose: let any agent (Claude, Grok-driven scripts, custom agents) push and query jobs with one tool call, without hand-writing HTTP.

The MCP server is a thin wrapper over the Ingest API. It holds no database credentials. It forwards the agent's API key (from env `OPENHIRE_API_KEY`) to the Worker. Auth and validation live in the Worker only.

## Tools

| Tool | Args | Does |
| --- | --- | --- |
| `push_jobs` | `jobs[]` (see `api-ingest.md`) | POST /v1/jobs. Returns per-row created, duplicate or rejected. |
| `check_duplicate` | `jobs[]` with title, company, city | POST /v1/jobs/check. Cheap pre-flight. |
| `search_jobs` | `q, location?, remote?, limit?` | GET /v1/search. Lets agents avoid re-pushing known jobs. |
| `mark_job_expired` | `job_id, reason?` | POST /v1/jobs/{id}/expire. |

## Behaviour

- `push_jobs` splits batches over 100 into several requests (API max is 100). The reply starts with a one-line summary (`N created, N duplicate, N rejected, N not sent`), then a JSON list with one entry per job and its original index. Rejected rows carry field errors. If one request fails (for example 429), only its rows are marked `not sent`; the rest keep their results.
- Other tools return the API JSON as text. API failures become tool errors with a plain message (401 bad key, 403 scope, 413, 429 with `Retry-After`). The key is never included in output.
- `search_jobs` sends `q`, `location`, `remote`; `limit` is applied client side.
- `mark_job_expired` sends `{ "reason": ... }` when a reason is given. The body is not in `api-ingest.md` yet; confirm with the API workstream.
- Payload types live in `packages/mcp/src/types.ts` until `packages/shared` lands. See ADR-0011.

## Transport

Start with stdio (local agents) and add streamable HTTP later, hosted as a Worker. Log the choice as an ADR when decided.

## Config

```json
{
  "mcpServers": {
    "openhire": {
      "command": "npx",
      "args": ["-y", "@getopenhire/mcp"],
      "env": { "OPENHIRE_API_URL": "https://api.getopenhire.org", "OPENHIRE_API_KEY": "goh_live_..." }
    }
  }
}
```

## Rules for tool descriptions

Keep tool descriptions short and literal. Tell the agent to always call `check_duplicate` for large batches and never to invent fields it does not have.
