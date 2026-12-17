import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { InMemoryRateLimiter } from '../src/ratelimit.js';
import { FakeDb } from './fake-db.js';

const KEY = 'goh_live_' + 'a'.repeat(32);
const READ_KEY = 'goh_live_' + 'r'.repeat(32);
const OFF_KEY = 'goh_live_' + 'o'.repeat(32);
const env = { DATABASE_URL: 'unused' };

let db: FakeDb;
let clock: number;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  db = new FakeDb();
  clock = 1_800_000_000_000;
  await db.addSource(KEY, { name: 'agent-a', rate_limit_per_min: 5 });
  await db.addSource(READ_KEY, { name: 'reader', scopes: ['read'] });
  await db.addSource(OFF_KEY, { name: 'revoked', active: false });
  app = createApp({ openDb: () => db.handle(), rateLimiter: new InMemoryRateLimiter(), now: () => clock });
});

const call = (path: string, body?: unknown, key: string | null = KEY, init: RequestInit = {}) =>
  app.request(
    path,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      ...init,
    },
    env,
  );

const job = (over: Record<string, unknown> = {}) => ({
  title: 'AI Engineer',
  company_name: 'Acme AI',
  apply_url: 'https://acme.ai/careers/ai-engineer',
  city: 'Bengaluru',
  ...over,
});

describe('auth', () => {
  it('401 without a key, with a malformed key, or with an unknown key', async () => {
    expect((await call('/v1/jobs', { jobs: [job()] }, null)).status).toBe(401);
    expect((await call('/v1/jobs', { jobs: [job()] }, 'not-a-key')).status).toBe(401);
    const unknown = await call('/v1/jobs', { jobs: [job()] }, 'goh_live_' + 'z'.repeat(32));
    expect(unknown.status).toBe(401);
    expect(unknown.headers.get('WWW-Authenticate')).toBe('Bearer');
  });

  it('403 for an inactive source', async () => {
    const res = await call('/v1/jobs', { jobs: [job()] }, OFF_KEY);
    expect(res.status).toBe(403);
  });

  it('403 when the write scope is missing, but read keys may call /check', async () => {
    expect((await call('/v1/jobs', { jobs: [job()] }, READ_KEY)).status).toBe(403);
    expect((await call(`/v1/jobs/${'1'.repeat(8)}-1111-4111-8111-111111111111/expire`, undefined, READ_KEY)).status).toBe(403);
    expect((await call('/v1/jobs/check', { jobs: [job()] }, READ_KEY)).status).toBe(200);
  });

  it('never stores or compares the raw key: lookup is by sha256', async () => {
    expect([...db.sources.keys()].every((k) => /^[0-9a-f]{64}$/.test(k))).toBe(true);
  });

  it('429 with Retry-After past the per-source limit, and recovers next minute', async () => {
    for (let i = 0; i < 5; i++) expect((await call('/v1/jobs/check', { jobs: [job()] })).status).toBe(200);
    const limited = await call('/v1/jobs/check', { jobs: [job()] });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    clock += 61_000;
    expect((await call('/v1/jobs/check', { jobs: [job()] })).status).toBe(200);
  });

  it('limits are per source', async () => {
    for (let i = 0; i < 5; i++) await call('/v1/jobs/check', { jobs: [job()] });
    expect((await call('/v1/jobs/check', { jobs: [job()] })).status).toBe(429);
    expect((await call('/v1/jobs/check', { jobs: [job()] }, READ_KEY)).status).toBe(200);
  });

  it('refreshes last_used_at at most every few minutes', async () => {
    await call('/v1/jobs/check', { jobs: [job()] });
    expect(db.touched).toHaveLength(1);
  });
});

