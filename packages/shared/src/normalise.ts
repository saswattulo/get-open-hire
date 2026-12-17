/**
 * Text normalisation used for dedupe hashing and slugs.
 * Pure functions, no runtime dependencies, safe in Workers and Node.
 */

const LEGAL_SUFFIXES = new Set([
  'inc',
  'incorporated',
  'llc',
  'llp',
  'ltd',
  'limited',
  'pvt',
  'private',
  'plc',
  'corp',
  'corporation',
  'co',
  'company',
  'gmbh',
  'pty',
]);

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normaliseText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Normalise a company name and drop trailing legal suffixes (inc, llc, ltd, pvt ltd...). */
export function normaliseCompany(name: string): string {
  const tokens = normaliseText(name).split(' ').filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1] as string)) {
    tokens.pop();
  }
  return tokens.join(' ');
}

export function normaliseTitle(title: string): string {
  return normaliseText(title);
}

/** URL-safe slug segment: normalised text joined with hyphens, ASCII only. */
export function slugify(input: string, maxLength = 60): string {
  const slug = normaliseText(input)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
  return slug.slice(0, maxLength).replace(/-+$/, '');
}

export function companySlug(companyName: string): string {
  return slugify(normaliseCompany(companyName), 80) || 'company';
}
