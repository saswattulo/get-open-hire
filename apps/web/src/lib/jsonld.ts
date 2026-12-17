import type { Job } from './types';
import { SITE, SITE_NAME, REPO } from './format';

const EMPLOYMENT: Record<string, string> = { full_time: 'FULL_TIME', part_time: 'PART_TIME', contract: 'CONTRACTOR', internship: 'INTERN' };
const UNIT: Record<string, string> = { year: 'YEAR', month: 'MONTH', hour: 'HOUR' };

/** JobPosting per docs/seo-geo-aeo.md: only fields we really have, no invented salary, none for expired jobs. */
export function jobPosting(j: Job): Record<string, unknown> | null {
  if (j.status === 'expired') return null;
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: j.title,
    description: j.description.split(/\n{2,}/).map((p) => `<p>${p.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)}</p>`).join(''),
    datePosted: j.posted_at,
    employmentType: EMPLOYMENT[j.employment_type],
    hiringOrganization: { '@type': 'Organization', name: j.company_name, ...(j.company_url ? { sameAs: j.company_url } : {}) },
    directApply: false,
    identifier: { '@type': 'PropertyValue', name: SITE_NAME, value: j.id },
  };
  if (j.valid_through) ld.validThrough = j.valid_through;
  if (j.remote_type === 'remote') {
    ld.jobLocationType = 'TELECOMMUTE';
    if (j.country_name) ld.applicantLocationRequirements = { '@type': 'Country', name: j.country_name };
  }
  if (j.remote_type !== 'remote' && (j.city || j.country_code)) {
    ld.jobLocation = {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', ...(j.city ? { addressLocality: j.city } : {}), ...(j.country_code ? { addressCountry: j.country_code } : {}) },
    };
  }
  if (j.salary_currency && (j.salary_min != null || j.salary_max != null)) {
    ld.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: j.salary_currency,
      value: {
        '@type': 'QuantitativeValue',
        ...(j.salary_min != null ? { minValue: j.salary_min } : {}),
        ...(j.salary_max != null ? { maxValue: j.salary_max } : {}),
        unitText: UNIT[j.salary_period ?? 'year'],
      },
    };
  }
  return ld;
}

export const breadcrumbs = (items: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: SITE + it.path })),
});

export const itemList = (jobs: Job[]) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  itemListElement: jobs.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/jobs/${j.slug}`, name: `${j.title} at ${j.company_name}` })),
});

export const siteGraph = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': `${SITE}/#org`, name: SITE_NAME, url: SITE, logo: `${SITE}/icons/icon-512.png`, sameAs: [REPO] },
    {
      '@type': 'WebSite', '@id': `${SITE}/#website`, name: SITE_NAME, url: SITE, publisher: { '@id': `${SITE}/#org` },
      potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${SITE}/jobs?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
    },
  ],
};

/** Safe to embed inside <script type="application/ld+json">. */
export const ldString = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');
