-- 0001_init.sql
-- Core schema for Get Open Hire. Postgres 15+. Never edit after applying; add a new migration.
-- Requires Postgres 15+ (UNIQUE NULLS NOT DISTINCT). All constraints are named so errors and later ALTERs are readable.

create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

-- Who is allowed to push jobs. One row per agent or pipeline.
create table sources (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,               -- e.g. 'grok-x-leads', 'github-leads-sync'
  type          text not null,
  api_key_hash  text not null unique,               -- sha256 of the key, never the key
  scopes        text[] not null default '{write}',
  rate_limit_per_min int not null default 120,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  constraint sources_type_check check (type in ('api','scraper','agent','sync','manual')),
  constraint sources_api_key_hash_format check (api_key_hash ~ '^[0-9a-f]{64}$'),
  constraint sources_rate_limit_positive check (rate_limit_per_min > 0)
);

create table companies (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  website     text,
  logo_url    text,
  created_at  timestamptz not null default now(),
  constraint companies_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

create table jobs (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,             -- stable, human readable, used in URLs
  dedupe_hash      text not null unique,             -- sha256 hex, see docs/schema.md
  title            text not null,
  company_id       uuid references companies(id),
  company_name     text not null,
  company_slug     text not null,
  description      text,                             -- plain text or sanitised HTML
  location_text    text,
  country_code     char(2),                          -- ISO 3166-1 alpha-2, upper case
  city             text,
  remote_type      text not null default 'unknown',
  employment_type  text,
  seniority        text,
  skills           text[] not null default '{}',
  salary_min       numeric,
  salary_max       numeric,
  salary_currency  char(3),
  salary_period    text,
  apply_url        text not null,
  posted_at        timestamptz,
  valid_through    timestamptz,                      -- for JobPosting structured data
  status           text not null default 'active',
  reports_closed   int not null default 0,
  reports_open     int not null default 0,
  confidence       real not null default 1.0,        -- 0..1, lowered by crowd reports
  first_seen_at    timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  raw              jsonb not null default '{}'::jsonb,
  search           tsvector generated always as (
                     setweight(to_tsvector('english', coalesce(title,'')), 'A') ||
                     setweight(to_tsvector('english', coalesce(company_name,'')), 'B') ||
                     setweight(to_tsvector('english', coalesce(location_text,'')), 'C') ||
                     setweight(to_tsvector('english', coalesce(description,'')), 'D')
                   ) stored,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint jobs_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint jobs_dedupe_hash_format check (dedupe_hash ~ '^[0-9a-f]{64}$'),
  constraint jobs_remote_type_check check (remote_type in ('onsite','hybrid','remote','unknown')),
  constraint jobs_employment_type_check check (employment_type in ('full_time','part_time','contract','internship','freelance','temporary','other')),
  constraint jobs_seniority_check check (seniority in ('intern','entry','mid','senior','lead','executive','unknown')),
  constraint jobs_salary_period_check check (salary_period in ('hour','day','month','year')),
  constraint jobs_status_check check (status in ('active','likely_closed','expired','removed')),
  constraint jobs_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  constraint jobs_salary_currency_format check (salary_currency ~ '^[A-Z]{3}$'),
  constraint jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max),
  constraint jobs_salary_non_negative check (coalesce(salary_min, 0) >= 0 and coalesce(salary_max, 0) >= 0),
  constraint jobs_reports_non_negative check (reports_closed >= 0 and reports_open >= 0),
  constraint jobs_confidence_range check (confidence between 0 and 1)
);

-- Public listing: active/likely_closed jobs by recency. Partial so expired and
-- removed rows (which grow forever) do not bloat the hot index.
create index jobs_listing_idx on jobs (posted_at desc nulls last) where status in ('active','likely_closed');
-- Full-text search and typo-tolerant title search.
create index jobs_search_idx on jobs using gin (search);
create index jobs_title_trgm_idx on jobs using gin (title gin_trgm_ops);
-- Maintenance cron (expire_stale_jobs) only scans live rows.
create index jobs_last_seen_live_idx on jobs (last_seen_at) where status in ('active','likely_closed');
-- Country filter combined with recency; plain country_code alone is low selectivity.
create index jobs_country_posted_idx on jobs (country_code, posted_at desc nulls last) where status in ('active','likely_closed');
create index jobs_company_slug_idx on jobs (company_slug);
create index jobs_company_id_idx on jobs (company_id) where company_id is not null;  -- FK lookup
create index jobs_skills_idx on jobs using gin (skills);

-- Every time any source reports a job. This is the dedupe trail.
create table job_sightings (
  id          bigserial primary key,
  job_id      uuid not null references jobs(id) on delete cascade,
  source_id   uuid not null references sources(id),
  source_url  text,
  seen_at     timestamptz not null default now(),
  -- NULLS NOT DISTINCT (PG15+): a null source_url must not allow unlimited duplicate rows.
  constraint job_sightings_unique_per_source unique nulls not distinct (job_id, source_id, source_url)
);
create index job_sightings_job_idx on job_sightings (job_id, seen_at desc);
create index job_sightings_source_idx on job_sightings (source_id);  -- FK lookup

-- Crowd verification. No login. visitor_hash = sha256(ip + ua + daily salt).
create table job_reports (
  id            bigserial primary key,
  job_id        uuid not null references jobs(id) on delete cascade,
  visitor_hash  text not null,
  report_type   text not null,
  created_at    timestamptz not null default now(),
  constraint job_reports_type_check check (report_type in ('closed','still_open','scam','wrong_info')),
  constraint job_reports_visitor_hash_format check (visitor_hash ~ '^[0-9a-f]{64}$'),
  -- one vote per visitor per job, latest wins via upsert (see apply_job_report in 0002)
  constraint job_reports_one_vote_per_visitor unique (job_id, visitor_hash)
);

-- No-login application tracker. Username is not a secret (see ADR-0005).
create table tracker_users (
  id              uuid primary key default gen_random_uuid(),
  username        text not null unique,
  recovery_email_hash text,                          -- optional, hashed
  created_at      timestamptz not null default now(),
  last_active_at  timestamptz not null default now(),
  constraint tracker_users_username_format check (username ~ '^[a-z0-9][a-z0-9-]{2,31}$')
);

create table applications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references tracker_users(id) on delete cascade,
  job_id      uuid not null references jobs(id) on delete cascade,
  status      text not null default 'saved',
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint applications_status_check check (status in ('saved','applied','interview','offer','rejected','not_a_fit')),
  constraint applications_note_length check (note is null or length(note) <= 2000),
  constraint applications_one_per_user_job unique (user_id, job_id)
);
create index applications_user_idx on applications (user_id, status);
create index applications_job_idx on applications (job_id);  -- FK lookup

-- Optional donation tracking is intentionally NOT in the database. See ADR-0007.

create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end; $$ language plpgsql;

create trigger jobs_updated before update on jobs for each row execute function set_updated_at();
create trigger applications_updated before update on applications for each row execute function set_updated_at();
