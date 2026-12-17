# ADR-0023: One Vercel project with web and api services

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo
- Builds on: ADR-0021

## Context

ADR-0021 chose Vercel for the frontend. We want one domain and one project for the site and the API, so the browser calls the API on the same origin and agents have a single public ingest URL.

## Decision

Use Vercel Services in a root `vercel.json`:

- `web` (Astro, `apps/web`) serves `/(.*)`.
- `api` (Hono, `apps/api`, entry `src/vercel.ts`) serves `/api/(.*)`. Vercel passes the original path, so the API is mounted under `/api` on Vercel and stays at `/v1/...` on Workers. The Vercel entry fills `c.env` from `process.env`.
- `web` declares a binding to `api` (`API_URL`) for server-side calls once the site renders on the server (ADR-0018). Bindings do not resolve at build time, so static builds keep using mock data.
- `packages/mcp` is not a service. It is a stdio MCP server that agents run locally; it points at `https://getopenhire.org/api`.
- The Cloudflare Worker entry is kept as the fallback host.

## Consequences

- Public API base becomes `https://getopenhire.org/api`. CORS is mostly unnecessary for the site; `SITE_ORIGIN` still matters for other origins.
- Rate limiting stays per instance (ADR-0016) and is weaker on Vercel's many instances; revisit if abuse appears.
- Vercel Services is in beta and the Hobby plan has usage limits and a non-commercial clause (ADR-0021). Re-check before launch.
- Install runs `npm ci` from the repo root for both services because they share workspace packages.
