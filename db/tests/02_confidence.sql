-- Crowd confidence and likely_closed rules (docs/schema.md, ADR-0004, ADR-0011).
\set ON_ERROR_STOP on
begin;
\ir _helpers.sql

create or replace function pg_temp.vote(p_job uuid, p_n int, p_type text) returns void
language sql as $$ select apply_job_report(p_job, pg_temp.vh(p_n), p_type) $$;

create or replace function pg_temp.state(p_job uuid) returns text
language sql as $$ select status || ' c=' || reports_closed || ' o=' || reports_open || ' conf=' || round(confidence::numeric, 2) from jobs where id = p_job $$;

do $$
declare j uuid;
begin
  -- no votes
  j := pg_temp.make_job('conf-none');
  perform recompute_job_confidence(j);
  perform pg_temp.assert_eq('no votes', pg_temp.state(j), 'active c=0 o=0 conf=1.00');

  -- 1 closed: net 1 -> 0.75, still active (needs 3)
  j := pg_temp.make_job('conf-one-closed');
  perform pg_temp.vote(j, 1, 'closed');
  perform pg_temp.assert_eq('1 closed', pg_temp.state(j), 'active c=1 o=0 conf=0.75');

  -- 2 closed: 0.50, still active
  perform pg_temp.vote(j, 2, 'closed');
  perform pg_temp.assert_eq('2 closed', pg_temp.state(j), 'active c=2 o=0 conf=0.50');

  -- 3 closed, 0 open: likely_closed, 0.25
  perform pg_temp.vote(j, 3, 'closed');
  perform pg_temp.assert_eq('3 closed', pg_temp.state(j), 'likely_closed c=3 o=0 conf=0.25');

  -- 4 closed: 0.00 (clamped at 0 at net 4), then 5 closed stays at 0
  perform pg_temp.vote(j, 4, 'closed');
  perform pg_temp.vote(j, 5, 'closed');
  perform pg_temp.assert_eq('5 closed clamps', pg_temp.state(j), 'likely_closed c=5 o=0 conf=0.00');

  -- still-open votes cancel: 5 closed, 3 open => closed < 2*open (5 < 6) -> back to active; net 2 -> 0.50
  perform pg_temp.vote(j, 6, 'still_open');
  perform pg_temp.vote(j, 7, 'still_open');
  perform pg_temp.vote(j, 8, 'still_open');
  perform pg_temp.assert_eq('recovers to active', pg_temp.state(j), 'active c=5 o=3 conf=0.50');

  -- exactly 2x boundary: 3 closed, 1 open => 3 >= 2 -> likely_closed; 4 closed 2 open => 4 >= 4 -> likely_closed
  j := pg_temp.make_job('conf-boundary');
  perform pg_temp.vote(j, 1, 'closed'); perform pg_temp.vote(j, 2, 'closed'); perform pg_temp.vote(j, 3, 'closed');
  perform pg_temp.vote(j, 4, 'still_open');
  perform pg_temp.assert_eq('3 vs 1', pg_temp.state(j), 'likely_closed c=3 o=1 conf=0.50');
  perform pg_temp.vote(j, 5, 'closed'); perform pg_temp.vote(j, 6, 'still_open');
  perform pg_temp.assert_eq('4 vs 2 boundary', pg_temp.state(j), 'likely_closed c=4 o=2 conf=0.50');
  perform pg_temp.vote(j, 7, 'still_open');
  perform pg_temp.assert_eq('4 vs 3', pg_temp.state(j), 'active c=4 o=3 conf=0.75');

  -- more open than closed raises confidence, clamped at 1
  j := pg_temp.make_job('conf-open-heavy');
  perform pg_temp.vote(j, 1, 'closed');
  perform pg_temp.vote(j, 2, 'still_open'); perform pg_temp.vote(j, 3, 'still_open');
  perform pg_temp.assert_eq('net -1 clamps to 1', pg_temp.state(j), 'active c=1 o=2 conf=1.00');

  -- confidence below 1 only moves up to 1: 1 closed 0 open then flip to open
  j := pg_temp.make_job('conf-flip');
  perform pg_temp.vote(j, 1, 'closed');
  perform pg_temp.vote(j, 1, 'still_open');
  perform pg_temp.assert_eq('flip', pg_temp.state(j), 'active c=0 o=1 conf=1.00');

  -- scam and wrong_info never move counters or status
  j := pg_temp.make_job('conf-scam');
  perform pg_temp.vote(j, 1, 'scam'); perform pg_temp.vote(j, 2, 'scam'); perform pg_temp.vote(j, 3, 'scam'); perform pg_temp.vote(j, 4, 'wrong_info');
  perform pg_temp.assert_eq('scam ignored', pg_temp.state(j), 'active c=0 o=0 conf=1.00');

  -- expired and removed are never changed by votes
  j := pg_temp.make_job('conf-expired');
  update jobs set status = 'expired' where id = j;
  perform pg_temp.vote(j, 1, 'closed'); perform pg_temp.vote(j, 2, 'closed'); perform pg_temp.vote(j, 3, 'closed');
  perform pg_temp.assert_eq('expired stays', pg_temp.state(j), 'expired c=3 o=0 conf=0.25');
  j := pg_temp.make_job('conf-removed');
  update jobs set status = 'removed' where id = j;
  perform pg_temp.vote(j, 1, 'still_open');
  perform pg_temp.assert_eq('removed stays', (select status from jobs where id = j), 'removed');

  -- recompute heals drifted counters
  j := pg_temp.make_job('conf-drift');
  perform pg_temp.vote(j, 1, 'closed');
  update jobs set reports_closed = 99, reports_open = 42, confidence = 0 where id = j;
  perform recompute_job_confidence(j);
  perform pg_temp.assert_eq('drift healed', pg_temp.state(j), 'active c=1 o=0 conf=0.75');
end $$;

rollback;
\echo 02_confidence OK
