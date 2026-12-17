# ADR-0008: Frontend must be responsive, SEO, GEO and AEO friendly

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

Traffic will come from search engines, AI answer engines, and from phones, tablets and laptops. Saswat asked that the frontend run well on all devices and be strong for SEO, GEO and AEO.

## Decision

Mobile-first responsive design across phone, tablet and laptop, tested in CI. Server-rendered HTML, one URL per job, JobPosting JSON-LD, sitemaps, IndexNow, llms.txt, AI crawlers allowed, direct-answer content blocks, visible freshness and crowd status, privacy-friendly analytics. Full requirements are in docs/seo-geo-aeo.md and are merge-blocking for public pages.

## Consequences

More upfront frontend work. Programmatic pages must be genuinely useful and gated (noindex under 3 jobs) to avoid thin-content penalties.
