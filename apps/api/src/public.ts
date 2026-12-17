import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Context, MiddlewareHandler } from 'hono';
import type { ZodError } from 'zod';
import {
  ApplicationParamsSchema,
  ApplicationPutSchema,
  JobIdParamSchema,
  ReportInputSchema,
  SearchQuerySchema,
  SlugParamSchema,
  TrackerCreateSchema,
  TrackerUserParamSchema,
  generateUsername,
  sha256Hex,
  toFieldErrors,
} from '@getopenhire/shared';
import type { SearchResponse } from '@getopenhire/shared';
import type { AppDeps, Env } from './app.js';
import type { Db } from './db.js';
import { errorBody, readJsonBody } from './http.js';

/**
 * Public, unauthenticated endpoints for the frontend: search, job detail, crowd reports and the
 * no-login tracker. Contract: docs/api-public.md. Rate limited per hashed visitor (ADR-0019).
 */

/** Requests per minute per visitor, per bucket. Reads are generous, anything that writes or looks up a tracker is not. */
export const PUBLIC_LIMITS = { read: 120, report: 20, tracker: 20, 'tracker-create': 10 } as const;
type Bucket = keyof typeof PUBLIC_LIMITS;

export const CACHE_EDGE = 'public, s-maxage=300';
export const CACHE_NONE = 'no-store';
const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_ORIGINS = ['https://getopenhire.org', 'https://www.getopenhire.org'];
const GENERATE_ATTEMPTS = 8;

type Vars = { db: Db; visitor: string };
type PubEnv = { Bindings: Env; Variables: Vars };
type PubContext = Context<PubEnv>;

