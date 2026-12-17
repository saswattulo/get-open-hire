import { z } from 'zod';
import { EMPLOYMENT_TYPES } from './schemas.js';

/**
 * Schemas and response types for the public read, report and tracker endpoints
 * (docs/api-public.md). The frontend imports the response types so the contract
 * has one definition.
 */

export const REPORT_TYPES = ['closed', 'still_open', 'scam', 'wrong_info'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const APPLICATION_STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'not_a_fit'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const SEARCH_LIMITS = { defaultLimit: 20, maxLimit: 50, maxPage: 100, maxQuery: 200, maxLocation: 100 } as const;
export const NOTE_MAX = 2000;

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const intParam = (min: number, max: number, fallback: number) =>
  z.preprocess(
    blank,
    z.coerce
      .number()
      .int()
      .min(min)
      .max(max)
      .optional()
      .transform((n) => n ?? fallback),
  );

/** `remote=remote|hybrid|onsite`, or `remote=true` as a shorthand for `remote`. */
const remoteParam = z.preprocess(
  (v) => {
    const s = blank(v);
    if (typeof s !== 'string') return s;
    const t = s.trim().toLowerCase();
    return t === 'true' || t === '1' ? 'remote' : t;
  },
  z.enum(['remote', 'hybrid', 'onsite']).optional(),
);

export const SearchQuerySchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(SEARCH_LIMITS.maxQuery).optional()),
  location: z.preprocess(blank, z.string().trim().max(SEARCH_LIMITS.maxLocation).optional()),
  remote: remoteParam,
  type: z.preprocess((v) => {
    const s = blank(v);
    return typeof s === 'string' ? s.trim().toLowerCase() : s;
  }, z.enum(EMPLOYMENT_TYPES).optional()),
  page: intParam(1, SEARCH_LIMITS.maxPage, 1),
  limit: intParam(1, SEARCH_LIMITS.maxLimit, SEARCH_LIMITS.defaultLimit),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SlugParamSchema = z.object({
  slug: z
    .string()
    .max(200)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be a job slug'),
});

export const JobIdParamSchema = z.object({ id: z.string().uuid() });
export const ReportInputSchema = z.object({ type: z.enum(REPORT_TYPES) });

// --- tracker usernames ----------------------------------------------------

/** Words that would look official or collide with site routes. */
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'api', 'app', 'about', 'support', 'help', 'root', 'system', 'staff', 'moderator',
  'tracker', 'jobs', 'job', 'search', 'login', 'logout', 'signup', 'settings', 'null', 'undefined', 'openhire',
  'getopenhire', 'get-open-hire', 'www', 'mail', 'status', 'donate', 'privacy', 'terms',
]);

/**
 * Chosen usernames: 3 to 32 chars of a-z, 0-9 and single hyphens, starting and ending with
 * a letter or digit. Stricter than the database check on purpose (no `--`, no trailing hyphen).
 */
export const UsernameSchema = z
  .string()
  .trim()
  .transform((s) => s.toLowerCase())
  .pipe(
    z
      .string()
      .min(3, 'must be at least 3 characters')
      .max(32, 'must be at most 32 characters')
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lowercase letters, digits and single hyphens, not at the start or end')
      .refine((s) => !RESERVED_USERNAMES.has(s), 'this username is reserved'),
  );

export const TrackerCreateSchema = z.object({
  username: z.preprocess(blank, UsernameSchema.optional()),
});

export const TrackerUserParamSchema = z.object({ username: UsernameSchema });
export const ApplicationParamsSchema = z.object({ username: UsernameSchema, job_id: z.string().uuid() });

export const ApplicationPutSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  /** Omit to keep the current note. `null` or "" clears it. */
  note: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v.trim() === '' ? null : v.trim()))
    .refine((v) => v === undefined || v === null || v.length <= NOTE_MAX, `must be at most ${NOTE_MAX} characters`),
});
/** `note` undefined keeps the stored note, null clears it. */
export interface ApplicationPut {
  status: ApplicationStatus;
  note?: string | null;
}

