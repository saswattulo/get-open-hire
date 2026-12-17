/**
 * Minimal local copy of the Ingest API payload types.
 *
 * The contract is docs/api-ingest.md. Keep this file in sync with it.
 * TODO: replace with imports from @getopenhire/shared (packages/shared has landed; switch over).
 */

export interface JobInput {
  title: string;
  company_name: string;
  apply_url: string;
  description?: string;
  location_text?: string;
  country_code?: string;
  city?: string;
  remote_type?: string;
  employment_type?: string;
  seniority?: string;
  skills?: string[];
  salary_min?: number;
  salary_max?: number;
  salary_currency?: string;
  salary_period?: string;
  posted_at?: string;
  valid_through?: string;
  source_url?: string;
  raw?: Record<string, unknown>;
}

export interface JobCheckInput {
  title: string;
  company_name: string;
  city?: string;
}

export interface RowError {
  field?: string;
  message: string;
}

export type PushRowResult =
  | { index: number; status: "created" | "duplicate"; job_id: string; slug?: string }
  | { index: number; status: "rejected"; errors: RowError[] };

export interface PushResponse {
  results: PushRowResult[];
}
