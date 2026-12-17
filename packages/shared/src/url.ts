/** URL canonicalisation and blocklist for apply and source URLs. */

const TRACKING_PARAMS = new Set(['ref', 'fbclid', 'gclid', 'mc_cid', 'mc_eid']);

/** Known URL shorteners. Scam domains are added here as they are reported. */
export const BLOCKED_HOSTS: readonly string[] = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'rebrand.ly',
  'shorturl.at',
  'rb.gy',
  'tiny.cc',
];

function isTracking(name: string): boolean {
  const n = name.toLowerCase();
  return n.startsWith('utm_') || TRACKING_PARAMS.has(n);
}

export function isBlockedHost(host: string): boolean {
  return BLOCKED_HOSTS.some((b) => host === b || host.endsWith(`.${b}`));
}

function isIpOrLocal(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':') // IPv6 literal
  );
}

export type CanonicalUrlResult = { ok: true; url: string } | { ok: false; message: string };

/**
 * Parse and canonicalise an http(s) URL:
 * lowercase host, no default port, no fragment, no credentials,
 * tracking params (utm_*, ref, fbclid...) removed, remaining params sorted.
 * Rejects non-http(s), IP/localhost hosts and blocklisted shorteners.
 */
export function canonicaliseUrl(input: string): CanonicalUrlResult {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return { ok: false, message: 'must be a valid http(s) url' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return { ok: false, message: 'must be a valid http(s) url' };
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || isIpOrLocal(host)) {
    return { ok: false, message: 'host must be a public domain name' };
  }
  if (isBlockedHost(host)) {
    return { ok: false, message: 'url shorteners and blocklisted domains are not accepted' };
  }
  u.hostname = host;
  u.username = '';
  u.password = '';
  u.hash = '';
  const kept = [...u.searchParams.entries()].filter(([k]) => !isTracking(k));
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  u.search = '';
  for (const [k, v] of kept) u.searchParams.append(k, v);
  let out = u.toString();
  if (u.pathname === '/' && !u.search) out = out.replace(/\/$/, '');
  return { ok: true, url: out };
}
