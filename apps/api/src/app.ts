import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import {
  CheckInputSchema,
  ExpireParamsSchema,
  MAX_BATCH,
  dedupeHash,
  extractRows,
  prepareJob,
  sha256Hex,
  toFieldErrors,
} from '@getopenhire/shared';
import type { FieldError } from '@getopenhire/shared';
import type { Db, DbHandle, SourceRow } from './db.js';
import { errorBody } from './http.js';
import { createPublicRoutes } from './public.js';
import type { RateLimiter } from './ratelimit.js';

export interface Env {
  DATABASE_URL: string;
  /** Secret for the daily visitor hash used by public rate limits and crowd reports. */
  VISITOR_HASH_SALT_SECRET?: string;
  /** Comma-separated origins allowed by CORS on the public endpoints. Defaults to getopenhire.org. */
  SITE_ORIGIN?: string;
}

export interface AppDeps {
  openDb(env: Env): DbHandle;
  rateLimiter: RateLimiter;
  now?: () => number;
  /** Test hook: username generator for POST /v1/tracker. */
  generateUsername?: () => string;
}

type Vars = { db: Db; source: SourceRow };
type AppContext = Context<{ Bindings: Env; Variables: Vars }>;

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const KEY_PATTERN = /^goh_live_[A-Za-z0-9_-]{20,64}$/;
const LAST_USED_REFRESH_MS = 5 * 60_000;

async function readJson(c: AppContext): Promise<{ ok: true; body: unknown } | { ok: false; res: Response }> {
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, res: c.json(errorBody('payload_too_large', 'body exceeds 8 MB'), 413) };
  }
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, res: c.json(errorBody('invalid_json', 'body is not valid JSON'), 400) };
  }
}

