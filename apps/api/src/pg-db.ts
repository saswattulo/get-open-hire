import postgres from 'postgres';
import { APPLICATION_STATUSES } from '@getopenhire/shared';
import type {
  ApplicationPut,
  ApplicationStatus,
  JobDetail,
  PreparedJob,
  ReportType,
  SearchHit,
  SearchQuery,
  TrackerApplication,
  TrackerView,
} from '@getopenhire/shared';
import type { Db, DbHandle, ExpireResult, JobRef, PutApplicationResult, ReportCounters, SearchRows, SourceRow, UpsertResult } from './db.js';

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


// --- public read, report and tracker SQL ------------------------------------

const LIVE = `j.status in ('active','likely_closed')`;

/** Columns of JobSummary. `skills` goes through to_jsonb so no driver array parsing is needed. */
const SUMMARY_COLS = `j.id, j.slug, j.title, j.company_name, j.company_slug, j.location_text, j.city, j.country_code,
  j.remote_type, j.employment_type, j.seniority, to_jsonb(j.skills) as skills, j.salary_min, j.salary_max,
  j.salary_currency, j.salary_period, j.posted_at, j.status, j.confidence`;

/** ts_rank_cd weights are {D, C, B, A}: title (A) counts most, company (B) next, description least. */
const RANK_WEIGHTS = `'{0.05, 0.2, 0.5, 1.0}'`;
const LIKELY_CLOSED_FACTOR = 0.4;

interface Where {
  sql: string;
  params: Array<string | number | null>;
  /** Placeholder of the free-text query, when there is one. */
  q: string | null;
}

/**
 * WHERE clause for search. Hides expired and removed jobs. Free text matches on the weighted
 * tsvector, or on trigram similarity of the title, which catches typos ("pyhton").
 * Facet counts are computed without the remote and type filters so the filter UI keeps
 * showing the alternatives (withFacetFilters = false).
 */
export function buildSearchWhere(p: SearchQuery, withFacetFilters: boolean): Where {
  const params: Array<string | number | null> = [];
  const add = (v: string | number | null) => `$${params.push(v)}`;
  const conds = [LIVE];
  let q: string | null = null;
  if (p.q) {
    q = add(p.q);
    conds.push(
      `(j.search @@ websearch_to_tsquery('english', ${q}::text) or ${q}::text % j.title or ${q}::text <% j.title)`,
    );
  }
  if (p.location) {
    const loc = add(p.location);
    // strpos instead of ILIKE so user input never needs LIKE-escaping.
    conds.push(
      `(strpos(lower(coalesce(j.location_text, '')), lower(${loc}::text)) > 0
        or strpos(lower(coalesce(j.city, '')), lower(${loc}::text)) > 0
        or j.country_code = upper(${loc}::text))`,
    );
  }
  if (withFacetFilters) {
    if (p.remote) conds.push(`j.remote_type = ${add(p.remote)}::text`);
    if (p.type) conds.push(`j.employment_type = ${add(p.type)}::text`);
  }
  return { sql: conds.join(' and '), params, q };
}

export function buildSearchPageSql(p: SearchQuery): { sql: string; params: Array<string | number | null> } {
  const w = buildSearchWhere(p, true);
  const params = [...w.params];
  const add = (v: number) => `$${params.push(v)}`;
  const demote = `(case when j.status = 'likely_closed' then ${LIKELY_CLOSED_FACTOR} else 1 end)`;
  const score = w.q
    ? `(ts_rank_cd(${RANK_WEIGHTS}::float4[], j.search, websearch_to_tsquery('english', ${w.q}::text), 32)
         + 0.4 * word_similarity(${w.q}::text, j.title)) * ${demote}`
    : '0';
  const order = (a: string) =>
    w.q
      ? `${a === 'j.' ? '' : a}score desc, ${a}posted_at desc nulls last, ${a}id`
      : `(${a}status = 'likely_closed'), ${a}posted_at desc nulls last, ${a}id`;
  const limit = add(p.limit);
  const offset = add((p.page - 1) * p.limit);
  const sql = `
select s.*,
       nullif(left(btrim(regexp_replace(regexp_replace(coalesce(s.description, ''), '<[^>]*>', ' ', 'g'), '\\s+', ' ', 'g')), 200), '') as snippet
  from (
    select ${SUMMARY_COLS}, j.description, ${score} as score, count(*) over() as total
      from jobs j
     where ${w.sql}
     order by ${order('j.')}
     limit ${limit}::int offset ${offset}::int
  ) s
 order by ${order('s.')}`;
  return { sql, params };
}

