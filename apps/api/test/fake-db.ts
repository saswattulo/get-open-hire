import { sha256Hex } from '@getopenhire/shared';
import type { PreparedJob } from '@getopenhire/shared';
import type { Db, DbHandle, ExpireResult, JobRef, SourceRow, UpsertResult } from '../src/db.js';

export interface FakeJob extends JobRef {
  hash: string;
  status: string;
  sightings: Array<{ source_id: string; source_url: string }>;
  alt_apply_urls: string[];
  apply_url: string;
  expired_by?: string;
}

export class FakeDb implements Db {
  sources = new Map<string, SourceRow>(); // by key hash
  jobs = new Map<string, FakeJob>(); // by dedupe hash
  failNextUpsert = false;
  touched: string[] = [];
  private n = 0;

  async addSource(key: string, patch: Partial<SourceRow> = {}): Promise<SourceRow> {
    const row: SourceRow = {
      id: `00000000-0000-4000-8000-00000000000${this.sources.size + 1}`,
      name: `source-${this.sources.size + 1}`,
      scopes: ['write'],
      rate_limit_per_min: 120,
      active: true,
      last_used_at: null,
      ...patch,
    };
    this.sources.set(await sha256Hex(key), row);
    return row;
  }

  async findSourceByKeyHash(h: string) {
    return this.sources.get(h) ?? null;
  }
  async touchSource(id: string) {
    this.touched.push(id);
  }
  async upsertJob(job: PreparedJob, sourceId: string): Promise<UpsertResult> {
    if (this.failNextUpsert) {
      this.failNextUpsert = false;
      throw new Error('boom');
    }
    const sighting = { source_id: sourceId, source_url: job.source_url ?? job.apply_url };
    const existing = this.jobs.get(job.dedupe_hash);
    if (existing) {
      if (existing.apply_url !== job.apply_url && !existing.alt_apply_urls.includes(job.apply_url)) {
        existing.alt_apply_urls.push(job.apply_url);
      }
      if (!existing.sightings.some((s) => s.source_id === sighting.source_id && s.source_url === sighting.source_url)) {
        existing.sightings.push(sighting);
      }
      return { status: 'duplicate', job_id: existing.job_id, slug: existing.slug };
    }
    const id = `10000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
    this.jobs.set(job.dedupe_hash, {
      job_id: id,
      slug: job.slug,
      hash: job.dedupe_hash,
      status: 'active',
      sightings: [sighting],
      alt_apply_urls: [],
      apply_url: job.apply_url,
    });
    return { status: 'created', job_id: id, slug: job.slug };
  }
  async findByHashes(hashes: string[]) {
    const out = new Map<string, JobRef>();
    for (const h of hashes) {
      const j = this.jobs.get(h);
      if (j) out.set(h, { job_id: j.job_id, slug: j.slug });
    }
    return out;
  }
  async expireJob(id: string, source: { id: string; name: string }): Promise<ExpireResult> {
    const j = [...this.jobs.values()].find((x) => x.job_id === id);
    if (!j) return { outcome: 'not_found' };
    const ref = { job_id: j.job_id, slug: j.slug };
    if (j.status === 'removed') return { outcome: 'removed', job: ref };
    if (j.status === 'expired') return { outcome: 'already_expired', job: ref };
    j.status = 'expired';
    j.expired_by = source.name;
    return { outcome: 'expired', job: ref };
  }

  handle(): DbHandle {
    return { db: this, close: async () => {} };
  }
}
