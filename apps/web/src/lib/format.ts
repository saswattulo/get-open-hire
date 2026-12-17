import { REMOTE_LABEL, TYPE_LABEL, type Job } from './types';

export const SITE = 'https://getopenhire.org';
export const SITE_NAME = 'Get Open Hire';
export const REPO = 'https://github.com/saswattulo/get-open-hire';

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const PERIOD: Record<string, string> = { year: 'per year', month: 'per month', hour: 'per hour' };

export function salaryText(j: Job): string | undefined {
  if (j.salary_min == null && j.salary_max == null) return undefined;
  const cur = j.salary_currency ?? '';
  const n = (v: number) => v.toLocaleString('en-US');
  const range = j.salary_min != null && j.salary_max != null ? `${n(j.salary_min)} to ${n(j.salary_max)}` : n((j.salary_min ?? j.salary_max)!);
  return `${cur} ${range} ${PERIOD[j.salary_period ?? 'year']}`.trim();
}

/** Crowd status from docs/schema.md: confidence formula and likely_closed rule. */
export function crowd(j: Job) {
  const net = j.reports_closed - j.reports_open;
  const confidence = Math.min(1, Math.max(0, 1 - 0.25 * Math.max(net, 0) + 0.15 * Math.max(-net, 0)));
  let tone: 'good' | 'warn' | 'bad' | 'muted' = 'muted';
  let label = 'No reports yet';
  if (j.status === 'expired') { tone = 'bad'; label = 'Expired'; }
  else if (j.status === 'likely_closed') { tone = 'bad'; label = `Likely closed: ${j.reports_closed} visitors say closed`; }
  else if (j.reports_closed > 0) { tone = 'warn'; label = `${j.reports_closed} visitor${j.reports_closed > 1 ? 's' : ''} say closed`; }
  else if (j.reports_open > 0) { tone = 'good'; label = `${j.reports_open} visitor${j.reports_open > 1 ? 's' : ''} say still open`; }
  return { tone, label, confidence };
}

export const metaLine = (j: Job) => `${j.company_name} · ${j.location_text} · ${REMOTE_LABEL[j.remote_type]} · ${TYPE_LABEL[j.employment_type]}`;
export const isIndexable = (j: Job) => j.status !== 'expired';