export function allowedOrigins(env: Env): string[] {
  const list = (env.SITE_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ORIGINS;
}

export function createPublicRoutes(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const makeUsername = deps.generateUsername ?? (() => generateUsername());
  const pub = new Hono<PubEnv>();
  const salts = new Map<string, string>();

  /** sha256(ip + user agent + daily salt). The raw IP and user agent are never stored or logged. */
  async function visitorHash(c: PubContext, secret: string): Promise<string> {
    const day = new Date(now()).toISOString().slice(0, 10);
    let salt = salts.get(day);
    if (!salt) {
      salt = await sha256Hex(`${secret}:${day}`);
      if (salts.size > 3) salts.clear();
      salts.set(day, salt);
    }
    const ip = c.req.header('CF-Connecting-IP') ?? c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ?? 'unknown';
    const ua = c.req.header('User-Agent') ?? '';
    return sha256Hex(`${ip}|${ua}|${salt}`);
  }

  const corsMw = cors({
    origin: (origin, c) => (allowedOrigins(c.env as Env).includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    exposeHeaders: ['Retry-After'],
    maxAge: 86400,
  });

  /** Rate limit per visitor hash, open the database, and set Cache-Control from the final status. */
  const guard =
    (bucket: Bucket, edgeCache: boolean): MiddlewareHandler<PubEnv> =>
    async (c, next) => {
      const secret = c.env.VISITOR_HASH_SALT_SECRET;
      if (!secret) {
        console.error('VISITOR_HASH_SALT_SECRET is not set');
        return c.json(errorBody('unavailable', 'service is not configured'), 503, { 'Cache-Control': CACHE_NONE });
      }
      const visitor = await visitorHash(c, secret);
      const rl = deps.rateLimiter.hit(`pub:${bucket}:${visitor}`, PUBLIC_LIMITS[bucket], now());
      if (!rl.ok) {
        return c.json(errorBody('rate_limited', 'too many requests', { retry_after_seconds: rl.retryAfterSec }), 429, {
          'Retry-After': String(rl.retryAfterSec),
          'Cache-Control': CACHE_NONE,
        });
      }
      const handle = deps.openDb(c.env);
      c.set('db', handle.db);
      c.set('visitor', visitor);
      try {
        await next();
      } finally {
        try {
          c.executionCtx.waitUntil(handle.close());
        } catch {
          await handle.close(); // no execution context (tests, local scripts)
        }
      }
      // Only successful reads are cacheable; errors and every write are never stored.
      c.res.headers.set('Cache-Control', edgeCache && c.res.status === 200 ? CACHE_EDGE : CACHE_NONE);
    };

  const badInput = (c: PubContext, code: string, error: ZodError) =>
    c.json(errorBody(code, 'invalid input', { errors: toFieldErrors(error) }), 400);

  // GET /v1/search
  pub.on(['GET', 'OPTIONS'], '/v1/search', corsMw, guard('read', true), async (c) => {
    const parsed = SearchQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return badInput(c, 'invalid_query', parsed.error);
    const query = parsed.data;
    const r = await c.get('db').searchJobs(query);
    const body: SearchResponse = {
      results: r.hits,
      total: r.total,
      page: query.page,
      limit: query.limit,
      total_pages: Math.ceil(r.total / query.limit),
      has_more: query.page * query.limit < r.total,
      facets: r.facets,
    };
    return c.json(body);
  });

  // GET /v1/jobs/:slug
  pub.on(['GET', 'OPTIONS'], '/v1/jobs/:slug', corsMw, guard('read', true), async (c) => {
    const p = SlugParamSchema.safeParse({ slug: c.req.param('slug') });
    if (!p.success) return c.json(errorBody('invalid_slug', 'not a valid job slug'), 400);
    const job = await c.get('db').getJobBySlug(p.data.slug);
    if (!job) return c.json(errorBody('not_found', 'job not found'), 404);
    return c.json(job);
  });

  // POST /v1/jobs/:id/report
  pub.on(['POST', 'OPTIONS'], '/v1/jobs/:id/report', corsMw, guard('report', false), async (c) => {
    const p = JobIdParamSchema.safeParse({ id: c.req.param('id') });
    if (!p.success) return c.json(errorBody('invalid_id', 'job id must be a UUID'), 400);
    const body = await readJsonBody(c, MAX_BODY_BYTES);
    if (!body.ok) return body.res;
    const input = ReportInputSchema.safeParse(body.body);
    if (!input.success) return badInput(c, 'invalid_body', input.error);
    const counters = await c.get('db').applyReport(p.data.id, c.get('visitor'), input.data.type);
    if (!counters) return c.json(errorBody('not_found', 'job not found'), 404);
    return c.json({ job_id: p.data.id, type: input.data.type, ...counters });
  });

  // POST /v1/tracker
  pub.on(['POST', 'OPTIONS'], '/v1/tracker', corsMw, guard('tracker-create', false), async (c) => {
    const body = await readJsonBody(c, MAX_BODY_BYTES, { allowEmpty: true });
    if (!body.ok) return body.res;
    const input = TrackerCreateSchema.safeParse(body.body ?? {});
    if (!input.success) return badInput(c, 'invalid_username', input.error);
    const db = c.get('db');
    if (input.data.username) {
      const created = await db.createTrackerUser(input.data.username);
      if (!created) return c.json(errorBody('username_taken', 'that username is already taken'), 409);
      return c.json(created, 201);
    }
    for (let i = 0; i < GENERATE_ATTEMPTS; i++) {
      const created = await db.createTrackerUser(makeUsername());
      if (created) return c.json(created, 201);
    }
    return c.json(errorBody('unavailable', 'could not generate a free username, try again'), 503);
  });

  // GET /v1/tracker/:username
  pub.on(['GET', 'OPTIONS'], '/v1/tracker/:username', corsMw, guard('tracker', false), async (c) => {
    const p = TrackerUserParamSchema.safeParse({ username: c.req.param('username') });
    if (!p.success) return badInput(c, 'invalid_username', p.error);
    const view = await c.get('db').getTracker(p.data.username);
    if (!view) return c.json(errorBody('not_found', 'tracker user not found'), 404);
    return c.json(view);
  });

  // PUT and DELETE /v1/tracker/:username/applications/:job_id
  pub.on(['PUT', 'DELETE', 'OPTIONS'], '/v1/tracker/:username/applications/:job_id', corsMw, guard('tracker', false), async (c) => {
    const p = ApplicationParamsSchema.safeParse({ username: c.req.param('username'), job_id: c.req.param('job_id') });
    if (!p.success) return badInput(c, 'invalid_params', p.error);
    const db = c.get('db');
    if (c.req.method === 'DELETE') {
      const deleted = await db.deleteApplication(p.data.username, p.data.job_id);
      if (!deleted) return c.json(errorBody('not_found', 'application not found'), 404);
      return c.json({ job_id: p.data.job_id, deleted: true });
    }
    const body = await readJsonBody(c, MAX_BODY_BYTES);
    if (!body.ok) return body.res;
    const input = ApplicationPutSchema.safeParse(body.body);
    if (!input.success) return badInput(c, 'invalid_body', input.error);
    const r = await db.putApplication(p.data.username, p.data.job_id, input.data);
    if (r.outcome === 'user_not_found') return c.json(errorBody('not_found', 'tracker user not found'), 404);
    if (r.outcome === 'job_not_found') return c.json(errorBody('job_not_found', 'job not found'), 404);
    return c.json(r.application, r.outcome === 'created' ? 201 : 200);
  });

  return pub;
}
