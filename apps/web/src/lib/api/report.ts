import type { ReportType } from '../types';

/**
 * Browser-side report handler. MOCK: stores the vote in localStorage only.
 * Real version: POST https://api.getopenhire.org/v1/jobs/{id}/report { type } (docs/api-ingest.md).
 */
export async function sendReport(jobId: string, type: ReportType): Promise<{ ok: boolean; mock: boolean; duplicate: boolean }> {
  const key = `goh:report:${jobId}`;
  try {
    if (localStorage.getItem(key)) return { ok: true, mock: true, duplicate: true };
    localStorage.setItem(key, type);
  } catch {
    /* storage blocked: still acknowledge in mock mode */
  }
  return { ok: true, mock: true, duplicate: false };
}
