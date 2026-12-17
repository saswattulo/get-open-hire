import { Hono } from 'hono';
import { createApp } from './app.js';
import type { Env } from './app.js';
import { openPostgresJs } from './pg-db.js';
import { InMemoryRateLimiter } from './ratelimit.js';

/**
 * Vercel entry (Node runtime). The Cloudflare Worker entry stays in index.ts.
 *
 * Two differences from the Worker:
 * - Vercel gives a service the ORIGINAL request path, so with the public rewrite
 *   `/api/(.*)` the routes are served under `/api` (for example `/api/v1/jobs`).
 * - There are no Worker bindings, so `c.env` is filled from `process.env`
 *   (DATABASE_URL, VISITOR_HASH_SALT_SECRET, SITE_ORIGIN).
 */
const api = createApp({
  openDb: (env: Env) => openPostgresJs(env.DATABASE_URL),
  rateLimiter: new InMemoryRateLimiter(),
});

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  c.env = process.env as unknown as Env;
  await next();
});

app.route('/api', api);

export default app;
