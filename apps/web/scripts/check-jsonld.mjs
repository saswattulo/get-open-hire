// Validates every JSON-LD block in dist/: parses, and JobPosting has required fields and no fabricated salary.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const files = walk('dist').filter((f) => f.endsWith('.html'));
let blocks = 0, postings = 0, errors = [];
for (const f of files) {
  const html = readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    blocks++;
    let o;
    try { o = JSON.parse(m[1]); } catch (e) { errors.push(`${f}: invalid JSON (${e.message})`); continue; }
    if (o['@type'] === 'JobPosting') {
      postings++;
      for (const k of ['title', 'description', 'datePosted', 'hiringOrganization', 'identifier']) if (!o[k]) errors.push(`${f}: JobPosting missing ${k}`);
      if (!o.jobLocation && o.jobLocationType !== 'TELECOMMUTE') errors.push(`${f}: no location`);
      if (o.baseSalary && !(o.baseSalary.currency && (o.baseSalary.value.minValue || o.baseSalary.value.maxValue))) errors.push(`${f}: bad salary`);
      if (html.includes('noindex')) errors.push(`${f}: JobPosting on noindex/expired page`);
    }
  }
  if (/jobs\/.+\.html$/.test(f) && html.includes('banner bad') && html.includes('"JobPosting"')) errors.push(`${f}: expired job still has JobPosting`);
}
console.log(`${files.length} pages, ${blocks} JSON-LD blocks, ${postings} JobPosting`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('JSON-LD OK');
