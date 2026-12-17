-- Sanity checks on seed.sql. Run after seed.sql has been loaded.
\set ON_ERROR_STOP on
do $$
begin
  if (select count(*) from jobs where raw ->> 'seed' = 'true') <> 10 then raise exception 'expected 10 seed jobs'; end if;
  if (select count(*) from sources where name like 'seed-%') <> 2 then raise exception 'expected 2 seed sources'; end if;
  if (select count(*) from applications) < 3 then raise exception 'expected seed applications'; end if;
  if (select status from jobs where slug = 'devops-engineer-orbit-freight-hyderabad') <> 'likely_closed' then
    raise exception 'devops seed job should be likely_closed';
  end if;
  if (select status from jobs where slug = 'frontend-engineer-paperplane-remote') <> 'active' then
    raise exception 'frontend seed job should stay active';
  end if;
  if exists (select 1 from jobs where raw ->> 'seed' = 'true' and not exists (select 1 from job_sightings s where s.job_id = jobs.id)) then
    raise exception 'every seed job needs a sighting';
  end if;
end $$;
\echo 05_seed OK
