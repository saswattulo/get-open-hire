# Ingest sources

One row per agent or pipeline that pushes jobs. Add new ones using `.claude/skills/add-ingest-source/SKILL.md`.

| Source | Type | Schedule | Notes |
| --- | --- | --- | --- |
| Job APIs (multiple) | api | scheduled | Saswat's existing lead pipelines |
| Grok / x.com leads | agent | scheduled | Currently stored in Notion; sync job posts to ingest |
| Claude leads | agent | scheduled | Currently stored in GitHub; sync job posts to ingest |
| Twitter/X scraping agents | scraper | planned | Agentic, to be added |
