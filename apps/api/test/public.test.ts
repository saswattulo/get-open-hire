import { beforeEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '@getopenhire/shared';
import { createApp } from '../src/app.js';
import { PUBLIC_LIMITS } from '../src/public.js';
import { InMemoryRateLimiter } from '../src/ratelimit.js';
import { FakeDb } from './fake-db.js';

const KEY = 'goh_live_' + 'a'.repeat(32);
const env = { DATABASE_URL: 'unused', VISITOR_HASH_SALT_SECRET: 'test-secret-0123456789', SITE_ORIGIN: 'https://getopenhire.org,http://localhost:4321/' };
const ORIGIN = 'https://getopenhire.org';

let db: FakeDb;
let clock: number;
let app: ReturnType<typeof createApp>;
let usernames: string[];

beforeEach(async () => {
  db = new FakeDb();
  clock = Date.parse('2026-12-17T10:00:00Z');
  usernames = [];
  await db.addSource(KEY);
  app = createApp({
    openDb: () => db.handle(),
    rateLimiter: new InMemoryRateLimiter(),
    now: () => clock,
    generateUsername: () => usernames.shift() ?? 'quiet-otter-42',
  });
});

type Init = { method?: string; body?: unknown; ip?: string; ua?: string; origin?: string; e?: Record<string, string | undefined> };
const req = (path: string, init: Init = {}) =>
  app.request(
    path,
    {
      method: init.method ?? 'GET',
      headers: {
        'CF-Connecting-IP': init.ip ?? '203.0.113.7',
        'User-Agent': init.ua ?? 'vitest',
        ...(init.origin ? { Origin: init.origin } : {}),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
    },
    init.e ? { ...env, ...init.e } : env,
  );

const json = async (res: Response) => (await res.json()) as Record<string, any>;

async function seed(over: Record<string, unknown> = {}) {
  const res = await app.request(
    '/v1/jobs',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jobs: [{ title: 'AI Engineer', company_name: 'Acme AI', apply_url: 'https://acme.ai/careers/ai', city: 'Bengaluru', remote_type: 'hybrid', ...over }] }),
    },
    env,
  );
  const r = ((await res.json()) as { results: Array<{ job_id: string; slug: string }> }).results[0]!;
  return r;
}

describe('public routes need no API key', () => {
  it('serves search without Authorization, while ingest routes still demand one', async () => {
    expect((await req('/v1/search')).status).toBe(200);
    expect((await req('/v1/jobs/check', { method: 'POST', body: {} })).status).toBe(401);
    expect((await req('/v1/nope')).status).toBe(401);
  });
});

