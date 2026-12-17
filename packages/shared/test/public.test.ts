import { describe, expect, it } from 'vitest';
import {
  ApplicationPutSchema,
  ReportInputSchema,
  SearchQuerySchema,
  SlugParamSchema,
  TrackerCreateSchema,
  UsernameSchema,
  generateUsername,
} from '../src/index.js';

describe('SearchQuerySchema', () => {
  it('applies defaults for an empty query string', () => {
    expect(SearchQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
  });

  it('trims, coerces numbers and treats blanks as absent', () => {
    const r = SearchQuerySchema.parse({ q: '  rag engineer ', location: '', remote: 'HYBRID', type: 'Full_Time', page: '3', limit: '10' });
    expect(r).toEqual({ q: 'rag engineer', remote: 'hybrid', type: 'full_time', page: 3, limit: 10 });
  });

  it('accepts remote=true as shorthand for remote', () => {
    expect(SearchQuerySchema.parse({ remote: 'true' }).remote).toBe('remote');
  });

  it('rejects unknown enums and out-of-range paging', () => {
    expect(SearchQuerySchema.safeParse({ remote: 'maybe' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ type: 'gig' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ page: '101' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ limit: '1.5' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('slug and report schemas', () => {
  it('only accepts url-safe slugs', () => {
    expect(SlugParamSchema.safeParse({ slug: 'ai-engineer-acme-ai-bengaluru-8f3a1c' }).success).toBe(true);
    expect(SlugParamSchema.safeParse({ slug: 'Bad_Slug' }).success).toBe(false);
    expect(SlugParamSchema.safeParse({ slug: '../etc' }).success).toBe(false);
  });

  it('accepts the four report types only', () => {
    for (const type of ['closed', 'still_open', 'scam', 'wrong_info']) expect(ReportInputSchema.safeParse({ type }).success).toBe(true);
    expect(ReportInputSchema.safeParse({ type: 'spam' }).success).toBe(false);
    expect(ReportInputSchema.safeParse({}).success).toBe(false);
  });
});

describe('usernames', () => {
  it('lowercases and accepts valid names', () => {
    expect(UsernameSchema.parse(' Quiet-Otter-42 ')).toBe('quiet-otter-42');
    expect(UsernameSchema.parse('abc')).toBe('abc');
  });

  it.each(['ab', 'a'.repeat(33), '-abc', 'abc-', 'a--b', 'has space', 'under_score', 'émile', 'admin', 'API'])('rejects %j', (name) => {
    expect(UsernameSchema.safeParse(name).success).toBe(false);
  });

  it('TrackerCreateSchema treats a blank username as "generate one"', () => {
    expect(TrackerCreateSchema.parse({})).toEqual({});
    expect(TrackerCreateSchema.parse({ username: '' })).toEqual({});
    expect(TrackerCreateSchema.parse({ username: 'Sam-1' })).toEqual({ username: 'sam-1' });
    expect(TrackerCreateSchema.safeParse({ username: 'x' }).success).toBe(false);
  });

  it('generated usernames always satisfy the username rules', () => {
    for (let i = 0; i < 500; i++) {
      const u = generateUsername();
      expect(UsernameSchema.safeParse(u).success).toBe(true);
      expect(u).toMatch(/^[a-z]+-[a-z]+-\d{2}$/);
    }
  });

  it('the generator is deterministic for a fixed rng', () => {
    expect(generateUsername(() => 0)).toBe('quiet-otter-10');
  });
});

describe('ApplicationPutSchema', () => {
  it('requires a valid status', () => {
    expect(ApplicationPutSchema.safeParse({}).success).toBe(false);
    expect(ApplicationPutSchema.safeParse({ status: 'ghosted' }).success).toBe(false);
    expect(ApplicationPutSchema.parse({ status: 'applied' })).toEqual({ status: 'applied' });
  });

  it('distinguishes omitted, cleared and set notes', () => {
    expect(ApplicationPutSchema.parse({ status: 'saved' }).note).toBeUndefined();
    expect(ApplicationPutSchema.parse({ status: 'saved', note: null }).note).toBeNull();
    expect(ApplicationPutSchema.parse({ status: 'saved', note: '  ' }).note).toBeNull();
    expect(ApplicationPutSchema.parse({ status: 'saved', note: ' call Mon ' }).note).toBe('call Mon');
    expect(ApplicationPutSchema.safeParse({ status: 'saved', note: 'x'.repeat(2001) }).success).toBe(false);
  });
});
