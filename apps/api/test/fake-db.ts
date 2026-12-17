import { sha256Hex } from '@getopenhire/shared';
import { APPLICATION_STATUSES } from '@getopenhire/shared';
import type {
  ApplicationPut,
  ApplicationStatus,
  JobDetail,
  PreparedJob,
  ReportType,
  SearchQuery,
  TrackerView,
} from '@getopenhire/shared';
import type { Db, DbHandle, ExpireResult, JobRef, PutApplicationResult, ReportCounters, SearchRows, SourceRow, UpsertResult } from '../src/db.js';

export interface FakeJob extends JobRef {
  hash: string;
  status: string;
  sightings: Array<{ source_id: string; source_url: string }>;
  alt_apply_urls: string[];
  apply_url: string;
  expired_by?: string;
  prepared: PreparedJob;
  votes: Map<string, ReportType>;
}

interface FakeApp {
  job_id: string;
  status: ApplicationStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export class FakeDb implements Db {
  sources = new Map<string, SourceRow>(); // by key hash
  jobs = new Map<string, FakeJob>(); // by dedupe hash
  failNextUpsert = false;
  touched: string[] = [];
  trackers = new Map<string, { created_at: string; apps: Map<string, FakeApp> }>();
  closed = 0; // how many handles were closed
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
      prepared: job,
      votes: new Map(),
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

  // --- public endpoints: a small in-memory model, the real SQL is covered by the PGlite tests ---

  private live(): FakeJob[] {
    return [...this.jobs.values()].filter((j) => j.status === 'active' || j.status === 'likely_closed');
  }

  private summary(j: FakeJob) {
    const p = j.prepared;
    return {
      id: j.job_id,
      slug: j.slug,
      title: p.title,
      company_name: p.company_name,
      company_slug: p.company_slug,
      location_text: p.location_text ?? null,
      city: p.city ?? null,
      country_code: p.country_code ?? null,
      remote_type: p.remote_type,
      employment_type: p.employment_type ?? null,
      seniority: p.seniority ?? null,
      skills: p.skills,
      salary_min: p.salary_min ?? null,
      salary_max: p.salary_max ?? null,
      salary_currency: p.salary_currency ?? null,
      salary_period: p.salary_period ?? null,
      posted_at: p.posted_at ?? null,
      status: j.status,
      confidence: this.counters(j).confidence,
    };
  }

  private counters(j: FakeJob): ReportCounters {
    const votes = [...j.votes.values()];
    const closed = votes.filter((v) => v === 'closed').length;
    const open = votes.filter((v) => v === 'still_open').length;
    const net = closed - open;
    const confidence = Math.max(0, Math.min(1, 1 - 0.25 * Math.max(net, 0) + 0.15 * Math.max(-net, 0)));
    if ((j.status === 'active' || j.status === 'likely_closed')) {
      j.status = closed >= 3 && closed >= 2 * open ? 'likely_closed' : 'active';
    }
    return { reports_closed: closed, reports_open: open, confidence, status: j.status };
  }

  async searchJobs(q: SearchQuery): Promise<SearchRows> {
    const needle = q.q?.toLowerCase();
    const loc = q.location?.toLowerCase();
    let rows = this.live().filter((j) => {
      const p = j.prepared;
      if (needle && !`${p.title} ${p.company_name}`.toLowerCase().includes(needle)) return false;
      if (loc && !`${p.location_text ?? ''} ${p.city ?? ''}`.toLowerCase().includes(loc)) return false;
      return true;
    });
    const facets = { remote_type: {} as Record<string, number>, employment_type: {} as Record<string, number> };
    for (const j of rows) {
      facets.remote_type[j.prepared.remote_type] = (facets.remote_type[j.prepared.remote_type] ?? 0) + 1;
      const t = j.prepared.employment_type;
      if (t) facets.employment_type[t] = (facets.employment_type[t] ?? 0) + 1;
    }
    rows = rows.filter((j) => (!q.remote || j.prepared.remote_type === q.remote) && (!q.type || j.prepared.employment_type === q.type));
    const page = rows.slice((q.page - 1) * q.limit, q.page * q.limit);
    return { hits: page.map((j) => ({ ...this.summary(j), snippet: j.prepared.description ?? null })), total: rows.length, facets };
  }

  async getJobBySlug(slug: string): Promise<JobDetail | null> {
    const j = [...this.jobs.values()].find((x) => x.slug === slug && x.status !== 'removed');
    if (!j) return null;
    const c = this.counters(j);
    return {
      ...this.summary(j),
      description: j.prepared.description ?? null,
      apply_url: j.apply_url,
      valid_through: j.prepared.valid_through ?? null,
      first_seen_at: '2026-12-01T00:00:00.000Z',
      last_seen_at: '2026-12-10T00:00:00.000Z',
      reports_closed: c.reports_closed,
      reports_open: c.reports_open,
      source_count: new Set(j.sightings.map((s) => s.source_id)).size,
    };
  }

  async applyReport(jobId: string, visitorHash: string, type: ReportType): Promise<ReportCounters | null> {
    const j = [...this.jobs.values()].find((x) => x.job_id === jobId && x.status !== 'removed');
    if (!j) return null;
    j.votes.set(visitorHash, type);
    return this.counters(j);
  }

  failTracker = false;
  async createTrackerUser(username: string) {
    if (this.failTracker) throw new Error('boom');
    if (this.trackers.has(username)) return null;
    const created_at = '2026-12-17T00:00:00.000Z';
    this.trackers.set(username, { created_at, apps: new Map() });
    return { username, created_at };
  }

  async getTracker(username: string): Promise<TrackerView | null> {
    const t = this.trackers.get(username);
    if (!t) return null;
    const counts = { total: 0 } as TrackerView['counts'];
    for (const s of APPLICATION_STATUSES) counts[s] = 0;
    const applications = [...t.apps.values()].flatMap((a) => {
      const j = [...this.jobs.values()].find((x) => x.job_id === a.job_id && x.status !== 'removed');
      if (!j) return [];
      counts[a.status] += 1;
      counts.total += 1;
      const s = this.summary(j);
      return [{ ...a, job: { id: s.id, slug: s.slug, title: s.title, company_name: s.company_name, company_slug: s.company_slug, location_text: s.location_text, city: s.city, country_code: s.country_code, remote_type: s.remote_type, employment_type: s.employment_type, posted_at: s.posted_at, status: s.status, apply_url: j.apply_url } }];
    });
    return { user: { username, created_at: t.created_at, last_active_at: t.created_at }, applications, counts };
  }

  async putApplication(username: string, jobId: string, input: ApplicationPut): Promise<PutApplicationResult> {
    const t = this.trackers.get(username);
    if (!t) return { outcome: 'user_not_found' };
    if (![...this.jobs.values()].some((x) => x.job_id === jobId && x.status !== 'removed')) return { outcome: 'job_not_found' };
    const existing = t.apps.get(jobId);
    const app: FakeApp = {
      job_id: jobId,
      status: input.status,
      note: input.note === undefined ? (existing?.note ?? null) : input.note,
      created_at: existing?.created_at ?? '2026-12-17T00:00:00.000Z',
      updated_at: '2026-12-17T00:00:01.000Z',
    };
    t.apps.set(jobId, app);
    return { outcome: existing ? 'updated' : 'created', application: app };
  }

  async deleteApplication(username: string, jobId: string): Promise<boolean> {
    return this.trackers.get(username)?.apps.delete(jobId) ?? false;
  }

  handle(): DbHandle {
    return { db: this, close: async () => { this.closed += 1; } };
  }
}
