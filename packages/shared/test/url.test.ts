import { describe, expect, it } from 'vitest';
import { canonicaliseUrl } from '../src/index.js';

const ok = (u: string) => {
  const r = canonicaliseUrl(u);
  if (!r.ok) throw new Error(r.message);
  return r.url;
};

describe('canonicaliseUrl', () => {
  it('strips utm_*, ref and fbclid but keeps real params', () => {
    expect(ok('https://acme.ai/jobs/1?utm_source=x&gh_jid=42&ref=tw&fbclid=abc&utm_campaign=y')).toBe(
      'https://acme.ai/jobs/1?gh_jid=42',
    );
  });
  it('lowercases host, drops fragment, default port and credentials', () => {
    expect(ok('HTTPS://User:pw@Careers.ACME.ai:443/Jobs/1#apply')).toBe('https://careers.acme.ai/Jobs/1');
  });
  it('sorts remaining params for stability', () => {
    expect(ok('https://a.com/x?b=2&a=1')).toBe('https://a.com/x?a=1&b=2');
  });
  it('drops the bare trailing slash on the root', () => {
    expect(ok('https://acme.ai/?utm_source=x')).toBe('https://acme.ai');
  });
  it('accepts http', () => {
    expect(ok('http://acme.ai/j')).toBe('http://acme.ai/j');
  });
  it.each(['javascript:alert(1)', 'ftp://acme.ai/x', 'not a url', '', 'https://localhost/x', 'https://10.0.0.1/x', 'https://intranet/x', 'https://[::1]/x'])(
    'rejects %s',
    (u) => {
      expect(canonicaliseUrl(u).ok).toBe(false);
    },
  );
  it('rejects shorteners incl. subdomains', () => {
    expect(canonicaliseUrl('https://bit.ly/abc').ok).toBe(false);
    expect(canonicaliseUrl('https://www.bit.ly/abc').ok).toBe(false);
    expect(canonicaliseUrl('https://notbit.ly.example.com/abc').ok).toBe(true);
  });
});