export function buildFacetsSql(p: SearchQuery): { sql: string; params: Array<string | number | null> } {
  const w = buildSearchWhere(p, false);
  return {
    sql: `select grouping(j.remote_type) as g_remote, j.remote_type, j.employment_type, count(*)::int as n
            from jobs j where ${w.sql}
           group by grouping sets ((j.remote_type), (j.employment_type))`,
    params: w.params,
  };
}

export const COUNT_SQL_PREFIX = `select count(*)::int as n from jobs j where `;

export const JOB_DETAIL_SQL = `
select ${SUMMARY_COLS}, j.description, j.apply_url, j.valid_through, j.first_seen_at, j.last_seen_at,
       j.reports_closed, j.reports_open,
       (select count(distinct s.source_id)::int from job_sightings s where s.job_id = j.id) as source_count
  from jobs j
 where j.slug = $1::text and j.status <> 'removed'`;

/** Existence check and vote in one statement; no row means the job is unknown or removed. */
export const APPLY_REPORT_SQL = `
with j as (select id from jobs where id = $1::uuid and status <> 'removed')
select r.reports_closed, r.reports_open, r.confidence, r.status
  from j, lateral apply_job_report(j.id, $2::text, $3::text) r`;

export const CREATE_TRACKER_USER_SQL = `
insert into tracker_users (username) values ($1::text)
on conflict (username) do nothing
returning username, created_at`;

export const TRACKER_USER_SQL = `select id, username, created_at, last_active_at from tracker_users where username = $1::text`;

export const TRACKER_APPLICATIONS_SQL = `
select a.job_id, a.status, a.note, a.created_at, a.updated_at,
       j.slug, j.title, j.company_name, j.company_slug, j.location_text, j.city, j.country_code,
       j.remote_type, j.employment_type, j.posted_at, j.apply_url, j.status as job_status
  from applications a
  join jobs j on j.id = a.job_id
 where a.user_id = $1::uuid and j.status <> 'removed'
 order by a.updated_at desc, a.id
 limit 1000`;

export const TRACKER_COUNTS_SQL = `
select a.status, count(*)::int as n
  from applications a join jobs j on j.id = a.job_id
 where a.user_id = $1::uuid and j.status <> 'removed'
 group by a.status`;

/**
 * Upsert one application. $4 is 1 when the request carried a note (set or clear it) and 0 when it
 * should keep the stored note. Booleans are avoided as parameters because drivers disagree on them.
 */
export const PUT_APPLICATION_SQL = `
with u as (select id from tracker_users where username = $1::text),
     j as (select id from jobs where id = $2::uuid and status <> 'removed'),
     up as (
       insert into applications (user_id, job_id, status, note)
       select u.id, j.id, $3::text, $5::text from u, j
       on conflict on constraint applications_one_per_user_job do update
         set status = excluded.status,
             note = case when $4::int = 1 then excluded.note else applications.note end
       returning job_id, status, note, created_at, updated_at, (xmax = 0) as inserted
     ),
     touch as (
       update tracker_users set last_active_at = now()
        where id in (select u.id from u, j)
       returning id
     )
select up.* from up`;

export const PUT_APPLICATION_MISSING_SQL = `
select exists (select 1 from tracker_users where username = $1::text) as has_user,
       exists (select 1 from jobs where id = $2::uuid and status <> 'removed') as has_job`;

export const DELETE_APPLICATION_SQL = `
delete from applications a using tracker_users u
 where a.user_id = u.id and u.username = $1::text and a.job_id = $2::uuid
returning a.job_id`;

// --- row mapping -------------------------------------------------------------

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const iso = (v: unknown): string => new Date(v as string | Date).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));

