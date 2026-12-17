-- 0002_functions.sql
-- Crowd confidence, report upsert and stale expiry. See docs/schema.md and ADR-0011.

-- Recount votes for one job and refresh counters, confidence and status.
-- Counters are derived from job_reports every time (not incremented), so they
-- cannot drift when a visitor changes their vote or rows are removed.
-- Only 'closed' and 'still_open' votes count. 'scam' and 'wrong_info' are
-- stored for moderators but never change status automatically.
-- Only active <-> likely_closed transitions happen here; expired and removed
-- are never touched by crowd votes.
create or replace function recompute_job_confidence(p_job_id uuid) returns void
language plpgsql as $$
declare
  v_closed int;
  v_open   int;
  v_net    int;
  v_conf   real;
begin
  select count(*) filter (where report_type = 'closed'),
         count(*) filter (where report_type = 'still_open')
    into v_closed, v_open
    from job_reports
   where job_id = p_job_id;

  v_net  := v_closed - v_open;
  v_conf := greatest(0, least(1,
              1 - 0.25 * greatest(v_net, 0) + 0.15 * greatest(-v_net, 0)))::real;

  update jobs
     set reports_closed = v_closed,
         reports_open   = v_open,
         confidence     = v_conf,
         status = case
                    when status in ('active','likely_closed') then
                      case when v_closed >= 3 and v_closed >= 2 * v_open
                           then 'likely_closed' else 'active' end
                    else status
                  end
   where id = p_job_id;
end;
$$;

-- Trigger wrapper: any change to job_reports refreshes the affected job(s).
create or replace function job_reports_after_change() returns trigger
language plpgsql as $$
begin
  if tg_op in ('INSERT','UPDATE') then
    perform recompute_job_confidence(new.job_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.job_id is distinct from new.job_id) then
    perform recompute_job_confidence(old.job_id);
  end if;
  return null;
end;
$$;

create trigger job_reports_recompute
  after insert or update or delete on job_reports
  for each row execute function job_reports_after_change();

-- Record a visitor's vote. One vote per visitor per job, latest wins.
-- The trigger above keeps counters, confidence and status correct.
create or replace function apply_job_report(p_job_id uuid, p_visitor_hash text, p_report_type text)
returns table (reports_closed int, reports_open int, confidence real, status text)
language plpgsql as $$
begin
  insert into job_reports (job_id, visitor_hash, report_type)
  values (p_job_id, p_visitor_hash, p_report_type)
  on conflict on constraint job_reports_one_vote_per_visitor
  do update set report_type = excluded.report_type, created_at = now();

  return query
    select j.reports_closed, j.reports_open, j.confidence, j.status
      from jobs j where j.id = p_job_id;
end;
$$;

-- Maintenance cron: mark live jobs not seen for p_days as expired. Never deletes.
-- Returns the number of jobs expired.
create or replace function expire_stale_jobs(p_days int default 21) returns int
language plpgsql as $$
declare
  v_count int;
begin
  if p_days is null or p_days < 1 then
    raise exception 'p_days must be >= 1, got %', p_days;
  end if;

  update jobs
     set status = 'expired'
   where status in ('active','likely_closed')
     and last_seen_at < now() - make_interval(days => p_days);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
