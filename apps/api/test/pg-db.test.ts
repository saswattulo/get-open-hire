import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareJob, sha256Hex } from '@getopenhire/shared';
import { PgDb } from '../src/pg-db.js';
import type { Queryable } from '../src/pg-db.js';

/**
 * Runs the real SQL from pg-db.ts against the real migration in an in-process
 * Postgres (PGlite). This is what proves the upsert, sighting and expire SQL.
 */
let pg: PGlite;
let db: PgDb;
let sourceA: string;
let sourceB: string;

const q: Queryable = {
  async query(text, params) {
    const r = await pg.query(text, params);
    return r.rows as Record<string, unknown>[];
  },
};

const mk = async (over: Record<string, unknown> = {}) => {
  const r = await prepareJob({
    title: 'AI Engineer',
    company_name: 'Acme AI Inc.',
    apply_url: 'https://acme.ai/careers/ai-engineer',
    city: 'Bengaluru',
    country_code: 'in',
    skills: ['Python', 'RAG'],
    salary_min: 100,
    salary_max: 200,
    salary_currency: 'inr',
    salary_period: 'year',
    description: '<p>Build <strong>things</strong></p>',
    posted_at: '2026-12-10',
    raw: { note: 'it\'s "quoted"' },
    ...over,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.job;
};

beforeAll(async () => {
  pg = new PGlite({ extensions: { pg_trgm } });
  const migration = readFileSync(new URL('../../../db/migrations/0001_init.sql', import.meta.url), 'utf8')
    .replace(/create extension if not exists pgcrypto;/i, ''); // gen_random_uuid() is built in since PG13
  await pg.exec(migration);
  const a = await pg.query<{ id: string }>(
    `insert into sources (name, type, api_key_hash, rate_limit_per_min, scopes) values ('a','agent',$1,60,'{write,read}') returning id`,
    [await sha256Hex('key-a')],
  );
  const b = await pg.query<{ id: string }>(
    `insert into sources (name, type, api_key_hash) values ('b','scraper',$1) returning id`,
    [await sha256Hex('key-b')],
  );
  sourceA = a.rows[0]!.id;
  sourceB = b.rows[0]!.id;
  db = new PgDb(q);
}, 60000);

afterAll(async () => {
  await pg.close();
});

describe('PgDb against the real schema', () => {
  it('finds a source by key hash with scopes, limit and active flag', async () => {
    const s = await db.findSourceByKeyHash(await sha256Hex('key-a'));
    expect(s).toMatchObject({ id: sourceA, name: 'a', scopes: ['write', 'read'], rate_limit_per_min: 60, active: true });
    expect(await db.findSourceByKeyHash('nope')).toBeNull();
    await db.touchSource(sourceA);
    expect((await db.findSourceByKeyHash(await sha256Hex('key-a')))?.last_used_at).not.toBeNull();
  });

  it('creates a job, a company and a sighting', async () => {
    const r = await db.upsertJob(await mk(), sourceA);
    expect(r.status).toBe('created');
    const job = (await pg.query(`select * from jobs where id = $1`, [r.job_id])).rows[0] as Record<string, unknown>;
    expect(job).toMatchObject({
      title: 'AI Engineer',
      company_slug: 'acme-ai',
      country_code: 'IN',
      salary_currency: 'INR',
      status: 'active',
      remote_type: 'unknown',
    });
    expect(job.skills).toEqual(['python', 'rag']);
    expect(job.raw).toEqual({ note: 'it\'s "quoted"' });
    expect(job.company_id).not.toBeNull();
    const s = await pg.query(`select * from job_sightings where job_id = $1`, [r.job_id]);
    expect(s.rows).toHaveLength(1);
  });

  it('dedupes: second source adds a sighting, bumps last_seen_at, keeps first apply_url, stores alt url', async () => {
    const first = await pg.query<{ id: string; last_seen_at: string }>(`select id, last_seen_at from jobs`);
    const before = new Date(first.rows[0]!.last_seen_at).getTime();
    await new Promise((r) => setTimeout(r, 15));
    const dup = await db.upsertJob(
      await mk({ company_name: 'ACME AI', apply_url: 'https://boards.other.com/9', source_url: 'https://x.com/acme/status/1' }),
      sourceB,
    );
    expect(dup.status).toBe('duplicate');
    expect(dup.job_id).toBe(first.rows[0]!.id);
    const jobs = (await pg.query(`select * from jobs`)).rows as Array<Record<string, unknown>>;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.apply_url).toBe('https://acme.ai/careers/ai-engineer');
    expect((jobs[0]!.raw as Record<string, unknown>).alt_apply_urls).toEqual(['https://boards.other.com/9']);
    expect(new Date(jobs[0]!.last_seen_at as string).getTime()).toBeGreaterThan(before);
    expect((await pg.query(`select * from job_sightings`)).rows).toHaveLength(2);
    // companies not duplicated
    expect((await pg.query(`select * from companies`)).rows).toHaveLength(1);
  });

  it('is idempotent for the same source and url (no extra sighting)', async () => {
    await db.upsertJob(await mk({ apply_url: 'https://boards.other.com/9', source_url: 'https://x.com/acme/status/1' }), sourceB);
    await db.upsertJob(await mk({ apply_url: 'https://boards.other.com/9', source_url: 'https://x.com/acme/status/1' }), sourceB);
    expect((await pg.query(`select * from job_sightings`)).rows).toHaveLength(2);
    const raw = (await pg.query(`select raw from jobs`)).rows[0] as { raw: { alt_apply_urls: string[] } };
    expect(raw.raw.alt_apply_urls).toEqual(['https://boards.other.com/9']);
  });

  it('inserts a minimal job with nulls', async () => {
    const r = await db.upsertJob(await mk({ title: 'Data Engineer', city: undefined, country_code: undefined, skills: undefined, salary_min: undefined, salary_max: undefined, salary_currency: undefined, salary_period: undefined, description: undefined, posted_at: undefined, raw: undefined }), sourceA);
    expect(r.status).toBe('created');
  });

  it('findByHashes returns existing jobs only', async () => {
    const j = await mk();
    const m = await db.findByHashes([j.dedupe_hash, 'deadbeef']);
    expect([...m.keys()]).toEqual([j.dedupe_hash]);
    expect((await db.findByHashes([])).size).toBe(0);
  });

  it('expire: marks expired with reason, idempotent, 404, and refuses removed', async () => {
    const j = await mk();
    const hit = (await db.findByHashes([j.dedupe_hash])).get(j.dedupe_hash)!;
    const r = await db.expireJob(hit.job_id, { id: sourceA, name: 'a' });
    expect(r.outcome).toBe('expired');
    const row = (await pg.query(`select status, raw from jobs where id = $1`, [hit.job_id])).rows[0] as { status: string; raw: { expired_by: Record<string, string> } };
    expect(row.status).toBe('expired');
    expect(row.raw.expired_by).toMatchObject({ source_id: sourceA, source_name: 'a' });
    expect((await db.expireJob(hit.job_id, { id: sourceA, name: 'a' })).outcome).toBe('already_expired');
    expect((await db.expireJob('30000000-0000-4000-8000-000000000000', { id: sourceA, name: 'a' })).outcome).toBe('not_found');
    await pg.query(`update jobs set status = 'removed' where id = $1`, [hit.job_id]);
    expect((await db.expireJob(hit.job_id, { id: sourceA, name: 'a' })).outcome).toBe('removed');
  });
});
