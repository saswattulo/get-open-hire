import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { MOCK_JOBS } from './src/lib/api/mock-data.ts';

// Expired jobs and utility pages stay out of the sitemap (docs/seo-geo-aeo.md).
const excluded = new Set(MOCK_JOBS.filter((j) => j.status === 'expired').map((j) => `https://getopenhire.org/jobs/${j.slug}`));

export default defineConfig({
  site: 'https://getopenhire.org',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file', inlineStylesheets: 'always' },
  integrations: [sitemap({ filter: (page) => !excluded.has(page) && !page.endsWith('/404') })],
});
