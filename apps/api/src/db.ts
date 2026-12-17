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
}

export interface DbHandle {
  db: Db;
  close(): Promise<void>;
}
