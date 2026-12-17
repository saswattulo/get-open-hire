# @getopenhire/mcp

MCP server for [Get Open Hire](../../README.md). Lets an agent push, check, search and expire jobs with one tool call. It is a thin wrapper over the Ingest API: it holds no database credentials and forwards your API key as a Bearer token. Auth and validation happen in the Worker.

Transport: stdio.

## Config

```json
{
  "mcpServers": {
    "openhire": {
      "command": "npx",
      "args": ["-y", "@getopenhire/mcp"],
      "env": {
        "OPENHIRE_API_URL": "https://getopenhire.org/api",
        "OPENHIRE_API_KEY": "goh_live_..."
      }
    }
  }
}
```

Both variables are required. The server exits with a clear message if either is missing.

## Tools

| Tool | Does |
| --- | --- |
| `push_jobs` | POST /v1/jobs. Per-row `created`, `duplicate` or `rejected`. Batches over 100 are split automatically. |
| `check_duplicate` | POST /v1/jobs/check. Writes nothing. Call it first for large batches. |
| `search_jobs` | GET /v1/search. `q`, `location?`, `remote?`, `limit?`. |
| `mark_job_expired` | POST /v1/jobs/{id}/expire. `job_id`, `reason?`. |

See [docs/mcp.md](../../docs/mcp.md) for behaviour details.

## Develop

```bash
cd packages/mcp
npm install
npm run typecheck
npm test
npm run build
OPENHIRE_API_URL=http://localhost:8787 OPENHIRE_API_KEY=goh_live_dev node dist/index.js
```
