# Ingest API contract

Base: `https://api.getopenhire.org` (Cloudflare Worker). Version prefix `/v1`.

## Auth

`Authorization: Bearer <api_key>`

- Keys are generated once, shown once, stored as SHA-256 in `sources.api_key_hash`.
- Format: `goh_live_<32 random url-safe chars>`.
- Scope `write` allows ingest. Scope `read` is for read-heavy agents. Keys cannot delete anything.
- Per-source rate limit from `sources.rate_limit_per_min`. Exceeding returns 429.
- Revoke: set `sources.active = false`.

## POST /v1/jobs

Single job or a batch (max 100 per request).

```json
{
  "jobs": [
    {
      "title": "AI Engineer",
      "company_name": "Acme AI",
      "description": "Plain text or sanitised HTML",
      "location_text": "Bengaluru, India",
      "country_code": "IN",
      "city": "Bengaluru",
      "remote_type": "hybrid",
      "employment_type": "full_time",
      "seniority": "mid",
      "skills": ["python", "llm", "rag"],
      "salary_min": 2500000,
      "salary_max": 4000000,
      "salary_currency": "INR",
      "salary_period": "year",
      "apply_url": "https://acme.ai/careers/ai-engineer",
      "posted_at": "2026-12-10T00:00:00Z",
      "valid_through": "2027-01-10T00:00:00Z",
      "source_url": "https://x.com/acme/status/123",
      "raw": { "anything": "the source gave us" }
    }
  ]
}
```

Required: `title`, `company_name`, `apply_url`. Everything else optional.

### Response 200

```json
{
  "results": [
    { "index": 0, "status": "created", "job_id": "...", "slug": "ai-engineer-acme-ai-bengaluru-8f3a" },
    { "index": 1, "status": "duplicate", "job_id": "...", "slug": "..." },
    { "index": 2, "status": "rejected", "errors": [{ "field": "apply_url", "message": "must be https url" }] }
  ]
}
```

`duplicate` means it matched an existing job; a sighting was recorded. Partial success is normal. Never fail the whole batch for one bad row.

## POST /v1/jobs/check

Body `{ "jobs": [{ "title", "company_name", "city?" }] }`. Returns which would be duplicates without writing. Used by MCP `check_duplicate`.

## POST /v1/jobs/{id}/expire

Scope `write`. Marks the job `expired`. Records the source as the reason.

## Errors

| Code | Meaning |
| --- | --- |
| 400 | Invalid JSON or schema |
| 401 | Missing or bad key |
| 403 | Key lacks scope or source inactive |
| 413 | Batch too large |
| 429 | Rate limited, see `Retry-After` |

## Validation and normalisation rules

- `apply_url` must be http(s). Strip tracking params (`utm_*`, `ref`, `fbclid`). Canonicalise host.
- Strip HTML to a safe allowlist (`p, ul, ol, li, strong, em, br, a`). No scripts, no inline styles.
- Trim and cap: title 200, company 120, description 20000 chars.
- `raw` capped at 50 KB.
- Reject apply URLs on a blocklist (known scam and shortener domains).

## Public read and report endpoints (frontend)

- `GET /v1/search?q=&location=&remote=&type=&page=`
- `GET /v1/jobs/{slug}`
- `POST /v1/jobs/{id}/report` body `{ "type": "closed" | "still_open" | "scam" | "wrong_info" }`
- `GET /v1/tracker/{username}` and `PUT /v1/tracker/{username}/applications/{job_id}`
- `POST /v1/tracker` creates a user with a generated username (optionally a chosen one).

Public endpoints are rate limited per hashed visitor and cached at the edge where safe.
