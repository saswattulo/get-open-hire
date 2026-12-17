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
