import { describe, expect, it } from 'vitest';
import { companySlug, dedupeHash, dedupeKey, jobSlug, normaliseCompany, normaliseText, sha256Hex } from '../src/index.js';

describe('normaliseText', () => {
  it('lowercases, strips punctuation and diacritics, collapses spaces', () => {
    expect(normaliseText('  Sénior   ML-Engineer (Remote)! ')).toBe('senior ml engineer remote');
  });
  it('turns & into and', () => {
    expect(normaliseText('R&D')).toBe('r and d');
  });
});

describe('normaliseCompany', () => {
  it.each([
    ['Acme AI Inc.', 'acme ai'],
    ['Acme AI, LLC', 'acme ai'],
    ['Acme Technologies Pvt. Ltd.', 'acme technologies'],
    ['ACME Private Limited', 'acme'],
    ['Acme', 'acme'],
  ])('%s -> %s', (input, expected) => {
    expect(normaliseCompany(input)).toBe(expected);
  });
  it('never strips the whole name', () => {
    expect(normaliseCompany('Inc')).toBe('inc');
    expect(normaliseCompany('Co')).toBe('co');
  });
  it('keeps suffix words in the middle', () => {
    expect(normaliseCompany('Company Of Heroes')).toBe('company of heroes');
  });
});

describe('dedupeKey / dedupeHash', () => {
  const base = { company_name: 'Acme AI Inc.', title: 'AI Engineer', city: 'Bengaluru', country_code: 'IN' };

  it('uses city, then country, then remote', () => {
    expect(dedupeKey(base)).toBe('acme ai|ai engineer|bengaluru');
    expect(dedupeKey({ ...base, city: undefined })).toBe('acme ai|ai engineer|in');
    expect(dedupeKey({ ...base, city: null, country_code: null })).toBe('acme ai|ai engineer|remote');
  });

  it('is stable across formatting differences', async () => {
    const a = await dedupeHash(base);
    const b = await dedupeHash({ company_name: 'acme ai', title: ' AI  engineer!', city: 'BENGALURU' });
    expect(a).toBe(b);
  });

  it('differs for different titles, companies or places', async () => {
    const a = await dedupeHash(base);
    expect(await dedupeHash({ ...base, title: 'Senior AI Engineer' })).not.toBe(a);
    expect(await dedupeHash({ ...base, company_name: 'Beta AI' })).not.toBe(a);
    expect(await dedupeHash({ ...base, city: 'Pune' })).not.toBe(a);
  });

  it('matches the documented sha256 of the key', async () => {
    expect(await dedupeHash(base)).toBe(await sha256Hex('acme ai|ai engineer|bengaluru'));
    // known sha256("abc")
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('slugs', () => {
  it('builds a readable slug with a hash suffix', () => {
    expect(jobSlug({ title: 'AI Engineer', company_name: 'Acme AI Inc.', city: 'Bengaluru' }, '8f3a12ffff')).toBe(
      'ai-engineer-acme-ai-bengaluru-8f3a12',
    );
  });
  it('omits city when absent and handles non-latin titles', () => {
    expect(jobSlug({ title: '工程师', company_name: 'Acme' }, 'abcdef123')).toBe('acme-abcdef');
  });
  it('companySlug falls back when nothing usable remains', () => {
    expect(companySlug('Acme Corp')).toBe('acme');
    expect(companySlug('!!!')).toBe('company');
  });
});
