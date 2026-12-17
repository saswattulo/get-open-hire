-- apply_job_report: one vote per visitor, latest wins, counters stay correct on delete.
\set ON_ERROR_STOP on
begin;
\ir _helpers.sql

do $$
declare j uuid := pg_temp.make_job('rep-job'); j2 uuid := pg_temp.make_job('rep-other'); r record;
begin
  perform apply_job_report(j, pg_temp.vh(1), 'closed');
  perform apply_job_report(j, pg_temp.vh(1), 'closed');     -- repeat vote: no double count
  perform pg_temp.assert_eq('repeat vote one row', (select count(*) from job_reports where job_id = j), 1::bigint);
  perform pg_temp.assert_eq('repeat vote counter', (select reports_closed from jobs where id = j), 1);

  -- latest wins
  select * into r from apply_job_report(j, pg_temp.vh(1), 'still_open');
  perform pg_temp.assert_eq('returned closed', r.reports_closed, 0);
  perform pg_temp.assert_eq('returned open', r.reports_open, 1);
  perform pg_temp.assert_eq('returned status', r.status, 'active');
  perform pg_temp.assert_eq('still one row', (select count(*) from job_reports where job_id = j), 1::bigint);

  -- same visitor, different job: independent
  perform apply_job_report(j2, pg_temp.vh(1), 'closed');
  perform pg_temp.assert_eq('other job counter', (select reports_closed from jobs where id = j2), 1);
  perform pg_temp.assert_eq('first job unchanged', (select reports_open from jobs where id = j), 1);

  -- invalid type rejected, nothing recorded
  perform pg_temp.expect_error(format($s$select apply_job_report(%L, %L, 'nonsense')$s$, j, pg_temp.vh(2)), 'job_reports_type_check');

  -- unknown job rejected by FK
  perform pg_temp.expect_error(format($s$select apply_job_report(%L, %L, 'closed')$s$, gen_random_uuid(), pg_temp.vh(2)), 'job_reports_job_id_fkey');

  -- direct delete of a report refreshes counters (trigger, not just the function)
  delete from job_reports where job_id = j2;
  perform pg_temp.assert_eq('delete refreshes', (select reports_closed from jobs where id = j2), 0);
  perform pg_temp.assert_eq('delete confidence', (select confidence from jobs where id = j2), 1.0::real);

  -- direct update of report_type refreshes counters
  insert into job_reports (job_id, visitor_hash, report_type) values (j2, pg_temp.vh(3), 'closed');
  perform pg_temp.assert_eq('direct insert counted', (select reports_closed from jobs where id = j2), 1);
  update job_reports set report_type = 'still_open' where job_id = j2 and visitor_hash = pg_temp.vh(3);
  perform pg_temp.assert_eq('direct update counted', (select reports_open from jobs where id = j2), 1);
end $$;

rollback;
\echo 03_reports OK
