import { z } from 'zod';
import { companySlug } from './normalise.js';
import { dedupeHash, jobSlug } from './hash.js';
import { sanitiseHtml } from './sanitize.js';
import { canonicaliseUrl } from './url.js';

export const MAX_BATCH = 100;
export const LIMITS = { title: 200, company: 120, description: 20000, rawBytes: 50 * 1024 } as const;

export const REMOTE_TYPES = ['onsite', 'hybrid', 'remote', 'unknown'] as const;
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'freelance', 'temporary', 'other'] as const;
export const SENIORITIES = ['intern', 'entry', 'mid', 'senior', 'lead', 'executive', 'unknown'] as const;
export const SALARY_PERIODS = ['hour', 'day', 'month', 'year'] as const;
export const SCOPES = ['read', 'write'] as const;

/** Agents often send "" or null for "not known". Treat both as absent. */
const blankToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);
const opt = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

const trimmed = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, max));

const urlField = z.string().transform((s, ctx) => {
  const r = canonicaliseUrl(s);
  if (!r.ok) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.message });
    return z.NEVER;
  }
  return r.url;
});

const isoDate = z.string().transform((s, ctx) => {
  const t = Date.parse(s);
  if (Number.isNaN(t)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be an ISO 8601 date' });
    return z.NEVER;
  }
  return new Date(t).toISOString();
});

const enumOpt = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : blankToUndefined(v)), z.enum(values).optional());

export const JobInputSchema = z
  .object({
    title: trimmed(LIMITS.title),
    company_name: trimmed(LIMITS.company),
    apply_url: urlField,
    description: opt(z.string().transform((s) => sanitiseHtml(s, LIMITS.description) || undefined)),
    location_text: opt(trimmed(300)),
    country_code: opt(
      z
        .string()
        .trim()
        .regex(/^[A-Za-z]{2}$/, 'must be an ISO 3166-1 alpha-2 code')
        .transform((s) => s.toUpperCase()),
    ),
    city: opt(trimmed(120)),
    remote_type: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toLowerCase() : blankToUndefined(v)),
      z.enum(REMOTE_TYPES).default('unknown'),
    ),
    employment_type: enumOpt(EMPLOYMENT_TYPES),
    seniority: enumOpt(SENIORITIES),
    skills: z.preprocess(
      blankToUndefined,
      z
        .array(z.string().trim().min(1))
        .max(50)
        .transform((a) => [...new Set(a.map((s) => s.toLowerCase().slice(0, 50)))])
        .default([]),
    ),
    salary_min: opt(z.number().nonnegative().finite()),
    salary_max: opt(z.number().nonnegative().finite()),
    salary_currency: opt(
      z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/, 'must be an ISO 4217 code')
        .transform((s) => s.toUpperCase()),
    ),
    salary_period: enumOpt(SALARY_PERIODS),
    posted_at: opt(isoDate),
    valid_through: opt(isoDate),
    source_url: opt(urlField),
    raw: z.preprocess(blankToUndefined, z.record(z.string(), z.unknown()).default({})),
  })
  .superRefine((j, ctx) => {
    if (j.salary_min !== undefined && j.salary_max !== undefined && j.salary_min > j.salary_max) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['salary_max'], message: 'must be >= salary_min' });
    }
    if ((j.salary_min !== undefined || j.salary_max !== undefined) && !j.salary_currency) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['salary_currency'], message: 'required when a salary is given' });
    }
  })
  .transform((j) => {
    const bytes = new TextEncoder().encode(JSON.stringify(j.raw)).length;
    if (bytes > LIMITS.rawBytes) return { ...j, raw: { _truncated: true, _original_bytes: bytes } as Record<string, unknown> };
    return j;
  });

export type JobInput = z.infer<typeof JobInputSchema>;

/** A validated job plus the derived fields the database needs. */
export interface PreparedJob extends JobInput {
  dedupe_hash: string;
  slug: string;
  company_slug: string;
}

export interface FieldError {
  field: string;
  message: string;
}

export type PrepareResult = { ok: true; job: PreparedJob } | { ok: false; errors: FieldError[] };

export function toFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((i) => ({ field: i.path.join('.') || '(root)', message: i.message }));
}

/** Validate, normalise and hash one job. Never throws on bad input. */
export async function prepareJob(input: unknown): Promise<PrepareResult> {
  const parsed = JobInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: toFieldErrors(parsed.error) };
  const j = parsed.data;
  const hash = await dedupeHash(j);
  return {
    ok: true,
    job: { ...j, dedupe_hash: hash, slug: jobSlug(j, hash), company_slug: companySlug(j.company_name) },
  };
}

export const CheckInputSchema = z.object({
  title: trimmed(LIMITS.title),
  company_name: trimmed(LIMITS.company),
  city: opt(trimmed(120)),
  country_code: opt(
    z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .transform((s) => s.toUpperCase()),
  ),
});
export type CheckInput = z.infer<typeof CheckInputSchema>;

/**
 * Accepts either {"jobs":[...]} or a single bare job object.
 * Returns null when the body is neither.
 */
export function extractRows(body: unknown): unknown[] | null {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const jobs = (body as { jobs?: unknown }).jobs;
    if (Array.isArray(jobs)) return jobs;
    if (jobs === undefined && 'title' in body) return [body];
  }
  return null;
}

export const ExpireParamsSchema = z.object({ id: z.string().uuid() });
