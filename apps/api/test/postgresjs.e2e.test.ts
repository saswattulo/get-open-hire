import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '@getopenhire/shared';
import { createApp } from '../src/app.js';
import { openPostgresJs } from '../src/pg-db.js';
import { InMemoryRateLimiter } from '../src/ratelimit.js';

/**
 * End-to-end through the real postgres.js driver. Skipped unless TEST_DATABASE_URL
 * points at a database that already has db/migrations/0001_init.sql and 0002_functions.sql applied.
 *   TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/goh npm test -w @openhire/api
 */
const url = process.env.TEST_DATABASE_URL;
const KEY = 'goh_live_' + 'e'.repeat(32);

describe.skipIf(!url)('ingest API over postgres.js', () => {
  let admin: ReturnType<typeof postgres>;
  beforeAll(async () => {
    admin = postgres(url as string, { max: 1, onnotice: () => {} });
    await admin`truncate job_sightings, jobs, companies, sources, tracker_users cascade`;
    await admin`insert into sources (name, type, api_key_hash) values ('e2e', 'agent', ${await sha256Hex(KEY)})`;
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('creates, dedupes and expires through HTTP', async () => {
    const app = createApp({ openDb: () => openPostgresJs(url as string), rateLimiter: new InMemoryRateLimiter() });
    const post = (path: string, body?: unknown) =>
      app.request(path, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, { DATABASE_URL: url as string });
    const j = { title: 'AI Engineer', company_name: 'Acme AI Inc.', apply_url: 'https://acme.ai/j/1', skills: ['Python'], city: 'Pune' };
    const res = await post('/v1/jobs', { jobs: [j, { ...j, apply_url: 'https://other.com/2' }, { title: 'x' }] });
    const { results } = (await res.json()) as { results: Array<{ status: string; job_id?: string }> };
    expect(results.map((r) => r.status)).toEqual(['created', 'duplicate', 'rejected']);
    const check = await post('/v1/jobs/check', { jobs: [{ title: 'ai engineer', company_name: 'acme ai', city: 'pune' }] });
    expect(((await check.json()) as { results: Array<{ status: string }> }).results[0]?.status).toBe('duplicate');
    const exp = await post(`/v1/jobs/${results[0]?.job_id}/expire`);
    expect(exp.status).toBe(200);
    const rows = await admin`select status, raw, skills from jobs`;
    expect(rows[0]).toMatchObject({ status: 'expired', skills: ['python'] });
    expect(rows[0]?.raw.alt_apply_urls).toEqual(['https://other.com/2']);
    expect((await admin`select count(*)::int as n from job_sightings`)[0]?.n).toBe(2);
  });

  it('serves the public search, detail, report and tracker endpoints with real driver types', async () => {
    const env = { DATABASE_URL: url as string, VISITOR_HASH_SALT_SECRET: 'e2e-secret-0123456789' };
    const app = createApp({ openDb: () => openPostgresJs(url as string), rateLimiter: new InMemoryRateLimiter() });
    const call = (path: string, init: { method?: string; body?: unknown; ip?: string } = {}) =>
      app.request(path, {
        method: init.method ?? 'GET',
        headers: { 'CF-Connecting-IP': init.ip ?? '198.51.100.1', 'User-Agent': 'e2e', 'content-type': 'application/json' },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }, env);
    const ingest = await app.request('/v1/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jobs: [{ title: 'Python Developer', company_name: 'Zeta Labs', apply_url: 'https://zeta.example/1', city: 'Pune', skills: ['Python'], salary_min: 100, salary_max: 200, salary_currency: 'INR', salary_period: 'year', posted_at: '2026-12-10' }] }),
    }, env);
    const created = ((await ingest.json()) as { results: Array<{ job_id: string; slug: string }> }).results[0]!;

    const found = (await (await call('/v1/search?q=pyhton%20developer')).json()) as { total: number; results: Array<Record<string, unknown>> };
    expect(found.total).toBe(1);
    expect(found.results[0]).toMatchObject({ slug: created.slug, skills: ['python'], salary_min: 100, confidence: 1, posted_at: '2026-12-10T00:00:00.000Z' });
    expect((await (await call(`/v1/jobs/${created.slug}`)).json()) as object).toMatchObject({ source_count: 1, reports_closed: 0 });

    for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.3']) {
      await call(`/v1/jobs/${created.job_id}/report`, { method: 'POST', body: { type: 'closed' }, ip });
    }
    const detail = (await (await call(`/v1/jobs/${created.slug}`)).json()) as { status: string; reports_closed: number; confidence: number };
    expect(detail).toMatchObject({ status: 'likely_closed', reports_closed: 3 });
    expect(detail.confidence).toBeCloseTo(0.25);

    const user = (await (await call('/v1/tracker', { method: 'POST', body: { username: 'e2e-user-1' } })).json()) as { username: string };
    expect(user.username).toBe('e2e-user-1');
    expect((await call('/v1/tracker', { method: 'POST', body: { username: 'e2e-user-1' } })).status).toBe(409);
    expect((await call(`/v1/tracker/e2e-user-1/applications/${created.job_id}`, { method: 'PUT', body: { status: 'applied', note: 'sent cv' } })).status).toBe(201);
    const tracker = (await (await call('/v1/tracker/e2e-user-1')).json()) as { counts: Record<string, number>; applications: Array<{ note: string; job: { slug: string } }> };
    expect(tracker.counts).toMatchObject({ applied: 1, total: 1 });
    expect(tracker.applications[0]).toMatchObject({ note: 'sent cv', job: { slug: created.slug } });
    expect((await call(`/v1/tracker/e2e-user-1/applications/${created.job_id}`, { method: 'DELETE' })).status).toBe(200);
    const rows = await admin`select count(*)::int as n from job_reports`;
    expect(rows[0]?.n).toBe(3);
  });
});
