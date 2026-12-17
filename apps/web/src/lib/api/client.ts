import type { Job, ReportType, SearchParams, SearchResult } from '../types';
import { MOCK_JOBS } from './mock-data';

/**
 * Build-time data access. Pages only talk to this interface, so switching
 * from mock data to the real API (docs/api-ingest.md) is a one-line change in `getClient`.
 */
export interface JobsClient {
  search(params?: SearchParams): Promise<SearchResult>;
  getBySlug(slug: string): Promise<Job | undefined>;
  listAll(): Promise<Job[]>;
}

export class MockJobsClient implements JobsClient {
  async listAll() {
    return MOCK_JOBS;
  }
  async getBySlug(slug: string) {
    return MOCK_JOBS.find((j) => j.slug === slug);
  }
  async search(p: SearchParams = {}): Promise<SearchResult> {
    const q = p.q?.trim().toLowerCase();
    const jobs = MOCK_JOBS.filter((j) => j.status !== 'expired')
      .filter((j) => !p.remote || j.remote_type === p.remote)
      .filter((j) => !p.type || j.employment_type === p.type)
      .filter((j) => !p.location || j.location_text.toLowerCase().includes(p.location.toLowerCase()))
      .filter((j) => !q || [j.title, j.company_name, j.location_text, ...j.skills].join(' ').toLowerCase().includes(q));
    return { jobs, total: jobs.length };
  }
}

/** Real client for later: same interface, calls GET /v1/search and GET /v1/jobs/{slug}. */
export class HttpJobsClient implements JobsClient {
  constructor(private base = 'https://api.getopenhire.org') {}
  private async get<T>(path: string): Promise<T> {
    const res = await fetch(this.base + path);
    if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
    return res.json() as Promise<T>;
  }
  async search(p: SearchParams = {}) {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]));
    return this.get<SearchResult>(`/v1/search?${qs}`);
  }
  async getBySlug(slug: string) {
    return this.get<Job>(`/v1/jobs/${encodeURIComponent(slug)}`).catch(() => undefined);
  }
  async listAll() {
    return (await this.search()).jobs;
  }
}

export function getClient(): JobsClient {
  // Switch to `new HttpJobsClient(import.meta.env.PUBLIC_API_BASE)` once the API is deployed.
  return new MockJobsClient();
}

export type { ReportType };
