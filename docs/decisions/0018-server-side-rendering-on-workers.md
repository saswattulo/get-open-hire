# ADR-0018: Server-side rendering on Workers with edge caching

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo
- Supersedes: the static-only approach in ADR-0013

## Context

ADR-0013 chose static pre-rendering, so new jobs, expiries and crowd reports only appear after a rebuild. Jobs arrive many times a day from agents.

## Decision

Render the frontend on Cloudflare Workers (Astro with the Cloudflare adapter), fetching from the API and caching responses at the edge for about 5 minutes. Job pages stay full server-rendered HTML with JobPosting JSON-LD, so SEO, GEO and AEO requirements in docs/seo-geo-aeo.md are unchanged. Sitemaps are generated dynamically and cached.

## Consequences

Fresh jobs and statuses without rebuilds. Every uncached request uses Worker and database capacity, so caching headers and cache keys matter; watch the free-plan request limit. A scheduled static rebuild is the fallback if limits are reached.