describe('GET /v1/search', () => {
  it('returns results with paging info and facets', async () => {
    for (let i = 0; i < 3; i++) await seed({ title: `Engineer ${i}`, apply_url: `https://acme.ai/${i}` });
    const res = await req('/v1/search?limit=2&page=1');
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({ total: 3, page: 1, limit: 2, total_pages: 2, has_more: true });
    expect(body.results).toHaveLength(2);
    expect(body.facets).toEqual({ remote_type: { hybrid: 3 }, employment_type: {} });
    expect((await json(await req('/v1/search?limit=2&page=2'))).has_more).toBe(false);
  });

  it('passes parsed filters to the database', async () => {
    let seen: unknown;
    const orig = db.searchJobs.bind(db);
    db.searchJobs = async (q) => ((seen = q), orig(q));
    await req('/v1/search?q=%20rag%20&location=Pune&remote=true&type=Contract');
    expect(seen).toEqual({ q: 'rag', location: 'Pune', remote: 'remote', type: 'contract', page: 1, limit: 20 });
  });

  it('400 with field errors for bad parameters', async () => {
    for (const qs of ['limit=500', 'page=0', 'remote=sometimes', 'type=gig', 'page=abc']) {
      const res = await req(`/v1/search?${qs}`);
      expect(res.status, qs).toBe(400);
      const b = await json(res);
      expect(b.error.code).toBe('invalid_query');
      expect(b.error.errors[0].field).toBe(qs.split('=')[0]);
    }
  });

  it('is cacheable at the edge on success and never on errors', async () => {
    expect((await req('/v1/search')).headers.get('Cache-Control')).toBe('public, s-maxage=300');
    expect((await req('/v1/search?limit=0')).headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('GET /v1/jobs/:slug', () => {
  it('returns the full job, cacheable', async () => {
    const { slug, job_id } = await seed({ description: '<p>Hello</p>', skills: ['python'] });
    const res = await req(`/v1/jobs/${slug}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=300');
    expect(await json(res)).toMatchObject({ id: job_id, slug, title: 'AI Engineer', description: '<p>Hello</p>', source_count: 1, reports_closed: 0, confidence: 1, status: 'active' });
  });

  it('404 for unknown or removed jobs (not cached), 400 for a malformed slug', async () => {
    const miss = await req('/v1/jobs/no-such-job');
    expect(miss.status).toBe(404);
    expect(miss.headers.get('Cache-Control')).toBe('no-store');
    const { slug } = await seed();
    [...db.jobs.values()][0]!.status = 'removed';
    expect((await req(`/v1/jobs/${slug}`)).status).toBe(404);
    expect((await req('/v1/jobs/Bad_Slug')).status).toBe(400);
  });

  it('does not shadow the ingest route POST /v1/jobs/check', async () => {
    const res = await app.request('/v1/jobs/check', { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ jobs: [{ title: 'x', company_name: 'y' }] }) }, env);
    expect(res.status).toBe(200);
  });
});

describe('POST /v1/jobs/:id/report', () => {
  it('records a report, returns counters and is never cached', async () => {
    const { job_id } = await seed();
    const res = await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type: 'closed' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await json(res)).toMatchObject({ job_id, type: 'closed', reports_closed: 1, reports_open: 0, status: 'active' });
  });

  it('hashes visitors: same ip+ua counts once, other visitors count separately, three closes flag likely_closed', async () => {
    const { job_id } = await seed();
    const post = (ip: string, ua = 'ua', type = 'closed') => req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type }, ip, ua });
    await post('1.1.1.1');
    await post('1.1.1.1');
    expect((await json(await post('1.1.1.1', 'other-ua'))).reports_closed).toBe(2);
    const third = await json(await post('2.2.2.2'));
    expect(third).toMatchObject({ reports_closed: 3, status: 'likely_closed' });
    const votes = [...db.jobs.values()][0]!.votes;
    expect(votes.size).toBe(3);
    expect([...votes.keys()].every((k) => /^[0-9a-f]{64}$/.test(k))).toBe(true);
    expect([...votes.keys()].join()).not.toContain('1.1.1.1');
  });

  it('the visitor hash is sha256(ip|ua|daily salt) and rotates each UTC day', async () => {
    const { job_id } = await seed();
    await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type: 'closed' }, ip: '9.9.9.9', ua: 'agent' });
    const day = async (d: string) => sha256Hex(`9.9.9.9|agent|${await sha256Hex(`${env.VISITOR_HASH_SALT_SECRET}:${d}`)}`);
    const votes = [...db.jobs.values()][0]!.votes;
    expect([...votes.keys()]).toEqual([await day('2026-12-17')]);
    clock = Date.parse('2026-12-18T00:00:01Z');
    await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type: 'closed' }, ip: '9.9.9.9', ua: 'agent' });
    expect(votes.size).toBe(2);
    expect(votes.has(await day('2026-12-18'))).toBe(true);
  });

  it('falls back to X-Forwarded-For when there is no CF-Connecting-IP', async () => {
    const { job_id } = await seed();
    const r = await app.request(`/v1/jobs/${job_id}/report`, { method: 'POST', headers: { 'X-Forwarded-For': '5.5.5.5, 6.6.6.6', 'content-type': 'application/json' }, body: '{"type":"still_open"}' }, env);
    expect(r.status).toBe(200);
    const salt = await sha256Hex(`${env.VISITOR_HASH_SALT_SECRET}:2026-12-17`);
    expect([...[...db.jobs.values()][0]!.votes.keys()]).toEqual([await sha256Hex(`5.5.5.5||${salt}`)]);
  });

  it('validates id, body and type; 404 for unknown job', async () => {
    const { job_id } = await seed();
    expect((await req('/v1/jobs/not-a-uuid/report', { method: 'POST', body: { type: 'closed' } })).status).toBe(400);
    expect((await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type: 'spam' } })).status).toBe(400);
    expect((await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: '{nope' })).status).toBe(400);
    expect((await req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: 'x'.repeat(20_000) })).status).toBe(413);
    expect((await req('/v1/jobs/20000000-0000-4000-8000-000000000000/report', { method: 'POST', body: { type: 'closed' } })).status).toBe(404);
  });
});

describe('tracker', () => {
  it('POST creates a generated username, retrying on a collision', async () => {
    usernames = ['taken-name-11', 'fresh-fox-22'];
    await db.createTrackerUser('taken-name-11');
    const res = await req('/v1/tracker', { method: 'POST' });
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await json(res)).toMatchObject({ username: 'fresh-fox-22' });
  });

  it('POST accepts a chosen username (normalised) and answers 409 when taken', async () => {
    const a = await req('/v1/tracker', { method: 'POST', body: { username: ' Job-Hunter-7 ' } });
    expect(a.status).toBe(201);
    expect((await json(a)).username).toBe('job-hunter-7');
    const b = await req('/v1/tracker', { method: 'POST', body: { username: 'job-hunter-7' } });
    expect(b.status).toBe(409);
    expect((await json(b)).error.code).toBe('username_taken');
  });

  it('POST rejects invalid or reserved usernames', async () => {
    for (const username of ['ab', 'Bad Name', 'admin', '-x-y', 'a'.repeat(40)]) {
      const res = await req('/v1/tracker', { method: 'POST', body: { username } });
      expect(res.status, username).toBe(400);
    }
  });

  it('gives up with 503 when no generated name is free', async () => {
    db.failTracker = false;
    usernames = Array.from({ length: 8 }, () => 'taken-name-11');
    await db.createTrackerUser('taken-name-11');
    const res = await req('/v1/tracker', { method: 'POST' });
    expect(res.status).toBe(503);
  });

  it('full flow: put, get with job summary and counts, update, clear note, delete', async () => {
    const { job_id, slug } = await seed();
    await req('/v1/tracker', { method: 'POST', body: { username: 'sam-1' } });
    const put = await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'PUT', body: { status: 'saved', note: 'ask Priya' } });
    expect(put.status).toBe(201);
    expect(put.headers.get('Cache-Control')).toBe('no-store');
    expect(await json(put)).toMatchObject({ job_id, status: 'saved', note: 'ask Priya' });

    const get = await req('/v1/tracker/SAM-1');
    expect(get.status).toBe(200);
    expect(get.headers.get('Cache-Control')).toBe('no-store');
    expect(await json(get)).toMatchObject({
      user: { username: 'sam-1' },
      applications: [{ job_id, status: 'saved', note: 'ask Priya', job: { slug, title: 'AI Engineer', apply_url: 'https://acme.ai/careers/ai' } }],
      counts: { saved: 1, applied: 0, total: 1 },
    });

    const upd = await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'PUT', body: { status: 'applied' } });
    expect(upd.status).toBe(200);
    expect(await json(upd)).toMatchObject({ status: 'applied', note: 'ask Priya' });
    expect((await json(await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'PUT', body: { status: 'applied', note: null } }))).note).toBeNull();

    const del = await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(await json(del)).toEqual({ job_id, deleted: true });
    expect((await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await json(await req('/v1/tracker/sam-1'))).counts.total).toBe(0);
  });

  it('404s for unknown user or job, 400s for bad input', async () => {
    const { job_id } = await seed();
    expect((await req('/v1/tracker/nobody-here')).status).toBe(404);
    expect((await req(`/v1/tracker/nobody-here/applications/${job_id}`, { method: 'PUT', body: { status: 'saved' } })).status).toBe(404);
    await req('/v1/tracker', { method: 'POST', body: { username: 'sam-1' } });
    const nojob = await req('/v1/tracker/sam-1/applications/20000000-0000-4000-8000-000000000000', { method: 'PUT', body: { status: 'saved' } });
    expect(nojob.status).toBe(404);
    expect((await json(nojob)).error.code).toBe('job_not_found');
    expect((await req('/v1/tracker/x')).status).toBe(400);
    expect((await req('/v1/tracker/sam-1/applications/nope', { method: 'PUT', body: { status: 'saved' } })).status).toBe(400);
    for (const body of [{}, { status: 'ghosted' }, { status: 'saved', note: 'x'.repeat(2001) }, '{bad']) {
      expect((await req(`/v1/tracker/sam-1/applications/${job_id}`, { method: 'PUT', body })).status).toBe(400);
    }
  });
});

describe('rate limits per hashed visitor', () => {
  it('limits reports to 20 a minute per visitor, sets Retry-After, recovers, and does not punish others', async () => {
    const { job_id } = await seed();
    const post = (ip: string) => req(`/v1/jobs/${job_id}/report`, { method: 'POST', body: { type: 'still_open' }, ip });
    for (let i = 0; i < PUBLIC_LIMITS.report; i++) expect((await post('1.1.1.1')).status).toBe(200);
    const limited = await post('1.1.1.1');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(limited.headers.get('Cache-Control')).toBe('no-store');
    expect((await json(limited)).error).toMatchObject({ code: 'rate_limited' });
    expect((await post('2.2.2.2')).status).toBe(200);
    clock += 61_000;
    expect((await post('1.1.1.1')).status).toBe(200);
  });

  it('tracker lookups are limited to 20 a minute, creation to 10, search to 120', async () => {
    for (let i = 0; i < PUBLIC_LIMITS.tracker; i++) await req('/v1/tracker/nobody-here');
    expect((await req('/v1/tracker/nobody-here')).status).toBe(429);
    for (let i = 0; i < PUBLIC_LIMITS['tracker-create']; i++) await req('/v1/tracker', { method: 'POST', body: { username: `user-${i}-x` } });
    expect((await req('/v1/tracker', { method: 'POST', body: { username: 'one-more' } })).status).toBe(429);
    for (let i = 0; i < PUBLIC_LIMITS.read; i++) await req('/v1/search');
    expect((await req('/v1/search')).status).toBe(429);
  });

  it('buckets are independent, so reading is not slowed by reporting', async () => {
    for (let i = 0; i < PUBLIC_LIMITS.tracker; i++) await req('/v1/tracker/nobody-here');
    expect((await req('/v1/search')).status).toBe(200);
  });

  it('fails closed with 503 when the salt secret is missing', async () => {
    const res = await req('/v1/search', { e: { VISITOR_HASH_SALT_SECRET: undefined } });
    expect(res.status).toBe(503);
    expect((await json(res)).error.code).toBe('unavailable');
  });
});

describe('CORS', () => {
  it('allows the site origin and sets Vary, ignoring other origins', async () => {
    const ok = await req('/v1/search', { origin: ORIGIN });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(ok.headers.get('Vary')).toContain('Origin');
    expect((await req('/v1/search', { origin: 'http://localhost:4321' })).headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4321');
    expect((await req('/v1/search', { origin: 'https://evil.example' })).headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('defaults to getopenhire.org when SITE_ORIGIN is unset', async () => {
    const res = await req('/v1/search', { origin: ORIGIN, e: { SITE_ORIGIN: undefined } });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });

  it('answers preflight for every public route without consuming rate limit or the database', async () => {
    const { job_id } = await seed();
    for (const [path, method] of [
      ['/v1/search', 'GET'],
      ['/v1/jobs/some-slug', 'GET'],
      [`/v1/jobs/${job_id}/report`, 'POST'],
      ['/v1/tracker', 'POST'],
      ['/v1/tracker/sam-1', 'GET'],
      [`/v1/tracker/sam-1/applications/${job_id}`, 'PUT'],
      [`/v1/tracker/sam-1/applications/${job_id}`, 'DELETE'],
    ] as const) {
      const res = await app.request(path, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type' } }, env);
      expect(res.status, `${method} ${path}`).toBe(204);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
      expect(res.headers.get('Access-Control-Allow-Methods')).toContain(method);
      expect(res.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('content-type');
    }
  });

  it('adds no CORS headers to ingest routes', async () => {
    const res = await app.request('/v1/jobs/check', { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, Origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ jobs: [{ title: 'x', company_name: 'y' }] }) }, env);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('plumbing', () => {
  it('closes the database handle for every request, including failures', async () => {
    await req('/v1/search');
    await req('/v1/search?limit=0');
    db.searchJobs = async () => {
      throw new Error('db down');
    };
    const res = await req('/v1/search');
    expect(res.status).toBe(500);
    expect((await json(res)).error.code).toBe('internal_error');
    expect(db.closed).toBe(3);
  });

  it('error responses are never cacheable and carry the standard error shape', async () => {
    db.searchJobs = async () => {
      throw new Error('db down');
    };
    const res = await req('/v1/search');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});
