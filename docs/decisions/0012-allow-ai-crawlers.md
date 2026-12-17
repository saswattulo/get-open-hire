# ADR-0012: Allow AI crawlers in robots.txt

- Date: 2026-12-17
- Status: Accepted
- Deciders: Saswat Tulo

## Context

docs/seo-geo-aeo.md asks us to be found and cited by AI systems (ChatGPT, Claude, Perplexity, Gemini, Copilot). Job metadata is public and the project is open source, so there is little to protect and a lot to gain from citations.

## Decision

`robots.txt` explicitly allows GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Google-Extended, Applebot-Extended and CCBot, alongside all other crawlers. We also publish `/llms.txt`, `/llms-full.txt` and a `.md` view per job.

## Consequences

Content may be used for AI training and answers. Apply URLs are public by design. If abuse or cost appears (Cloudflare free tier request limits), revisit with rate limiting or a new ADR.
