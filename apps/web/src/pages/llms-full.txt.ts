import type { APIRoute } from 'astro';
import { getClient } from '../lib/api/client';
import { SITE, crowd, fmtDate, salaryText } from '../lib/format';
import { REMOTE_LABEL, TYPE_LABEL } from '../lib/types';

export const GET: APIRoute = async () => {
  const { jobs } = await getClient().search();
  const out = ['# Get Open Hire: active jobs', '', `${jobs.length} active jobs. Each entry links to its canonical page.`, ''];
  for (const j of jobs) {
    const s = salaryText(j);
    out.push(`## ${j.title} at ${j.company_name}`, `- URL: ${SITE}/jobs/${j.slug}`, `- Location: ${j.location_text} (${REMOTE_LABEL[j.remote_type]}, ${TYPE_LABEL[j.employment_type]})`,
      ...(s ? [`- Salary: ${s}`] : []), `- Posted: ${fmtDate(j.posted_at)}`, `- Status: ${crowd(j).label}`, '');
  }
  return new Response(out.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
