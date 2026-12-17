# ADR-0021: Vercel for initial frontend hosting

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

ADR-0002 planned the frontend on Cloudflare Pages. Saswat wants to deploy on Vercel first. The Worker API (ADR-0014, ADR-0019) stays on Cloudflare Workers and is called over HTTPS from the site, so hosting the frontend elsewhere changes nothing for ingest.

## Decision

Host the frontend (apps/web) on Vercel, project root `apps/web`, installing from the monorepo root with `npm ci`. Config lives in `apps/web/vercel.json`. The first deploy is the static build with mock data. When the frontend moves to server-side rendering (ADR-0018) it will use Astro's Vercel adapter instead of the Cloudflare one, with the same short cache rule. Caching and SSR behaviour must be re-checked against Vercel limits.

## Consequences

- Vercel's free Hobby plan is for non-commercial use and has usage caps (bandwidth, function invocations and duration). A free, donation-supported project is likely fine but donations may be read as commercial; check the current terms before launch, and keep Cloudflare Pages as the fallback host.
- `SITE_ORIGIN` on the API must include the Vercel domain (preview and production) for CORS.
- Preview deployments get their own URLs; the canonical domain must be set so previews are not indexed (previews should send noindex).
