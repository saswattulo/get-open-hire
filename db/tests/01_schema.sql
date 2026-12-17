-- Schema constraints, dedupe trail and search.
\set ON_ERROR_STOP on
begin;
\ir _helpers.sql

do $$
declare
  v_job uuid := pg_temp.make_job('schema-basic');
  v_src uuid;
begin
  -- defaults
  perform pg_temp.assert_eq('default status', (select status from jobs where id = v_job), 'active');
  perform pg_temp.assert_eq('default confidence', (select confidence from jobs where id = v_job), 1.0::real);

  -- named constraints reject bad rows
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url) values ('Bad Slug', repeat('a',64), 't','c','c','u')$s$, 'jobs_slug_format');
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url) values ('ok-slug', 'short', 't','c','c','u')$s$, 'jobs_dedupe_hash_format');
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url, status) values ('s2', repeat('b',64), 't','c','c','u','bogus')$s$, 'jobs_status_check');
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url, salary_min, salary_max) values ('s3', repeat('c',64), 't','c','c','u', 10, 5)$s$, 'jobs_salary_range');
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url, country_code) values ('s4', repeat('d',64), 't','c','c','u','in')$s$, 'jobs_country_code_format');
  perform pg_temp.expect_error($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url, confidence) values ('s5', repeat('e',64), 't','c','c','u', 1.5)$s$, 'jobs_confidence_range');

  -- unique dedupe_hash and slug
  perform pg_temp.expect_error(format($s$insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url) values ('other', %L, 't','c','c','u')$s$, encode(digest('schema-basic','sha256'),'hex')), 'jobs_dedupe_hash_key');

  -- sources
  perform pg_temp.expect_error($s$insert into sources (name, type, api_key_hash) values ('x','api','nothex')$s$, 'sources_api_key_hash_format');
  perform pg_temp.expect_error($s$insert into sources (name, type, api_key_hash) values ('y','robot', repeat('a',64))$s$, 'sources_type_check');
  insert into sources (name, type, api_key_hash) values ('test-src', 'api', repeat('a',64)) returning id into v_src;

  -- sightings: duplicate (job, source, url) rejected, including NULL url
  insert into job_sightings (job_id, source_id, source_url) values (v_job, v_src, 'https://a.test/1');
  perform pg_temp.expect_error(format($s$insert into job_sightings (job_id, source_id, source_url) values (%L, %L, 'https://a.test/1')$s$, v_job, v_src), 'job_sightings_unique_per_source');
  insert into job_sightings (job_id, source_id, source_url) values (v_job, v_src, null);
  perform pg_temp.expect_error(format($s$insert into job_sightings (job_id, source_id, source_url) values (%L, %L, null)$s$, v_job, v_src), 'job_sightings_unique_per_source');

  -- reports: hash format, type, one vote per visitor
  perform pg_temp.expect_error(format($s$insert into job_reports (job_id, visitor_hash, report_type) values (%L, 'raw-ip', 'closed')$s$, v_job), 'job_reports_visitor_hash_format');
  perform pg_temp.expect_error(format($s$insert into job_reports (job_id, visitor_hash, report_type) values (%L, %L, 'spam')$s$, v_job, pg_temp.vh(1)), 'job_reports_type_check');

  -- tracker
  perform pg_temp.expect_error($s$insert into tracker_users (username) values ('Bad_Name')$s$, 'tracker_users_username_format');
  perform pg_temp.expect_error($s$insert into tracker_users (username) values ('ab')$s$, 'tracker_users_username_format');
  insert into tracker_users (username) values ('test-user-1');
  perform pg_temp.expect_error($s$insert into tracker_users (username) values ('test-user-1')$s$, 'tracker_users_username_key');
  insert into applications (user_id, job_id) select id, v_job from tracker_users where username = 'test-user-1';
  perform pg_temp.expect_error(format($s$insert into applications (user_id, job_id) select id, %L from tracker_users where username = 'test-user-1'$s$, v_job), 'applications_one_per_user_job');
end $$;

-- updated_at trigger overrides any value on update (now() is the transaction start)
do $$
declare v_job uuid := pg_temp.make_job('schema-updated'); v_after timestamptz;
begin
  update jobs set title = 'Changed', updated_at = now() - interval '1 day' where id = v_job;
  select updated_at into v_after from jobs where id = v_job;
  perform pg_temp.assert_eq('updated_at trigger', v_after, now());
end $$;

-- full-text and trigram search
do $$
declare v_job uuid;
begin
  insert into jobs (slug, dedupe_hash, title, company_name, company_slug, description, location_text, apply_url)
  values ('search-job', repeat('f',64), 'Machine Learning Engineer', 'Acme', 'acme',
          'Build recommendation systems with PyTorch', 'Bengaluru, India', 'https://x.test')
  returning id into v_job;
  perform pg_temp.assert_eq('fts title', (select count(*) from jobs where search @@ websearch_to_tsquery('english', 'machine learning') and id = v_job), 1::bigint);
  perform pg_temp.assert_eq('fts description (stemmed)', (select count(*) from jobs where search @@ websearch_to_tsquery('english', 'recommending') and id = v_job), 1::bigint);
  perform pg_temp.assert_eq('fts company', (select count(*) from jobs where search @@ websearch_to_tsquery('english', 'acme') and id = v_job), 1::bigint);
  perform pg_temp.assert_eq('fts location', (select count(*) from jobs where search @@ websearch_to_tsquery('english', 'bengaluru') and id = v_job), 1::bigint);
  perform pg_temp.assert_eq('trigram typo', (select count(*) from jobs where title % 'Machin Learnin Enginer' and id = v_job), 1::bigint);
  -- a title match (weight A) must outrank a description-only match (weight D)
  insert into jobs (slug, dedupe_hash, title, company_name, company_slug, description, apply_url)
  values ('rank-desc', repeat('9',64), 'Office Manager', 'Acme', 'acme', 'Works with kubernetes sometimes', 'https://x.test'),
         ('rank-title', repeat('8',64), 'Kubernetes Engineer', 'Acme', 'acme', 'Platform work', 'https://x.test');
  perform pg_temp.assert_eq('weight A beats D',
    (select slug from jobs where search @@ plainto_tsquery('english','kubernetes')
      order by ts_rank(search, plainto_tsquery('english','kubernetes')) desc limit 1), 'rank-title');
end $$;

rollback;
\echo 01_schema OK