// --- username generator ----------------------------------------------------

const ADJECTIVES = [
  'quiet', 'brave', 'calm', 'bright', 'swift', 'gentle', 'bold', 'clever', 'cosy', 'eager', 'fancy', 'happy',
  'jolly', 'keen', 'lively', 'lucky', 'mellow', 'merry', 'noble', 'plucky', 'proud', 'rapid', 'sunny', 'witty',
  'amber', 'azure', 'crisp', 'dusty', 'frosty', 'golden', 'hazy', 'misty', 'rusty', 'silver', 'stormy', 'velvet',
  'wild', 'young', 'zesty', 'steady', 'sleepy', 'nimble', 'humble', 'honest', 'daring', 'curious', 'breezy', 'cheerful',
] as const;

const ANIMALS = [
  'otter', 'heron', 'badger', 'falcon', 'lynx', 'panda', 'robin', 'sparrow', 'tiger', 'turtle', 'walrus', 'yak',
  'zebra', 'beaver', 'bison', 'cobra', 'crane', 'dolphin', 'eagle', 'ferret', 'gecko', 'hare', 'ibis', 'jaguar',
  'koala', 'lemur', 'marten', 'newt', 'ocelot', 'owl', 'pelican', 'quail', 'raven', 'seal', 'stoat', 'swan',
  'toucan', 'viper', 'weasel', 'wombat', 'finch', 'fox', 'goose', 'hedgehog', 'kiwi', 'llama', 'moose', 'puffin',
] as const;

function secureInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] as number) % maxExclusive;
}

/**
 * Friendly generated username such as `quiet-otter-42`. About 48 x 48 x 90 = 207k combinations,
 * so callers retry on a collision. `randomInt(n)` must return an integer in [0, n).
 */
export function generateUsername(randomInt: (maxExclusive: number) => number = secureInt): string {
  const adj = ADJECTIVES[randomInt(ADJECTIVES.length)] as string;
  const animal = ANIMALS[randomInt(ANIMALS.length)] as string;
  const num = 10 + randomInt(90);
  return `${adj}-${animal}-${num}`;
}

// --- response shapes -------------------------------------------------------

export interface JobSummary {
  id: string;
  slug: string;
  title: string;
  company_name: string;
  company_slug: string;
  location_text: string | null;
  city: string | null;
  country_code: string | null;
  remote_type: string;
  employment_type: string | null;
  seniority: string | null;
  skills: string[];
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  posted_at: string | null;
  status: string;
  confidence: number;
}

export interface SearchHit extends JobSummary {
  /** First 200 characters of the description with tags removed. */
  snippet: string | null;
}

export interface SearchResponse {
  results: SearchHit[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  has_more: boolean;
  facets: { remote_type: Record<string, number>; employment_type: Record<string, number> };
}

export interface JobDetail extends JobSummary {
  description: string | null;
  apply_url: string;
  valid_through: string | null;
  first_seen_at: string;
  last_seen_at: string;
  reports_closed: number;
  reports_open: number;
  /** Distinct sources that have reported this job (job_sightings). */
  source_count: number;
}

export interface ReportResult {
  job_id: string;
  type: ReportType;
  reports_closed: number;
  reports_open: number;
  confidence: number;
  status: string;
}

export interface TrackerApplication {
  job_id: string;
  status: ApplicationStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
  job: Pick<
    JobSummary,
    'id' | 'slug' | 'title' | 'company_name' | 'company_slug' | 'location_text' | 'city' | 'country_code' | 'remote_type' | 'employment_type' | 'posted_at' | 'status'
  > & { apply_url: string };
}

export interface TrackerView {
  user: { username: string; created_at: string; last_active_at: string };
  applications: TrackerApplication[];
  counts: Record<ApplicationStatus, number> & { total: number };
}
