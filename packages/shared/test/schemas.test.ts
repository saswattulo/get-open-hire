import { describe, expect, it } from 'vitest';
import { LIMITS, extractRows, prepareJob } from '../src/index.js';

const valid = {
  title: ' AI Engineer ',
  company_name: 'Acme AI Inc.',
  apply_url: 'https://acme.ai/careers/ai-engineer?utm_source=x',
};

describe('prepareJob', () => {
  it('accepts the minimum and fills derived fields', async () => {
    const r = await prepareJob(valid);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job.title).toBe('AI Engineer');
    expect(r.job.apply_url).toBe('https://acme.ai/careers/ai-engineer');
    expect(r.job.remote_type).toBe('unknown');
    expect(r.job.skills).toEqual([]);
    expect(r.job.dedupe_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.job.slug).toMatch(/^ai-engineer-acme-ai-[0-9a-f]{6}$/);
    expect(r.job.company_slug).toBe('acme-ai');
  });

  it('reports every missing required field', async () => {
    const r = await prepareJob({});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field).sort()).toEqual(['apply_url', 'company_name', 'title']);
  });

  it.each([
    ['apply_url', 'ftp://x.com/a'],
    ['apply_url', 'https://bit.ly/abc'],
    ['apply_url', 'javascript:alert(1)'],
    ['country_code', 'India'],
    ['remote_type', 'sometimes'],
    ['salary_min', -5],
    ['posted_at', 'yesterday'],
    ['skills', 'python'],
  ])('rejects bad %s = %j', async (field, value) => {
    const r = await prepareJob({ ...valid, [field]: value });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.some((e) => e.field.startsWith(field))).toBe(true);
  });

  it('treats blank strings and nulls as absent', async () => {
    const r = await prepareJob({ ...valid, city: '', seniority: null, description: '', salary_min: null });
    expect(r.ok).toBe(true);
  });

  it('normalises casing, dates and skills', async () => {
    const r = await prepareJob({
      ...valid,
      country_code: 'in',
      remote_type: 'Hybrid',
      skills: ['Python', 'python', 'LLM'],
      posted_at: '2026-12-10',
      salary_min: 100,
      salary_max: 200,
      salary_currency: 'inr',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job.country_code).toBe('IN');
    expect(r.job.remote_type).toBe('hybrid');
    expect(r.job.skills).toEqual(['python', 'llm']);
    expect(r.job.posted_at).toBe('2026-12-10T00:00:00.000Z');
    expect(r.job.salary_currency).toBe('INR');
  });

  it('checks salary consistency', async () => {
    const a = await prepareJob({ ...valid, salary_min: 10, salary_max: 5, salary_currency: 'USD' });
    expect(a.ok).toBe(false);
    const b = await prepareJob({ ...valid, salary_min: 10 });
    expect(b.ok).toBe(false);
  });

  it('sanitises the description and caps title and company', async () => {
    const r = await prepareJob({
      ...valid,
      title: 'x'.repeat(500),
      company_name: 'y'.repeat(500),
      description: '<p>Hi</p><script>alert(1)</script>',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job.description).toBe('<p>Hi</p>');
    expect(r.job.title.length).toBe(LIMITS.title);
    expect(r.job.company_name.length).toBe(LIMITS.company);
  });

  it('replaces an oversized raw payload with a marker', async () => {
    const r = await prepareJob({ ...valid, raw: { blob: 'z'.repeat(60 * 1024) } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.job.raw._truncated).toBe(true);
  });

  it('produces the same hash for the same job from two sources', async () => {
    const a = await prepareJob(valid);
    const b = await prepareJob({ ...valid, company_name: 'acme ai', apply_url: 'https://jobs.other.com/9', title: 'AI  Engineer!' });
    expect(a.ok && b.ok && a.job.dedupe_hash === b.job.dedupe_hash).toBe(true);
  });
});

describe('extractRows', () => {
  it('handles batch, single and invalid bodies', () => {
    expect(extractRows({ jobs: [1, 2] })).toEqual([1, 2]);
    expect(extractRows({ title: 'x' })).toEqual([{ title: 'x' }]);
    expect(extractRows({ jobs: 'no' })).toBeNull();
    expect(extractRows([1])).toBeNull();
    expect(extractRows(null)).toBeNull();
  });
});
