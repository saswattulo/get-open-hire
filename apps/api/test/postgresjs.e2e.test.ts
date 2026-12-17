import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '@getopenhire/shared';
import { createApp } from '../src/app.js';
import { openPostgresJs } from '../src/pg-db.js';
import { InMemoryRateLimiter } from '../src/ratelimit.js';

/**
 * End-to-end through the real postgres.js driver. Skipped unless TEST_DATABASE_URL
 * points at a database that already has db/migrations/0001_init.sql applied.
 *   TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/goh npm test -w @openhire/api
 */
const url = process.env.TEST_DATABASE_URL;
const KEY = 'goh_live_' + 'e'.repeat(32);

describe.skipIf(!url)('ingest API over postgres.js', () => {
  let admin: ReturnType<typeof postgres>;
  beforeAll(async () => {
    admin = postgres(url as string, { max: 1, onnotice: () => {} });
    await admin`truncate job_sightings, jobs, companies, sources cascade`;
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
});
