import type {
  ApplicationPut,
  JobDetail,
  ReportType,
  SearchHit,
  SearchQuery,
  TrackerView,
} from '@getopenhire/shared';
import type { PreparedJob } from '@getopenhire/shared';

export interface SourceRow {
  id: string;
  name: string;
  scopes: string[];
  rate_limit_per_min: number;
  active: boolean;
  last_used_at: string | null;
}

export interface JobRef {
  job_id: string;
  slug: string;
}

export interface UpsertResult extends JobRef {
  status: 'created' | 'duplicate';
}

export type ExpireResult =
  | { outcome: 'expired' | 'already_expired'; job: JobRef }
  | { outcome: 'removed'; job: JobRef }
  | { outcome: 'not_found' };

export interface SearchRows {
  hits: SearchHit[];
  total: number;
  facets: { remote_type: Record<string, number>; employment_type: Record<string, number> };
}

export interface ReportCounters {
  reports_closed: number;
  reports_open: number;
  confidence: number;
  status: string;
}

export type PutApplicationResult =
  | { outcome: 'created' | 'updated'; application: { job_id: string; status: string; note: string | null; created_at: string; updated_at: string } }
  | { outcome: 'user_not_found' }
  | { outcome: 'job_not_found' };

/**
 * Everything the Worker needs from the database. The real implementation is
 * in pg-db.ts; tests use an in-memory fake. Keep this small.
 */
export interface Db {
  findSourceByKeyHash(keyHash: string): Promise<SourceRow | null>;
  touchSource(sourceId: string): Promise<void>;
  /** Insert the job, or on a dedupe_hash match bump last_seen_at. Always records a sighting. */
  upsertJob(job: PreparedJob, sourceId: string): Promise<UpsertResult>;
  /** Existing jobs by dedupe hash, without writing. */
  findByHashes(hashes: string[]): Promise<Map<string, JobRef>>;
  /** Mark a job expired and record the source as the reason. Never deletes. */
  expireJob(jobId: string, source: { id: string; name: string }): Promise<ExpireResult>;

  // --- public read, report and tracker (no auth, see docs/api-public.md) ---
  /** Ranked search over live jobs (active and likely_closed). Never returns expired or removed. */
  searchJobs(query: SearchQuery): Promise<SearchRows>;
  /** Job by slug, or null when unknown or removed. Expired jobs are returned (status says so). */
  getJobBySlug(slug: string): Promise<JobDetail | null>;
  /** Record the visitor's vote (latest wins) and return the new counters; null when the job is unknown or removed. */
  applyReport(jobId: string, visitorHash: string, type: ReportType): Promise<ReportCounters | null>;
  /** Create a tracker user; null when the username is taken. */
  createTrackerUser(username: string): Promise<{ username: string; created_at: string } | null>;
  getTracker(username: string): Promise<TrackerView | null>;
  putApplication(username: string, jobId: string, input: ApplicationPut): Promise<PutApplicationResult>;
  /** True when an application was deleted. */
  deleteApplication(username: string, jobId: string): Promise<boolean>;
}

export interface DbHandle {
  db: Db;
  close(): Promise<void>;
}
