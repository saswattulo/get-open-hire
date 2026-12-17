-- expire_stale_jobs: expires only stale live jobs, never deletes, honours the days argument.
\set ON_ERROR_STOP on
begin;
\ir _helpers.sql

-- Isolate from any seed data that may be old (rolled back at the end).
update jobs set last_seen_at = now();

do $$
declare
  fresh uuid := pg_temp.make_job('exp-fresh', interval '1 day');
  edge_in uuid := pg_temp.make_job('exp-20d', interval '20 days');
  stale uuid := pg_temp.make_job('exp-22d', interval '22 days');
  stale_lc uuid := pg_temp.make_job('exp-lc', interval '40 days');
  stale_removed uuid := pg_temp.make_job('exp-removed', interval '40 days');
  already uuid := pg_temp.make_job('exp-already', interval '90 days');
  n int;
  total_before bigint;
begin
  update jobs set status = 'likely_closed' where id = stale_lc;
  update jobs set status = 'removed' where id = stale_removed;
  update jobs set status = 'expired' where id = already;
  select count(*) into total_before from jobs;

  n := expire_stale_jobs();   -- default 21 days
  perform pg_temp.assert_eq('default count', n, 2);
  perform pg_temp.assert_eq('fresh', (select status from jobs where id = fresh), 'active');
  perform pg_temp.assert_eq('20d stays', (select status from jobs where id = edge_in), 'active');
  perform pg_temp.assert_eq('22d expired', (select status from jobs where id = stale), 'expired');
  perform pg_temp.assert_eq('likely_closed expired', (select status from jobs where id = stale_lc), 'expired');
  perform pg_temp.assert_eq('removed untouched', (select status from jobs where id = stale_removed), 'removed');
  perform pg_temp.assert_eq('no deletes', (select count(*) from jobs), total_before);

  -- idempotent
  perform pg_temp.assert_eq('second run', expire_stale_jobs(), 0);

  -- custom window
  perform pg_temp.assert_eq('custom 10d', expire_stale_jobs(10), 1);
  perform pg_temp.assert_eq('20d now expired', (select status from jobs where id = edge_in), 'expired');
  perform pg_temp.assert_eq('fresh still active', (select status from jobs where id = fresh), 'active');

  -- bad argument
  perform pg_temp.expect_error('select expire_stale_jobs(0)', 'p_days must be >= 1');
  perform pg_temp.expect_error('select expire_stale_jobs(null)', 'p_days must be >= 1');
end $$;

rollback;
\echo 04_expire OK
