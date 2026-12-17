import type { APIRoute } from 'astro';
import { getClient } from '../../lib/api/client';
import { REMOTE_LABEL, TYPE_LABEL } from '../../lib/types';
import { SITE, crowd, fmtDate, salaryText } from '../../lib/format';

export async function getStaticPaths() {
  return (await getClient().listAll()).map((job) => ({ params: { slug: job.slug }, props: { job } }));
}
export const GET: APIRoute = ({ props }) => {
  const j = props.job as import('../../lib/types').Job;
  const s = salaryText(j);
  const body = [
    `# ${j.title} at ${j.company_name}`, '',
    `- Location: ${j.location_text}`, `- Work mode: ${REMOTE_LABEL[j.remote_type]}`, `- Type: ${TYPE_LABEL[j.employment_type]}`,
    ...(s ? [`- Salary: ${s}`] : []), `- Posted: ${fmtDate(j.posted_at)}`,
    ...(j.last_verified_at ? [`- Last verified: ${fmtDate(j.last_verified_at)}`] : []),
    `- Status: ${crowd(j).label}`, `- Apply: ${j.apply_url}`, `- Canonical: ${SITE}/jobs/${j.slug}`, '', j.description, '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