function requireScope(...allowed: string[]): MiddlewareHandler<{ Bindings: Env; Variables: Vars }> {
  return async (c, next) => {
    const source = c.get('source');
    if (!allowed.some((s) => source.scopes.includes(s))) {
      return c.json(errorBody('forbidden', `key lacks required scope (${allowed.join(' or ')})`), 403);
    }
    await next();
  };
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();

  app.get('/', (c) => c.json({ name: 'get-open-hire-api', version: 'v1' }));
  app.get('/healthz', (c) => c.json({ ok: true }));

  // Public, unauthenticated endpoints. Registered before the auth middleware so they never see it.
  app.route('/', createPublicRoutes(deps));

  // Auth + rate limit for everything else under /v1.
  app.use('/v1/*', async (c, next) => {
    const header = c.req.header('Authorization') ?? '';
    const m = /^Bearer\s+(\S+)$/i.exec(header);
    if (!m || !KEY_PATTERN.test(m[1] as string)) {
      return c.json(errorBody('unauthorized', 'missing or malformed Bearer API key'), 401, {
        'WWW-Authenticate': 'Bearer',
      });
    }
    const keyHash = await sha256Hex(m[1] as string);
    const handle = deps.openDb(c.env);
    try {
      const source = await handle.db.findSourceByKeyHash(keyHash);
      if (!source) {
        return c.json(errorBody('unauthorized', 'unknown API key'), 401, { 'WWW-Authenticate': 'Bearer' });
      }
      if (!source.active) {
        return c.json(errorBody('forbidden', 'source is inactive'), 403);
      }
      const rl = deps.rateLimiter.hit(source.id, source.rate_limit_per_min, now());
      if (!rl.ok) {
        return c.json(errorBody('rate_limited', 'too many requests', { retry_after_seconds: rl.retryAfterSec }), 429, {
          'Retry-After': String(rl.retryAfterSec),
        });
      }
      const last = source.last_used_at ? Date.parse(source.last_used_at) : 0;
      if (now() - last > LAST_USED_REFRESH_MS) await handle.db.touchSource(source.id);
      c.set('db', handle.db);
      c.set('source', source);
      await next();
    } finally {
      try {
        c.executionCtx.waitUntil(handle.close());
      } catch {
        await handle.close(); // no execution context (tests, local scripts)
      }
    }
  });

  // POST /v1/jobs: batch ingest, per-row results.
  app.post('/v1/jobs', requireScope('write'), async (c) => {
    const parsed = await readJson(c);
    if (!parsed.ok) return parsed.res;
    const rows = extractRows(parsed.body);
    if (!rows) {
      return c.json(errorBody('invalid_body', 'expected {"jobs":[...]} or a single job object'), 400);
    }
    if (rows.length === 0) return c.json(errorBody('invalid_body', 'jobs must not be empty'), 400);
    if (rows.length > MAX_BATCH) {
      return c.json(errorBody('batch_too_large', `max ${MAX_BATCH} jobs per request`), 413);
    }
    const db = c.get('db');
    const source = c.get('source');
    const results: unknown[] = [];
    // Sequential on purpose: later rows in a batch see earlier ones, so in-batch duplicates are caught.
    for (let index = 0; index < rows.length; index++) {
      const prepared = await prepareJob(rows[index]);
      if (!prepared.ok) {
        results.push({ index, status: 'rejected', errors: prepared.errors });
        continue;
      }
      try {
        const r = await db.upsertJob(prepared.job, source.id);
        results.push({ index, status: r.status, job_id: r.job_id, slug: r.slug });
      } catch (err) {
        console.error('upsertJob failed', err instanceof Error ? err.message : 'unknown');
        const errors: FieldError[] = [{ field: '(row)', message: 'temporary storage error, retry this row' }];
        results.push({ index, status: 'rejected', retryable: true, errors });
      }
    }
    return c.json({ results });
  });

  // POST /v1/jobs/check: what would be a duplicate, no writes.
  app.post('/v1/jobs/check', requireScope('write', 'read'), async (c) => {
    const parsed = await readJson(c);
    if (!parsed.ok) return parsed.res;
    const rows = extractRows(parsed.body);
    if (!rows) return c.json(errorBody('invalid_body', 'expected {"jobs":[...]}'), 400);
    if (rows.length === 0) return c.json(errorBody('invalid_body', 'jobs must not be empty'), 400);
    if (rows.length > MAX_BATCH) {
      return c.json(errorBody('batch_too_large', `max ${MAX_BATCH} jobs per request`), 413);
    }
    const hashes: Array<string | null> = [];
    const errorsByIndex = new Map<number, FieldError[]>();
    for (let i = 0; i < rows.length; i++) {
      const r = CheckInputSchema.safeParse(rows[i]);
      if (!r.success) {
        errorsByIndex.set(i, toFieldErrors(r.error));
        hashes.push(null);
      } else {
        hashes.push(await dedupeHash(r.data));
      }
    }
    const found = await c.get('db').findByHashes(hashes.filter((h): h is string => h !== null));
    const results = hashes.map((h, index) => {
      if (h === null) return { index, status: 'rejected', errors: errorsByIndex.get(index) };
      const hit = found.get(h);
      return hit ? { index, status: 'duplicate', job_id: hit.job_id, slug: hit.slug } : { index, status: 'new' };
    });
    return c.json({ results });
  });

  // POST /v1/jobs/:id/expire
  app.post('/v1/jobs/:id/expire', requireScope('write'), async (c) => {
    const p = ExpireParamsSchema.safeParse({ id: c.req.param('id') });
    if (!p.success) return c.json(errorBody('invalid_id', 'job id must be a UUID'), 400);
    const source = c.get('source');
    const r = await c.get('db').expireJob(p.data.id, { id: source.id, name: source.name });
    if (r.outcome === 'not_found') return c.json(errorBody('not_found', 'job not found'), 404);
    if (r.outcome === 'removed') {
      return c.json(errorBody('conflict', 'job was removed and cannot be expired'), 409);
    }
    return c.json({ job_id: r.job.job_id, slug: r.job.slug, status: 'expired' });
  });

  app.notFound((c) => c.json(errorBody('not_found', 'no such route'), 404));
  app.onError((err, c) => {
    console.error('unhandled error', err instanceof Error ? err.message : 'unknown');
    return c.json(errorBody('internal_error', 'unexpected server error'), 500);
  });

  return app;
}
