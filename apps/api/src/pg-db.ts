import postgres from 'postgres';
import type { PreparedJob } from '@getopenhire/shared';
import type { Db, DbHandle, ExpireResult, JobRef, SourceRow, UpsertResult } from './db.js';

/** Minimal driver-agnostic query surface. Params are primitives only (string, number, null). */
export interface Queryable {
  query(text: string, params: Array<string | number | null>): Promise<Record<string, unknown>[]>;
}

/** Postgres array literal, so we do not depend on driver array serialisation. */
export function pgArray(values: string[]): string {
  return `{${values.map((v) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`;
}

/**
 * One statement does the whole write, so it is atomic:
 * company upsert, job upsert on dedupe_hash, sighting insert.
 * On a hash match the job only gets last_seen_at bumped; if the apply URL
 * differs it is kept in raw.alt_apply_urls (docs/schema.md).
 */
export const UPSERT_JOB_SQL = `
with c as (
  insert into companies (slug, name) values ($1::text, $2::text)
  on conflict (slug) do update set slug = excluded.slug
  returning id
), j as (
  insert into jobs (
    slug, dedupe_hash, title, company_id, company_name, company_slug, description,
    location_text, country_code, city, remote_type, employment_type, seniority, skills,
    salary_min, salary_max, salary_currency, salary_period, apply_url, posted_at, valid_through, raw
  )
  select
    $3::text, $4::text, $5::text, c.id, $2::text, $1::text, $6::text,
    $7::text, $8::char(2), $9::text, $10::text, $11::text, $12::text, $13::text[],
    $14::numeric, $15::numeric, $16::char(3), $17::text, $18::text, $19::timestamptz, $20::timestamptz, $21::text::jsonb
  from c
  on conflict (dedupe_hash) do update set
    last_seen_at = now(),
    raw = case
      when jobs.apply_url <> excluded.apply_url then jsonb_set(
        jobs.raw, '{alt_apply_urls}',
        (select coalesce(jsonb_agg(distinct v), '[]'::jsonb)
           from jsonb_array_elements(coalesce(jobs.raw->'alt_apply_urls', '[]'::jsonb) || to_jsonb(excluded.apply_url)) as t(v)),
        true)
      else jobs.raw
    end
  returning id, slug, (xmax = 0) as inserted
), s as (
  insert into job_sightings (job_id, source_id, source_url)
  select j.id, $22::uuid, $23::text from j
  on conflict (job_id, source_id, source_url) do nothing
)
select id, slug, inserted from j`;

export class PgDb implements Db {
  constructor(private readonly q: Queryable) {}

  async findSourceByKeyHash(keyHash: string): Promise<SourceRow | null> {
    const rows = await this.q.query(
      `select id, name, scopes, rate_limit_per_min, active, last_used_at from sources where api_key_hash = $1::text`,
      [keyHash],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      name: String(r.name),
      scopes: Array.isArray(r.scopes) ? (r.scopes as string[]) : parsePgArray(String(r.scopes ?? '{}')),
      rate_limit_per_min: Number(r.rate_limit_per_min),
      active: Boolean(r.active),
      last_used_at: r.last_used_at ? new Date(r.last_used_at as string | Date).toISOString() : null,
    };
  }

  async touchSource(sourceId: string): Promise<void> {
    await this.q.query(`update sources set last_used_at = now() where id = $1::uuid`, [sourceId]);
  }

  async upsertJob(job: PreparedJob, sourceId: string): Promise<UpsertResult> {
    const rows = await this.q.query(UPSERT_JOB_SQL, [
      job.company_slug,
      job.company_name,
      job.slug,
      job.dedupe_hash,
      job.title,
      job.description ?? null,
      job.location_text ?? null,
      job.country_code ?? null,
      job.city ?? null,
      job.remote_type,
      job.employment_type ?? null,
      job.seniority ?? null,
      pgArray(job.skills),
      job.salary_min ?? null,
      job.salary_max ?? null,
      job.salary_currency ?? null,
      job.salary_period ?? null,
      job.apply_url,
      job.posted_at ?? null,
      job.valid_through ?? null,
      JSON.stringify(job.raw),
      sourceId,
      job.source_url ?? job.apply_url, // null source_url would defeat the unique sighting key
    ]);
    const r = rows[0];
    if (!r) throw new Error('upsert returned no row');
    return { status: r.inserted ? 'created' : 'duplicate', job_id: String(r.id), slug: String(r.slug) };
  }

  async findByHashes(hashes: string[]): Promise<Map<string, JobRef>> {
    const out = new Map<string, JobRef>();
    if (hashes.length === 0) return out;
    const rows = await this.q.query(
      `select id, slug, dedupe_hash from jobs where dedupe_hash = any($1::text[])`,
      [pgArray(hashes)],
    );
    for (const r of rows) out.set(String(r.dedupe_hash), { job_id: String(r.id), slug: String(r.slug) });
    return out;
  }

  async expireJob(jobId: string, source: { id: string; name: string }): Promise<ExpireResult> {
    const reason = JSON.stringify({ source_id: source.id, source_name: source.name, at: new Date().toISOString() });
    const updated = await this.q.query(
      `update jobs
          set status = 'expired', raw = jsonb_set(raw, '{expired_by}', $2::text::jsonb, true)
        where id = $1::uuid and status in ('active', 'likely_closed')
      returning id, slug`,
      [jobId, reason],
    );
    const u = updated[0];
    if (u) return { outcome: 'expired', job: { job_id: String(u.id), slug: String(u.slug) } };
    const existing = await this.q.query(`select id, slug, status from jobs where id = $1::uuid`, [jobId]);
    const e = existing[0];
    if (!e) return { outcome: 'not_found' };
    const job = { job_id: String(e.id), slug: String(e.slug) };
    return e.status === 'removed' ? { outcome: 'removed', job } : { outcome: 'already_expired', job };
  }
}

function parsePgArray(s: string): string[] {
  const inner = s.replace(/^\{|\}$/g, '');
  return inner ? inner.split(',').map((x) => x.replace(/^"|"$/g, '')) : [];
}

/** Real connection: postgres.js over Workers TCP sockets. One short-lived client per request. */
export function openPostgresJs(databaseUrl: string): DbHandle {
  const sql = postgres(databaseUrl, { max: 1, prepare: false, fetch_types: false, idle_timeout: 5, connect_timeout: 8 });
  const q: Queryable = {
    async query(text, params) {
      const rows = await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[]);
      return rows as unknown as Record<string, unknown>[];
    },
  };
  return { db: new PgDb(q), close: () => sql.end({ timeout: 1 }) };
}
