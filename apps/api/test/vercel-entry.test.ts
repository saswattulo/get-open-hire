import { describe, expect, it } from 'vitest';
import app from '../src/vercel.js';

describe('Vercel entry', () => {
  it('serves the API under /api', async () => {
    const res = await app.request('/api/healthz');
    expect(res.status).toBe(200);
  });

  it('keeps ingest auth on /api/v1/*', async () => {
    const res = await app.request('/api/v1/jobs', { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
  });

  it('does not serve the API at the bare /v1 path', async () => {
    const res = await app.request('/v1/jobs', { method: 'POST', body: '{}' });
    expect(res.status).toBe(404);
  });

  it('fills env from process.env', async () => {
    process.env.SITE_ORIGIN = 'https://example.test';
    const res = await app.request('/api/v1/search?q=x', {
      headers: { Origin: 'https://example.test' },
    });
    // Public route reached (not 401); CORS allows the origin taken from process.env.
    expect(res.status).not.toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://example.test');
  });
});
