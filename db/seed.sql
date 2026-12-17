-- seed.sql: sample data for local development and tests. NOT for production.
-- Safe to re-run: every insert is idempotent. All keys and hashes are placeholders.

begin;

-- Sources. api_key_hash is sha256 of a throwaway string, never a real key.
insert into sources (name, type, api_key_hash, scopes, rate_limit_per_min) values
  ('seed-agent-alpha',  'agent', encode(digest('placeholder-key-alpha', 'sha256'), 'hex'), '{write}', 120),
  ('seed-github-sync',  'sync',  encode(digest('placeholder-key-github', 'sha256'), 'hex'), '{write}', 60)
on conflict (name) do nothing;

insert into companies (slug, name, website) values
  ('northwind-labs',  'Northwind Labs',  'https://northwind.example'),
  ('lumen-health',    'Lumen Health',    'https://lumen.example'),
  ('kestrel-systems', 'Kestrel Systems', 'https://kestrel.example'),
  ('paperplane',      'Paperplane',      'https://paperplane.example'),
  ('orbit-freight',   'Orbit Freight',   'https://orbit.example')
on conflict (slug) do nothing;

-- Jobs. dedupe_hash follows docs/schema.md: sha256(company|title|city or country or remote)
-- with company/title/place already normalised (lowercase, no punctuation, no legal suffix).
with j(slug, title, company_slug, company_name, description, location_text, country_code, city,
       remote_type, employment_type, seniority, skills, smin, smax, cur, per, apply_url, days_ago, norm_place) as (
  values
  ('machine-learning-engineer-northwind-labs-bengaluru', 'Machine Learning Engineer', 'northwind-labs', 'Northwind Labs',
   'Build and ship ranking models for our search product. PyTorch, feature stores and online evaluation.',
   'Bengaluru, India', 'IN', 'Bengaluru', 'hybrid', 'full_time', 'mid',
   '{python,pytorch,mlops}'::text[], 2500000, 4000000, 'INR', 'year', 'https://northwind.example/careers/ml-engineer', 2, 'bengaluru'),
  ('senior-backend-engineer-lumen-health-remote', 'Senior Backend Engineer', 'lumen-health', 'Lumen Health',
   'Own our FastAPI services and Postgres schemas. Healthcare data, strong testing culture.',
   'Remote (Europe)', null, null, 'remote', 'full_time', 'senior',
   '{python,fastapi,postgres}', 70000, 95000, 'EUR', 'year', 'https://lumen.example/jobs/senior-backend', 5, 'remote'),
  ('data-engineer-kestrel-systems-pune', 'Data Engineer', 'kestrel-systems', 'Kestrel Systems',
   'Design Spark and dbt pipelines on Snowflake for supply chain analytics.',
   'Pune, India', 'IN', 'Pune', 'onsite', 'full_time', 'mid',
   '{spark,dbt,snowflake,airflow}', 1800000, 3000000, 'INR', 'year', 'https://kestrel.example/careers/data-engineer', 9, 'pune'),
  ('frontend-engineer-paperplane-remote', 'Frontend Engineer', 'paperplane', 'Paperplane',
   'React and TypeScript on a small product team. Accessibility and performance matter.',
   'Remote (Worldwide)', null, null, 'remote', 'full_time', 'mid',
   '{typescript,react,css}', 60000, 90000, 'USD', 'year', 'https://paperplane.example/jobs/frontend', 3, 'remote'),
  ('ml-intern-northwind-labs-bengaluru', 'Machine Learning Intern', 'northwind-labs', 'Northwind Labs',
   'Six month internship on the ranking team. Mentorship included.',
   'Bengaluru, India', 'IN', 'Bengaluru', 'onsite', 'internship', 'intern',
   '{python,pytorch}', 40000, 60000, 'INR', 'month', 'https://northwind.example/careers/ml-intern', 12, 'bengaluru'),
  ('devops-engineer-orbit-freight-hyderabad', 'DevOps Engineer', 'orbit-freight', 'Orbit Freight',
   'Terraform, AWS and CI/CD for a logistics platform. On-call rotation.',
   'Hyderabad, India', 'IN', 'Hyderabad', 'hybrid', 'full_time', 'senior',
   '{aws,terraform,kubernetes}', 2800000, 4500000, 'INR', 'year', 'https://orbit.example/careers/devops', 30, 'hyderabad'),
  ('technical-writer-lumen-health-berlin', 'Technical Writer', 'lumen-health', 'Lumen Health',
   'Write API docs and clinician-facing guides. Contract, 6 months.',
   'Berlin, Germany', 'DE', 'Berlin', 'hybrid', 'contract', 'mid',
   '{writing,apis}', 400, 550, 'EUR', 'day', 'https://lumen.example/jobs/tech-writer', 7, 'berlin'),
  ('ai-engineer-kestrel-systems-remote', 'AI Engineer', 'kestrel-systems', 'Kestrel Systems',
   'Agentic workflows with LangGraph, RAG evaluation with RAGAS. Production focus.',
   'Remote (India)', 'IN', null, 'remote', 'full_time', 'mid',
   '{langgraph,rag,python}', 2200000, 3600000, 'INR', 'year', 'https://kestrel.example/careers/ai-engineer', 1, 'in'),
  ('product-designer-paperplane-london', 'Product Designer', 'paperplane', 'Paperplane',
   'Own onboarding and growth flows end to end. Figma, research, and prototyping.',
   'London, United Kingdom', 'GB', 'London', 'hybrid', 'full_time', 'senior',
   '{figma,research}', 65000, 85000, 'GBP', 'year', 'https://paperplane.example/jobs/product-designer', 15, 'london'),
  ('freelance-data-analyst-orbit-freight-remote', 'Freelance Data Analyst', 'orbit-freight', 'Orbit Freight',
   'Short engagement building shipment dashboards in SQL and a BI tool.',
   'Remote (APAC)', null, null, 'remote', 'freelance', 'mid',
   '{sql,dashboards}', 25, 40, 'USD', 'hour', 'https://orbit.example/jobs/freelance-analyst', 4, 'remote')
)
insert into jobs (slug, dedupe_hash, title, company_id, company_name, company_slug, description, location_text,
                  country_code, city, remote_type, employment_type, seniority, skills,
                  salary_min, salary_max, salary_currency, salary_period, apply_url,
                  posted_at, valid_through, first_seen_at, last_seen_at, raw)
