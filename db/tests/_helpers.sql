-- Shared test helpers. Included with \ir from each test file. Everything lives in pg_temp.

-- Fails unless running stmt raises an error whose constraint name (or message) contains expected.
create or replace function pg_temp.expect_error(stmt text, expected text) returns void
language plpgsql as $$
declare
  v_constraint text;
  v_msg text;
begin
  begin
    execute stmt;
  exception when others then
    get stacked diagnostics v_constraint = constraint_name, v_msg = message_text;
    if coalesce(v_constraint, '') = expected or position(expected in v_msg) > 0 then
      return;
    end if;
    raise exception 'expected error "%" but got "%" (constraint %) for: %', expected, v_msg, v_constraint, stmt;
  end;
  raise exception 'expected error "%" but statement succeeded: %', expected, stmt;
end;
$$;

create or replace function pg_temp.assert_eq(label text, actual anyelement, expected anyelement) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'ASSERT FAILED [%]: expected %, got %', label, expected, actual;
  end if;
end;
$$;

-- Minimal fixtures. Returns the new job id.
create or replace function pg_temp.make_job(p_slug text, p_last_seen interval default interval '0') returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  insert into jobs (slug, dedupe_hash, title, company_name, company_slug, apply_url, last_seen_at)
  values (p_slug, encode(digest(p_slug, 'sha256'), 'hex'), 'Test ' || p_slug, 'Testco', 'testco',
          'https://example.test/' || p_slug, now() - p_last_seen)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function pg_temp.vh(n int) returns text
language sql as $$ select encode(digest('visitor-' || n, 'sha256'), 'hex') $$;