function toSkills(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string') {
    try {
      const parsed: unknown = JSON.parse(v);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toSummary(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    slug: String(r.slug),
    title: String(r.title),
    company_name: String(r.company_name),
    company_slug: String(r.company_slug),
    location_text: strOrNull(r.location_text),
    city: strOrNull(r.city),
    country_code: strOrNull(r.country_code),
    remote_type: String(r.remote_type),
    employment_type: strOrNull(r.employment_type),
    seniority: strOrNull(r.seniority),
    skills: toSkills(r.skills),
    salary_min: numOrNull(r.salary_min),
    salary_max: numOrNull(r.salary_max),
    salary_currency: strOrNull(r.salary_currency),
    salary_period: strOrNull(r.salary_period),
    posted_at: isoOrNull(r.posted_at),
    status: String(r.status),
    confidence: num(r.confidence),
  };
}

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
  async searchJobs(query: SearchQuery): Promise<SearchRows> {
    const page = buildSearchPageSql(query);
    const facets = buildFacetsSql(query);
    const rows = await this.q.query(page.sql, page.params);
    const facetRows = await this.q.query(facets.sql, facets.params);
    const hits: SearchHit[] = rows.map((r) => ({ ...toSummary(r), snippet: strOrNull(r.snippet) }));
    let total = rows[0] ? num(rows[0].total) : 0;
    if (rows.length === 0 && query.page > 1) {
      // Past the last page: the window count is gone with the rows, so count separately.
      const w = buildSearchWhere(query, true);
      total = num((await this.q.query(COUNT_SQL_PREFIX + w.sql, w.params))[0]?.n ?? 0);
    }
    const out = { remote_type: {} as Record<string, number>, employment_type: {} as Record<string, number> };
    for (const f of facetRows) {
      const isRemoteGroup = num(f.g_remote) === 0;
      const key = isRemoteGroup ? f.remote_type : f.employment_type;
      if (key === null || key === undefined) continue;
      (isRemoteGroup ? out.remote_type : out.employment_type)[String(key)] = num(f.n);
    }
    return { hits, total, facets: out };
  }

  async getJobBySlug(slug: string): Promise<JobDetail | null> {
    const r = (await this.q.query(JOB_DETAIL_SQL, [slug]))[0];
    if (!r) return null;
    return {
      ...toSummary(r),
      description: strOrNull(r.description),
      apply_url: String(r.apply_url),
      valid_through: isoOrNull(r.valid_through),
      first_seen_at: iso(r.first_seen_at),
      last_seen_at: iso(r.last_seen_at),
      reports_closed: num(r.reports_closed),
      reports_open: num(r.reports_open),
      source_count: num(r.source_count),
    };
  }

  async applyReport(jobId: string, visitorHash: string, type: ReportType): Promise<ReportCounters | null> {
    const r = (await this.q.query(APPLY_REPORT_SQL, [jobId, visitorHash, type]))[0];
    if (!r) return null;
    return {
      reports_closed: num(r.reports_closed),
      reports_open: num(r.reports_open),
      confidence: num(r.confidence),
      status: String(r.status),
    };
  }

  async createTrackerUser(username: string): Promise<{ username: string; created_at: string } | null> {
    const r = (await this.q.query(CREATE_TRACKER_USER_SQL, [username]))[0];
    return r ? { username: String(r.username), created_at: iso(r.created_at) } : null;
  }

  async getTracker(username: string): Promise<TrackerView | null> {
    const u = (await this.q.query(TRACKER_USER_SQL, [username]))[0];
    if (!u) return null;
    const userId = String(u.id);
    const apps = await this.q.query(TRACKER_APPLICATIONS_SQL, [userId]);
    const countRows = await this.q.query(TRACKER_COUNTS_SQL, [userId]);
    const counts = { total: 0 } as TrackerView['counts'];
    for (const st of APPLICATION_STATUSES) counts[st] = 0;
    for (const c of countRows) {
      counts[String(c.status) as ApplicationStatus] = num(c.n);
      counts.total += num(c.n);
    }
    const applications: TrackerApplication[] = apps.map((a) => ({
      job_id: String(a.job_id),
      status: String(a.status) as ApplicationStatus,
      note: strOrNull(a.note),
      created_at: iso(a.created_at),
      updated_at: iso(a.updated_at),
      job: {
        id: String(a.job_id),
        slug: String(a.slug),
        title: String(a.title),
        company_name: String(a.company_name),
        company_slug: String(a.company_slug),
        location_text: strOrNull(a.location_text),
        city: strOrNull(a.city),
        country_code: strOrNull(a.country_code),
        remote_type: String(a.remote_type),
        employment_type: strOrNull(a.employment_type),
        posted_at: isoOrNull(a.posted_at),
        status: String(a.job_status),
        apply_url: String(a.apply_url),
      },
    }));
    return {
      user: { username: String(u.username), created_at: iso(u.created_at), last_active_at: iso(u.last_active_at) },
      applications,
      counts,
    };
  }

  async putApplication(username: string, jobId: string, input: ApplicationPut): Promise<PutApplicationResult> {
    const r = (
      await this.q.query(PUT_APPLICATION_SQL, [
        username,
        jobId,
        input.status,
        input.note === undefined ? 0 : 1,
        input.note ?? null,
      ])
    )[0];
    if (r) {
      return {
        outcome: r.inserted ? 'created' : 'updated',
        application: {
          job_id: String(r.job_id),
          status: String(r.status),
          note: strOrNull(r.note),
          created_at: iso(r.created_at),
          updated_at: iso(r.updated_at),
        },
      };
    }
    const m = (await this.q.query(PUT_APPLICATION_MISSING_SQL, [username, jobId]))[0];
    return { outcome: m?.has_user ? 'job_not_found' : 'user_not_found' };
  }

  async deleteApplication(username: string, jobId: string): Promise<boolean> {
    return (await this.q.query(DELETE_APPLICATION_SQL, [username, jobId])).length > 0;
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