select j.slug,
       encode(digest(lower(j.company_name) || '|' || lower(j.title) || '|' || j.norm_place, 'sha256'), 'hex'),
       j.title, c.id, j.company_name, j.company_slug, j.description, j.location_text,
       j.country_code, j.city, j.remote_type, j.employment_type, j.seniority, j.skills,
       j.smin, j.smax, j.cur, j.per, j.apply_url,
       now() - make_interval(days => j.days_ago),
       now() + interval '45 days',
       now() - make_interval(days => j.days_ago),
       now() - make_interval(days => j.days_ago),
       jsonb_build_object('seed', true)
  from j join companies c on c.slug = j.company_slug
on conflict (slug) do nothing;

-- Sightings: the first job was reported by both sources (dedupe trail), the rest by one.
insert into job_sightings (job_id, source_id, source_url, seen_at)
select jb.id, s.id, jb.apply_url, jb.first_seen_at
  from jobs jb
  join sources s on s.name = case when jb.slug like '%-remote' then 'seed-github-sync' else 'seed-agent-alpha' end
 where jb.raw ->> 'seed' = 'true'
on conflict on constraint job_sightings_unique_per_source do nothing;

insert into job_sightings (job_id, source_id, source_url, seen_at)
select jb.id, s.id, 'https://example.org/mirror/' || jb.slug, now() - interval '1 day'
  from jobs jb, sources s
 where jb.slug = 'machine-learning-engineer-northwind-labs-bengaluru' and s.name = 'seed-github-sync'
on conflict on constraint job_sightings_unique_per_source do nothing;

-- Tracker user and applications.
insert into tracker_users (username) values ('quiet-otter-42') on conflict (username) do nothing;

insert into applications (user_id, job_id, status, note)
select u.id, jb.id, a.status, a.note
  from tracker_users u,
       (values ('machine-learning-engineer-northwind-labs-bengaluru', 'applied',   'Applied via careers page'),
               ('ai-engineer-kestrel-systems-remote',                  'saved',     null),
               ('data-engineer-kestrel-systems-pune',                  'interview', 'Phone screen Monday'))
       as a(slug, status, note)
  join jobs jb on jb.slug = a.slug
 where u.username = 'quiet-otter-42'
on conflict on constraint applications_one_per_user_job do nothing;

-- Crowd reports go through apply_job_report so counters, confidence and status
-- are derived the same way as in production.
-- devops job: 3 closed votes -> likely_closed. frontend job: 1 closed, 1 still open.
select apply_job_report(j.id, encode(digest('seed-visitor-' || v.n, 'sha256'), 'hex'), v.rt)
  from jobs j,
       (values (1, 'closed'), (2, 'closed'), (3, 'closed')) as v(n, rt)
 where j.slug = 'devops-engineer-orbit-freight-hyderabad';

select apply_job_report(j.id, encode(digest('seed-visitor-' || v.n, 'sha256'), 'hex'), v.rt)
  from jobs j,
       (values (1, 'closed'), (4, 'still_open')) as v(n, rt)
 where j.slug = 'frontend-engineer-paperplane-remote';

select apply_job_report(j.id, encode(digest('seed-visitor-5', 'sha256'), 'hex'), 'wrong_info')
  from jobs j where j.slug = 'technical-writer-lumen-health-berlin';

commit;
