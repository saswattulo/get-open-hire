import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareJob, sha256Hex, SearchQuerySchema } from '@getopenhire/shared';
import { PgDb } from '../src/pg-db.js';
import type { Queryable } from '../src/pg-db.js';

/**
 * Real SQL for the public endpoints (search, detail, reports, tracker) against the real
 * migrations 0001 and 0002 in an in-process Postgres.
 */
let pg: PGlite;
let db: PgDb;
let sourceA: string;
let sourceB: string;
const ids: Record<string, string> = {};

const q: Queryable = {
  async query(text, params) {
    const r = await pg.query(text, params);
    return r.rows as Record<string, unknown>[];
  },
};

const search = (over: Record<string, string> = {}) => db.searchJobs(SearchQuerySchema.parse(over));

async function add(key: string, over: Record<string, unknown>, source = sourceA) {
  const r = await prepareJob({ apply_url: `https://example.com/${key}`, ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  const res = await db.upsertJob(r.job, source);
  ids[key] = res.job_id;
  return res;
}

const visitor = (n: number) => sha256Hex(`visitor-${n}`);

beforeAll(async () => {
  pg = new PGlite({ extensions: { pg_trgm } });
  for (const f of ['0001_init.sql', '0002_functions.sql']) {
    const sql = readFileSync(new URL(`../../../db/migrations/${f}`, import.meta.url), 'utf8').replace(
      /create extension if not exists pgcrypto;/i,
      '',
    );
    await pg.exec(sql);
  }
  sourceA = (await pg.query<{ id: string }>(`insert into sources (name, type, api_key_hash) values ('a','agent',$1) returning id`, [await sha256Hex('a')])).rows[0]!.id;
  sourceB = (await pg.query<{ id: string }>(`insert into sources (name, type, api_key_hash) values ('b','agent',$1) returning id`, [await sha256Hex('b')])).rows[0]!.id;
  db = new PgDb(q);

  await add('py', {
    title: 'Python Developer', company_name: 'Acme AI', city: 'Bengaluru', country_code: 'IN', location_text: 'Bengaluru, India',
    remote_type: 'hybrid', employment_type: 'full_time', skills: ['Python', 'FastAPI'], posted_at: '2026-12-10',
    description: '<p>Build <strong>APIs</strong> with FastAPI.</p>', salary_min: 100, salary_max: 200, salary_currency: 'INR', salary_period: 'year',
  });
  await add('ml', {
    title: 'Machine Learning Engineer', company_name: 'Globex', city: 'Pune', country_code: 'IN', location_text: 'Pune, India',
    remote_type: 'remote', employment_type: 'full_time', posted_at: '2026-12-09', description: 'Train models. Some Python required.',
  });
  await add('rag', {
    title: 'RAG Engineer', company_name: 'Python Labs', location_text: 'Remote, Europe', country_code: 'DE',
    remote_type: 'remote', employment_type: 'contract', posted_at: '2026-12-08', description: 'Retrieval systems.',
  });
  await add('data', {
    title: 'Data Engineer', company_name: 'Initech', city: 'Berlin', country_code: 'DE', location_text: 'Berlin, Germany',
    remote_type: 'onsite', employment_type: 'internship', posted_at: '2026-12-11', description: 'Pipelines.',
  });
  await add('old', { title: 'Python Developer', company_name: 'Hooli', city: 'Pune', posted_at: '2026-11-01' });
  await add('gone', { title: 'Python Developer Scam', company_name: 'Evil Corp', posted_at: '2026-12-12' });
  await pg.query(`update jobs set status = 'expired' where id = $1`, [ids.old]);
  await pg.query(`update jobs set status = 'removed' where id = $1`, [ids.gone]);
}, 60000);

afterAll(async () => {
  await pg.close();
});

describe('searchJobs', () => {
  it('without a query lists live jobs newest first and hides expired and removed', async () => {
    const r = await search();
    expect(r.hits.map((h) => h.title)).toEqual(['Data Engineer', 'Python Developer', 'Machine Learning Engineer', 'RAG Engineer']);
    expect(r.total).toBe(4);
  });

  it('ranks a title match above a company match above a description match', async () => {
    const r = await search({ q: 'python' });
    expect(r.hits.map((h) => h.title)).toEqual(['Python Developer', 'RAG Engineer', 'Machine Learning Engineer']);
  });

  it('matches stemmed words and company names', async () => {
    expect((await search({ q: 'engineers' })).hits.map((h) => h.title).sort()).toEqual(['Data Engineer', 'Machine Learning Engineer', 'RAG Engineer']);
    expect((await search({ q: 'globex' })).hits.map((h) => h.title)).toEqual(['Machine Learning Engineer']);
  });

  it('finds titles despite typos through trigram similarity', async () => {
    expect((await search({ q: 'pyhton developer' })).hits[0]?.title).toBe('Python Developer');
    expect((await search({ q: 'enginer' })).hits.map((h) => h.title)).toContain('Data Engineer');
    expect((await search({ q: 'pythn' })).hits[0]?.title).toBe('Python Developer');
    expect((await search({ q: 'develper' })).hits.map((h) => h.title)).toContain('Python Developer');
  });

  it('returns nothing, not an error, for unrelated or odd input', async () => {
    expect((await search({ q: 'zzzzzzzz' })).total).toBe(0);
    for (const q of ['c++', `"unbalanced`, `'; drop table jobs; --`, '& | !', 'the', '%%%', '\\']) {
      await expect(search({ q })).resolves.toBeDefined();
    }
    expect((await pg.query(`select count(*)::int as n from jobs`)).rows[0]).toEqual({ n: 6 });
  });

  it('demotes likely_closed jobs with and without a query, but still shows them', async () => {
    await pg.query(`update jobs set status = 'likely_closed' where id = $1`, [ids.py]);
    expect((await search()).hits.map((h) => h.title)).toEqual(['Data Engineer', 'Machine Learning Engineer', 'RAG Engineer', 'Python Developer']);
    const r = await search({ q: 'python' });
    expect(r.hits.map((h) => h.title)[0]).not.toBe('Machine Learning Engineer'); // title match still beats a description match
    expect(r.hits.find((h) => h.title === 'Python Developer')?.status).toBe('likely_closed');
    await pg.query(`update jobs set status = 'active' where id = $1`, [ids.py]);
    // equal text relevance: the likely_closed twin sorts after the active one
    await pg.query(`update jobs set status = 'likely_closed' where id = $1`, [ids.data]);
    await add('data2', { title: 'Data Engineer', company_name: 'Initech', city: 'Munich', country_code: 'DE', posted_at: '2026-12-01' });
    const twins = (await search({ q: 'data engineer' })).hits.filter((h) => h.title === 'Data Engineer');
    expect(twins.map((h) => h.status)).toEqual(['active', 'likely_closed']);
    await pg.query(`update jobs set status = 'removed' where id = $1`, [ids.data2]);
    await pg.query(`update jobs set status = 'active' where id = $1`, [ids.data]);
  });

  it('filters by location (city, text, country code) without LIKE wildcards', async () => {
    expect((await search({ location: 'pune' })).hits.map((h) => h.title)).toEqual(['Machine Learning Engineer']);
    expect((await search({ location: 'Germany' })).hits.map((h) => h.title)).toEqual(['Data Engineer']);
    expect((await search({ location: 'de' })).total).toBe(2);
    expect((await search({ location: '%' })).total).toBe(0);
  });

  it('filters by remote and type and combines filters with a query', async () => {
    expect((await search({ remote: 'remote' })).total).toBe(2);
    expect((await search({ type: 'contract' })).hits.map((h) => h.title)).toEqual(['RAG Engineer']);
    expect((await search({ q: 'python', remote: 'remote', type: 'full_time' })).hits.map((h) => h.title)).toEqual(['Machine Learning Engineer']);
  });

  it('computes facets that ignore the remote and type filters themselves', async () => {
    const all = await search();
    expect(all.facets).toEqual({
      remote_type: { hybrid: 1, remote: 2, onsite: 1 },
      employment_type: { full_time: 2, contract: 1, internship: 1 },
    });
    const filtered = await search({ remote: 'remote' });
    expect(filtered.total).toBe(2);
    expect(filtered.facets).toEqual(all.facets);
    const loc = await search({ location: 'germany' });
    expect(loc.facets.remote_type).toEqual({ onsite: 1 });
  });

  it('paginates with a stable total', async () => {
    const p1 = await search({ limit: '3' });
    const p2 = await search({ limit: '3', page: '2' });
    expect(p1.hits).toHaveLength(3);
    expect(p2.hits).toHaveLength(1);
    expect([p1.total, p2.total]).toEqual([4, 4]);
    expect(new Set([...p1.hits, ...p2.hits].map((h) => h.id)).size).toBe(4);
    const beyond = await search({ limit: '3', page: '9' });
    expect(beyond.hits).toHaveLength(0);
    expect(beyond.total).toBe(4);
  });

  it('returns summary fields, a tag-free snippet and no raw payload', async () => {
    const hit = (await search({ q: 'python developer' })).hits[0]!;
    expect(hit).toMatchObject({
      slug: expect.stringMatching(/^python-developer-acme-ai-bengaluru-/),
      company_slug: 'acme-ai',
      country_code: 'IN',
      skills: ['python', 'fastapi'],
      salary_min: 100,
      salary_currency: 'INR',
      snippet: 'Build APIs with FastAPI.',
      confidence: 1,
    });
    expect(hit.posted_at).toBe('2026-12-10T00:00:00.000Z');
    expect(Object.keys(hit)).not.toContain('raw');
    expect(Object.keys(hit)).not.toContain('description');
  });
});

describe('getJobBySlug', () => {
  it('returns the full job with crowd counts and the number of distinct sources', async () => {
    const slug = (await pg.query<{ slug: string }>(`select slug from jobs where id = $1`, [ids.py])).rows[0]!.slug;
    const before = await db.getJobBySlug(slug);
    expect(before).toMatchObject({ id: ids.py, source_count: 1, reports_closed: 0, reports_open: 0, apply_url: 'https://example.com/py' });
    // a second source plus a second sighting from the first source
    const dup = await prepareJob({ title: 'Python Developer', company_name: 'Acme AI', city: 'Bengaluru', apply_url: 'https://other.com/1', source_url: 'https://x.com/1' });
    if (!dup.ok) throw new Error('bad fixture');
    await db.upsertJob(dup.job, sourceB);
    await db.upsertJob({ ...dup.job, source_url: 'https://y.com/2' }, sourceB);
    const after = await db.getJobBySlug(slug);
    expect(after?.source_count).toBe(2); // distinct sources, not sightings
    expect(after?.description).toBe('<p>Build <strong>APIs</strong> with FastAPI.</p>');
    expect(after?.first_seen_at).toMatch(/Z$/);
  });

  it('returns expired jobs (so old links still resolve), hides removed and unknown', async () => {
    const slug = async (k: string) => (await pg.query<{ slug: string }>(`select slug from jobs where id = $1`, [ids[k]])).rows[0]!.slug;
    expect((await db.getJobBySlug(await slug('old')))?.status).toBe('expired');
    expect(await db.getJobBySlug(await slug('gone'))).toBeNull();
    expect(await db.getJobBySlug('no-such-job')).toBeNull();
  });
});

describe('applyReport', () => {
  it('records one vote per visitor, latest wins, and updates counters, confidence and status', async () => {
    const id = ids.ml!;
    const a = await db.applyReport(id, await visitor(1), 'closed');
    expect(a).toMatchObject({ reports_closed: 1, reports_open: 0, status: 'active' });
    expect(a!.confidence).toBeCloseTo(0.75);
    await db.applyReport(id, await visitor(1), 'closed'); // same visitor again: still one vote
    expect((await db.applyReport(id, await visitor(2), 'closed'))?.reports_closed).toBe(2);
    const third = await db.applyReport(id, await visitor(3), 'closed');
    expect(third).toMatchObject({ reports_closed: 3, status: 'likely_closed' });
    const flipped = await db.applyReport(id, await visitor(3), 'still_open');
    expect(flipped).toMatchObject({ reports_closed: 2, reports_open: 1, status: 'active' });
    const row = (await pg.query(`select count(*)::int as n from job_reports where job_id = $1`, [id])).rows[0];
    expect(row).toEqual({ n: 3 });
  });

  it('stores scam and wrong_info without touching counters', async () => {
    const before = await db.applyReport(ids.rag!, await visitor(9), 'scam');
    expect(before).toMatchObject({ reports_closed: 0, reports_open: 0, status: 'active', confidence: 1 });
    expect((await pg.query(`select report_type from job_reports where job_id = $1`, [ids.rag])).rows).toEqual([{ report_type: 'scam' }]);
  });

  it('returns null for unknown or removed jobs and never creates a vote for them', async () => {
    expect(await db.applyReport('30000000-0000-4000-8000-000000000000', await visitor(1), 'closed')).toBeNull();
    expect(await db.applyReport(ids.gone!, await visitor(1), 'closed')).toBeNull();
    expect((await pg.query(`select count(*)::int as n from job_reports where job_id = $1`, [ids.gone])).rows[0]).toEqual({ n: 0 });
  });

  it('is reflected by the job detail', async () => {
    const slug = (await pg.query<{ slug: string }>(`select slug from jobs where id = $1`, [ids.ml])).rows[0]!.slug;
    expect(await db.getJobBySlug(slug)).toMatchObject({ reports_closed: 2, reports_open: 1 });
  });
});

describe('tracker', () => {
  it('creates users and reports a taken username as null', async () => {
    const u = await db.createTrackerUser('quiet-otter-42');
    expect(u).toMatchObject({ username: 'quiet-otter-42' });
    expect(u!.created_at).toMatch(/Z$/);
    expect(await db.createTrackerUser('quiet-otter-42')).toBeNull();
  });

  it('shows an empty tracker with zero counts for every status', async () => {
    const t = await db.getTracker('quiet-otter-42');
    expect(t?.applications).toEqual([]);
    expect(t?.counts).toEqual({ saved: 0, applied: 0, interview: 0, offer: 0, rejected: 0, not_a_fit: 0, total: 0 });
    expect(await db.getTracker('nobody-here')).toBeNull();
  });

  it('upserts applications: create, update status, keep or clear the note', async () => {
    const created = await db.putApplication('quiet-otter-42', ids.py!, { status: 'saved', note: 'looks good' });
    expect(created).toMatchObject({ outcome: 'created', application: { job_id: ids.py, status: 'saved', note: 'looks good' } });
    const kept = await db.putApplication('quiet-otter-42', ids.py!, { status: 'applied' });
    expect(kept).toMatchObject({ outcome: 'updated', application: { status: 'applied', note: 'looks good' } });
    const cleared = await db.putApplication('quiet-otter-42', ids.py!, { status: 'interview', note: null });
    expect(cleared).toMatchObject({ outcome: 'updated', application: { status: 'interview', note: null } });
    expect((await pg.query(`select count(*)::int as n from applications`)).rows[0]).toEqual({ n: 1 });
  });

  it('reports which side is missing', async () => {
    expect(await db.putApplication('ghost-user', ids.py!, { status: 'saved' })).toEqual({ outcome: 'user_not_found' });
    expect(await db.putApplication('quiet-otter-42', '30000000-0000-4000-8000-000000000000', { status: 'saved' })).toEqual({ outcome: 'job_not_found' });
    expect(await db.putApplication('quiet-otter-42', ids.gone!, { status: 'saved' })).toEqual({ outcome: 'job_not_found' });
  });

  it('joins job summaries and counts statuses, newest update first, hiding removed jobs', async () => {
    await db.putApplication('quiet-otter-42', ids.data!, { status: 'saved' });
    await db.putApplication('quiet-otter-42', ids.rag!, { status: 'rejected', note: 'no reply' });
    await pg.query(`update applications set updated_at = now() + interval '1 hour' where job_id = $1`, [ids.rag]);
    const t = (await db.getTracker('quiet-otter-42'))!;
    expect(t.user.username).toBe('quiet-otter-42');
    expect(t.applications.map((a) => a.job.title)).toEqual(['RAG Engineer', 'Data Engineer', 'Python Developer']);
    expect(t.applications[0]).toMatchObject({ status: 'rejected', note: 'no reply', job: { title: 'RAG Engineer', company_slug: 'python-labs', apply_url: 'https://example.com/rag' } });
    expect(t.counts).toEqual({ saved: 1, applied: 0, interview: 1, offer: 0, rejected: 1, not_a_fit: 0, total: 3 });
    await pg.query(`update jobs set status = 'removed' where id = $1`, [ids.data]);
    const hidden = (await db.getTracker('quiet-otter-42'))!;
    expect(hidden.counts.total).toBe(2);
    expect(hidden.applications.map((a) => a.job_id)).not.toContain(ids.data);
    await pg.query(`update jobs set status = 'active' where id = $1`, [ids.data]);
  });

  it('keeps applications on expired jobs, with the status visible', async () => {
    await db.putApplication('quiet-otter-42', ids.old!, { status: 'applied' });
    const t = (await db.getTracker('quiet-otter-42'))!;
    expect(t.applications.find((a) => a.job_id === ids.old)?.job.status).toBe('expired');
  });

  it('touches last_active_at on writes', async () => {
    await pg.query(`update tracker_users set last_active_at = '2020-01-01'`);
    await db.putApplication('quiet-otter-42', ids.py!, { status: 'offer' });
    const t = (await db.getTracker('quiet-otter-42'))!;
    expect(new Date(t.user.last_active_at).getFullYear()).toBeGreaterThan(2020);
  });

  it('deletes an application once, then reports not found', async () => {
    expect(await db.deleteApplication('quiet-otter-42', ids.py!)).toBe(true);
    expect(await db.deleteApplication('quiet-otter-42', ids.py!)).toBe(false);
    expect(await db.deleteApplication('ghost-user', ids.py!)).toBe(false);
    expect((await db.getTracker('quiet-otter-42'))!.applications.map((a) => a.job_id)).not.toContain(ids.py);
  });

  it("does not let one user's delete touch another user's application", async () => {
    await db.createTrackerUser('other-user-1');
    await db.putApplication('other-user-1', ids.ml!, { status: 'saved' });
    expect(await db.deleteApplication('quiet-otter-42', ids.ml!)).toBe(false);
    expect((await db.getTracker('other-user-1'))!.counts.total).toBe(1);
  });
});
