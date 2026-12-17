# ADR-0013: Astro static pre-rendering for the frontend

- Date: 2026-12-17
- Status: Superseded by ADR-0018 (rendering approach)
- Deciders: Saswat Tulo

## Context

The frontend must put job content in the first HTML response (ADR-0008), stay under 100 KB of JS on list and detail pages, deploy to Cloudflare Pages on the free tier (ADR-0002), and work on phone, tablet and laptop. Options considered: Next.js (heavier runtime, larger JS, Pages support needs an adapter), SvelteKit (good, but needs an adapter and hydrates by default), plain hand-written HTML (no routing or sitemap tooling), Astro.

## Decision

Use Astro with static output. Pages ship zero JS by default; we add small inline scripts only for the filter drawer, client-side filtering, report buttons and service worker registration. Data goes through a small `JobsClient` interface in `apps/web/src/lib/api`. Today it is backed by mock data. Later it points at `https://api.getopenhire.org` without changing pages. `@astrojs/sitemap` generates the sitemap. No UI framework dependency.

## Consequences

- Fast, cheap, SEO-friendly HTML on Cloudflare Pages with no server cost.
- Static output means new jobs need a rebuild (or a switch to the Cloudflare adapter with SSR) once the real API is wired. Revisit then with a new ADR.
- Filtering on the list page is progressive enhancement over the full list rendered in HTML. With real data it moves to `GET /v1/search`.
- Crowd reports are mocked in the browser until the report endpoint exists.
