# Public read, report and tracker API

Base on Vercel: `https://getopenhire.org/api`, routes `/api/v1/...` (Workers: `/v1/...`, ADR-0023). No API key. Used by the frontend; see ADR-0019 for the design. Types for every response are exported from `@getopenhire/shared` (`SearchResponse`, `JobDetail`, `ReportResult`, `TrackerView`).

## Conventions

- Errors: `{ "error": { "code", "message" } }`. Validation errors add `errors: [{ "field", "message" }]`. `429` adds `retry_after_seconds` and a `Retry-After` header.
- **Caching.** `GET /v1/search` and `GET /v1/jobs/{slug}` answer `Cache-Control: public, s-maxage=300` when 200. Everything else, and every error, answers `no-store`.
- **CORS.** `Access-Control-Allow-Origin` is set for the origins in `SITE_ORIGIN` (comma separated, default `https://getopenhire.org` and `https://www.getopenhire.org`). Methods GET, POST, PUT, DELETE, header `Content-Type`. Preflight is answered for every route below. Add `http://localhost:4321` locally.
- **Rate limits** per hashed visitor (`sha256(ip | user agent | daily salt)`), per minute: search and job detail 120, reports 20, tracker reads and writes 20, tracker creation 10. They are per Worker isolate, so approximate (ADR-0016). `503 unavailable` is returned when `VISITOR_HASH_SALT_SECRET` is not set.
- Request bodies are JSON, at most 16 KB.

## GET /v1/search

| Param | Meaning |
| --- | --- |
| `q` | Free text, max 200 chars. Matches title (weight highest), company, location and description; typos in the title are tolerated. |
| `location` | Case-insensitive substring of city or location text, or an exact 2-letter country code (`in`, `DE`). |
| `remote` | `remote`, `hybrid` or `onsite`. `true` means `remote`. |
| `type` | `full_time`, `part_time`, `contract`, `internship`, `freelance`, `temporary`, `other`. |
| `page` | 1 to 100, default 1. |
| `limit` | 1 to 50, default 20. |

Hides `expired` and `removed` jobs. `likely_closed` jobs are included but ranked lower (score x 0.4; without `q` they sort after the active ones). Without `q` the order is newest `posted_at` first.

```json
{
  "results": [{
    "id": "…", "slug": "python-developer-acme-ai-bengaluru-8f3a1c", "title": "Python Developer",
    "company_name": "Acme AI", "company_slug": "acme-ai", "location_text": "Bengaluru, India", "city": "Bengaluru",
    "country_code": "IN", "remote_type": "hybrid", "employment_type": "full_time", "seniority": null,
    "skills": ["python"], "salary_min": 100, "salary_max": 200, "salary_currency": "INR", "salary_period": "year",
    "posted_at": "2026-12-10T00:00:00.000Z", "status": "active", "confidence": 1,
    "snippet": "First 200 characters of the description, tags removed"
  }],
  "total": 42, "page": 1, "limit": 20, "total_pages": 3, "has_more": true,
  "facets": { "remote_type": { "remote": 10, "hybrid": 5 }, "employment_type": { "full_time": 30 } }
}
```

`facets` count the matches for `q` and `location` but ignore the `remote` and `type` filters, so a filter UI can show the alternatives.

## GET /v1/jobs/{slug}

The job summary fields above plus `description`, `apply_url`, `valid_through`, `first_seen_at`, `last_seen_at`, `reports_closed`, `reports_open` and `source_count` (distinct sources that reported it, from `job_sightings`). `status` is `active`, `likely_closed` or `expired`; expired jobs are still returned so old links and structured data keep working. `404` for unknown or `removed` jobs, `400` for a malformed slug. `raw` is never exposed.

## POST /v1/jobs/{id}/report

Body `{ "type": "closed" | "still_open" | "scam" | "wrong_info" }`. `id` is the job UUID (from search or detail).

Records the visitor's single vote for the job (a repeat replaces the earlier vote) through `apply_job_report`, and returns the new counters:

```json
{ "job_id": "…", "type": "closed", "reports_closed": 3, "reports_open": 0, "confidence": 0.25, "status": "likely_closed" }
```

Only `closed` and `still_open` change counters and status (docs/schema.md). `404` for unknown or removed jobs.

## Tracker

The username is the only credential (ADR-0005): anyone who knows it can read and edit that tracker. Do not store anything sensitive in notes.

### POST /v1/tracker

Body `{}` (or no body) generates a name like `quiet-otter-42`. Body `{ "username": "sam-1" }` chooses one: 3 to 32 chars of `a-z`, `0-9` and single hyphens, not starting or ending with a hyphen, lowercased for you, a few reserved words refused. Returns `201 { "username", "created_at" }`, `409 username_taken`, `400 invalid_username`, `503` if no free generated name was found after 8 tries.

### GET /v1/tracker/{username}

```json
{
  "user": { "username": "sam-1", "created_at": "…", "last_active_at": "…" },
  "applications": [{
    "job_id": "…", "status": "applied", "note": "sent cv", "created_at": "…", "updated_at": "…",
    "job": { "id": "…", "slug": "…", "title": "…", "company_name": "…", "company_slug": "…", "location_text": null,
             "city": null, "country_code": null, "remote_type": "remote", "employment_type": null,
             "posted_at": null, "status": "active", "apply_url": "https://…" }
  }],
  "counts": { "saved": 0, "applied": 1, "interview": 0, "offer": 0, "rejected": 0, "not_a_fit": 0, "total": 1 }
}
```

Newest update first, at most 1000 applications. Applications to `removed` jobs are hidden and not counted; expired jobs stay (check `job.status`). `404` for an unknown user.

### PUT /v1/tracker/{username}/applications/{job_id}

Body `{ "status": "saved" | "applied" | "interview" | "offer" | "rejected" | "not_a_fit", "note"?: string | null }`. Upsert. Omit `note` to keep the stored note; `null` or an empty string clears it; max 2000 chars. Returns the application (`job_id`, `status`, `note`, `created_at`, `updated_at`) with `201` when created and `200` when updated. `404 not_found` for an unknown user, `404 job_not_found` for an unknown or removed job.

### DELETE /v1/tracker/{username}/applications/{job_id}

`200 { "job_id", "deleted": true }`, or `404` when there is no such application.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `VISITOR_HASH_SALT_SECRET` | Worker secret (`wrangler secret put`) | Daily visitor hash. Required for the public endpoints. |
| `SITE_ORIGIN` | Worker var or `.dev.vars` | CORS allow list. Optional. |