describe('POST /v1/jobs', () => {
  it('creates a job and returns id and slug', async () => {
    const res = await call('/v1/jobs', { jobs: [job()] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Array<Record<string, unknown>> };
    expect(body.results[0]).toMatchObject({ index: 0, status: 'created' });
    expect(body.results[0]?.slug).toMatch(/^ai-engineer-acme-ai-bengaluru-[0-9a-f]{6}$/);
  });

  it('accepts a single bare job object', async () => {
    const res = await call('/v1/jobs', job());
    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toHaveLength(1);
  });

  it('never fails the batch for one bad row', async () => {
    const res = await call('/v1/jobs', {
      jobs: [job(), job({ apply_url: 'ftp://nope' }), job({ title: 'ML Engineer' }), 'garbage', null],
    });
    expect(res.status).toBe(200);
    const { results } = (await res.json()) as { results: Array<{ index: number; status: string; errors?: Array<{ field: string }> }> };
    expect(results.map((r) => r.status)).toEqual(['created', 'rejected', 'created', 'rejected', 'rejected']);
    expect(results[1]?.errors?.[0]?.field).toBe('apply_url');
    expect(results.map((r) => r.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it('flags duplicates, including inside the same batch and across sources', async () => {
    const first = (await (await call('/v1/jobs', { jobs: [job(), job({ company_name: 'ACME AI, Inc.', title: 'ai engineer!' })] })).json()) as {
      results: Array<{ status: string; job_id: string }>;
    };
    expect(first.results.map((r) => r.status)).toEqual(['created', 'duplicate']);
    expect(first.results[1]?.job_id).toBe(first.results[0]?.job_id);

    await db.addSource('goh_live_' + 'b'.repeat(32), { name: 'agent-b' });
    const second = (await (await call('/v1/jobs', { jobs: [job({ apply_url: 'https://boards.other.com/9?utm_source=x' })] }, 'goh_live_' + 'b'.repeat(32))).json()) as {
      results: Array<{ status: string }>;
    };
    expect(second.results[0]?.status).toBe('duplicate');
    const stored = [...db.jobs.values()][0];
    expect(stored?.sightings.map((s) => s.source_id)).toHaveLength(2); // same source + url counts once
    expect(stored?.alt_apply_urls).toEqual(['https://boards.other.com/9']);
    expect(db.jobs.size).toBe(1);
  });

  it('turns a storage error on one row into a retryable rejection', async () => {
    db.failNextUpsert = true;
    const res = await call('/v1/jobs', { jobs: [job(), job({ title: 'ML Engineer' })] });
    expect(res.status).toBe(200);
    const { results } = (await res.json()) as { results: Array<{ status: string; retryable?: boolean }> };
    expect(results[0]).toMatchObject({ status: 'rejected', retryable: true });
    expect(results[1]?.status).toBe('created');
  });

  it('400 on invalid JSON or wrong shape, 413 on more than 100 jobs', async () => {
    expect((await call('/v1/jobs', '{nope')).status).toBe(400);
    expect((await call('/v1/jobs', { jobs: 'x' })).status).toBe(400);
    expect((await call('/v1/jobs', { jobs: [] })).status).toBe(400);
    const tooMany = await call('/v1/jobs', { jobs: Array.from({ length: 101 }, (_, i) => job({ title: `T${i}` })) });
    expect(tooMany.status).toBe(413);
    const exactly = await call('/v1/jobs', { jobs: Array.from({ length: 100 }, (_, i) => job({ title: `T${i}` })) }, KEY);
    // 100 rows is allowed (rate limit not involved: one request)
    expect(exactly.status).toBe(200);
  });

  it('sanitises description on the way in', async () => {
    let seen = '';
    const orig = db.upsertJob.bind(db);
    db.upsertJob = async (j, s) => {
      seen = j.description ?? '';
      return orig(j, s);
    };
    await call('/v1/jobs', { jobs: [job({ description: '<p onclick="x">hi</p><script>alert(1)</script>' })] });
    expect(seen).toBe('<p>hi</p>');
  });
});

describe('POST /v1/jobs/check', () => {
  it('reports duplicates and new jobs without writing', async () => {
    await call('/v1/jobs', { jobs: [job()] });
    const before = db.jobs.size;
    const res = await call('/v1/jobs/check', {
      jobs: [{ title: 'ai engineer', company_name: 'Acme AI Inc', city: 'bengaluru' }, { title: 'Other', company_name: 'Acme AI' }, { title: '' }],
    });
    const { results } = (await res.json()) as { results: Array<{ status: string }> };
    expect(results.map((r) => r.status)).toEqual(['duplicate', 'new', 'rejected']);
    expect(db.jobs.size).toBe(before);
  });
});

describe('POST /v1/jobs/:id/expire', () => {
  it('expires a job and records the source', async () => {
    const created = (await (await call('/v1/jobs', { jobs: [job()] })).json()) as { results: Array<{ job_id: string }> };
    const id = created.results[0]?.job_id as string;
    const res = await call(`/v1/jobs/${id}/expire`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ job_id: id, status: 'expired' });
    expect([...db.jobs.values()][0]).toMatchObject({ status: 'expired', expired_by: 'agent-a' });
    // idempotent
    expect((await call(`/v1/jobs/${id}/expire`)).status).toBe(200);
  });

  it('404 unknown id, 400 non-uuid, 409 removed job', async () => {
    expect((await call('/v1/jobs/20000000-0000-4000-8000-000000000000/expire')).status).toBe(404);
    expect((await call('/v1/jobs/abc/expire')).status).toBe(400);
    await call('/v1/jobs', { jobs: [job()] });
    const j = [...db.jobs.values()][0];
    if (j) j.status = 'removed';
    expect((await call(`/v1/jobs/${j?.job_id}/expire`)).status).toBe(409);
  });
});

describe('misc', () => {
  it('health is public, unknown routes 404 as JSON', async () => {
    expect((await app.request('/healthz', {}, env)).status).toBe(200);
    expect((await call('/v1/nope')).status).toBe(404);
  });
});
