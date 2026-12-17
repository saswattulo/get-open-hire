-- 0001_init.sql
-- Core schema for Get Open Hire. Postgres 15+. Never edit after applying; add a new migration.

create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

-- Who is allowed to push jobs. One row per agent or pipeline.
create table sources (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,               -- e.g. 'grok-x-leads', 'github-leads-sync'
  type          text not null check (type in ('api','scraper','agent','sync','manual')),
  api_key_hash  text not null unique,               -- sha256 of the key, never the key
  scopes        text[] not null default '{write}',
  rate_limit_per_min int not null default 120,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

create table companies (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  website     text,
  logo_url    text,
  created_at  timestamptz not null default now()
);

create table jobs (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,             -- stable, human readable, used in URLs
  dedupe_hash      text not null unique,
  title            text not null,
  company_id       uuid references companies(id),
  company_name     text not null,
  company_slug     text not null,
  description      text,                             -- plain text or sanitised HTML
  location_text    text,
  country_code     char(2),
  city             text,
  remote_type      text not null default 'unknown' check (remote_type in ('onsite','hybrid','remote','unknown')),
  employment_type  text check (employment_type in ('full_time','part_time','contract','internship','freelance','temporary','other')),
  seniority        text check (seniority in ('intern','entry','mid','senior','lead','executive','unknown')),
  skills           text[] not null default '{}',
  salary_min       numeric,
  salary_max       numeric,
  salary_currency  char(3),
  salary_period    text check (salary_period in ('hour','day','month','year')),
  apply_url        text not null,
  posted_at        timestamptz,
  valid_through    timestamptz,                      -- for JobPosting structured data
  status           text not null default 'active' check (status in ('active','likely_closed','expired','removed')),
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
  updated_at       timestamptz not null default now()
);

create index jobs_search_idx on jobs using gin (search);
create index jobs_title_trgm_idx on jobs using gin (title gin_trgm_ops);
create index jobs_status_posted_idx on jobs (status, posted_at desc);
create index jobs_last_seen_idx on jobs (last_seen_at);
create index jobs_country_idx on jobs (country_code);
create index jobs_company_slug_idx on jobs (company_slug);
create index jobs_skills_idx on jobs using gin (skills);

-- Every time any source reports a job. This is the dedupe trail.
create table job_sightings (
  id          bigserial primary key,
  job_id      uuid not null references jobs(id) on delete cascade,
  source_id   uuid not null references sources(id),
  source_url  text,
  seen_at     timestamptz not null default now(),
  unique (job_id, source_id, source_url)
);
create index job_sightings_job_idx on job_sightings (job_id);

-- Crowd verification. No login. visitor_hash = sha256(ip + ua + daily salt).
create table job_reports (
  id            bigserial primary key,
  job_id        uuid not null references jobs(id) on delete cascade,
  visitor_hash  text not null,
  report_type   text not null check (report_type in ('closed','still_open','scam','wrong_info')),
  created_at    timestamptz not null default now(),
  unique (job_id, visitor_hash)                      -- one vote per visitor per job, latest wins via upsert
);

-- No-login application tracker. Username is not a secret (see ADR-0005).
create table tracker_users (
  id              uuid primary key default gen_random_uuid(),
  username        text not null unique check (username ~ '^[a-z0-9][a-z0-9-]{2,31}$'),
  recovery_email_hash text,                          -- optional, hashed
  created_at      timestamptz not null default now(),
  last_active_at  timestamptz not null default now()
);

create table applications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references tracker_users(id) on delete cascade,
  job_id      uuid not null references jobs(id) on delete cascade,
  status      text not null default 'saved' check (status in ('saved','applied','interview','offer','rejected','not_a_fit')),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, job_id)
);
create index applications_user_idx on applications (user_id, status);

-- Optional donation tracking is intentionally NOT in the database. See ADR-0007.

create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end; $$ language plpgsql;

create trigger jobs_updated before update on jobs for each row execute function set_updated_at();
create trigger applications_updated before update on applications for each row execute function set_updated_at();
