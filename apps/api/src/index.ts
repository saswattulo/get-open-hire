import { createApp } from './app.js';
import type { Env } from './app.js';
import { openPostgresJs } from './pg-db.js';
import { InMemoryRateLimiter } from './ratelimit.js';

const app = createApp({
  openDb: (env: Env) => openPostgresJs(env.DATABASE_URL),
  rateLimiter: new InMemoryRateLimiter(),
});

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;
