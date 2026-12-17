import { normaliseCompany, normaliseText, slugify } from './normalise.js';

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface DedupeKeyInput {
  company_name: string;
  title: string;
  city?: string | null;
  country_code?: string | null;
}

/**
 * The string that is hashed: company | title | city or country or "remote".
 * See docs/schema.md "Dedupe hash".
 */
export function dedupeKey(job: DedupeKeyInput): string {
  const place = normaliseText(job.city ?? '') || normaliseText(job.country_code ?? '') || 'remote';
  return `${normaliseCompany(job.company_name)}|${normaliseText(job.title)}|${place}`;
}

export function dedupeHash(job: DedupeKeyInput): Promise<string> {
  return sha256Hex(dedupeKey(job));
}

/** Human readable, stable URL slug. The hash suffix keeps it unique. */
export function jobSlug(
  job: { title: string; company_name: string; city?: string | null },
  hash: string,
): string {
  const parts = [slugify(job.title, 60), slugify(normaliseCompany(job.company_name), 40)];
  if (job.city) parts.push(slugify(job.city, 30));
  parts.push(hash.slice(0, 6));
  return parts.filter(Boolean).join('-');
}
