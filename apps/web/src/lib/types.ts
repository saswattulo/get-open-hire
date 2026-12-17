// Mirrors docs/api-ingest.md and docs/schema.md. Replace with @getopenhire/shared once it lands.
export type RemoteType = 'remote' | 'hybrid' | 'onsite';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'internship';
export type JobStatus = 'active' | 'likely_closed' | 'expired';
export type ReportType = 'closed' | 'still_open' | 'scam' | 'wrong_info';

export interface Job {
  id: string;
  slug: string;
  title: string;
  company_name: string;
  company_url?: string;
  description: string; // plain text, paragraphs separated by blank lines
  location_text: string;
  country_code?: string;
  country_name?: string;
  city?: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  skills: string[];
  salary_min?: number;
  salary_max?: number;
  salary_currency?: string;
  salary_period?: 'year' | 'month' | 'hour';
  apply_url: string;
  posted_at: string; // ISO
  valid_through?: string; // ISO
  last_verified_at?: string; // ISO
  status: JobStatus;
  reports_closed: number;
  reports_open: number;
}

export interface SearchParams {
  q?: string;
  location?: string;
  remote?: RemoteType;
  type?: EmploymentType;
  page?: number;
}

export interface SearchResult {
  jobs: Job[];
  total: number;
}

export const REMOTE_LABEL: Record<RemoteType, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
export const TYPE_LABEL: Record<EmploymentType, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  internship: 'Internship',
};
