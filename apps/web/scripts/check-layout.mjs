// Playwright: overflow, touch targets, screenshots across the device matrix, drawer, dark mode, offline.
// Usage: BASE=http://127.0.0.1:4321 node scripts/check-layout.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE ?? 'http://127.0.0.1:4321';
mkdirSync('shots', { recursive: true });
const matrix = [
  ['phone-360', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }],
  ['iphone-se', devices['iPhone SE']],
  ['pixel-7', devices['Pixel 7']],
  ['ipad', devices['iPad (gen 7)']],
  ['tablet-768', { viewport: { width: 768, height: 1024 } }],
  ['laptop-1280', { viewport: { width: 1280, height: 800 } }],
  ['desktop-1440', { viewport: { width: 1440, height: 900 } }],
];
const pages = ['/', '/jobs', '/jobs/ai-engineer-acme-ai-bengaluru-8f3a', '/jobs/platform-engineer-oldmill-bengaluru-1d02', '/about'];
const failures = [];
const browser = await chromium.launch();
for (const [name, opts] of matrix) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  for (const p of pages) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' });
    const r = await page.evaluate(() => {
      const de = document.documentElement;
      const small = [...document.querySelectorAll('button, input, select, .nav a, .site-footer a, .btn, .crumbs a')]
        .filter((el) => el.offsetParent !== null && !el.closest('[hidden]') && !el.classList.contains('visually-hidden'))
        .map((el) => [el, el.getBoundingClientRect()])
        .filter(([el, b]) => b.width > 0 && (b.height < 43.5 || b.width < 43.5) && getComputedStyle(el).position !== 'absolute')
        .map(([el, b]) => `${el.tagName}.${el.className} "${(el.textContent || el.name || '').trim().slice(0, 20)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
      return { over: de.scrollWidth - de.clientWidth, small };
    });
    if (r.over > 0) failures.push(`${name} ${p}: horizontal overflow ${r.over}px`);
    if (r.small.length) failures.push(`${name} ${p}: small targets ${r.small.join('; ')}`);
    if (p === '/jobs' || p.includes('acme') || p === '/') await page.screenshot({ path: `shots/${name}${p.replace(/\//g, '_') || '_home'}.png`, fullPage: false });
  }
  await ctx.close();
}

// Phone: filter drawer opens, filters, closes with Escape.
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(BASE + '/jobs', { waitUntil: 'networkidle' });
  const visible = async () => {
    await page.waitForTimeout(400);
    return page.evaluate(() => { const f = document.getElementById('filters'); const b = f.getBoundingClientRect(); return getComputedStyle(f).visibility === 'visible' && b.left < innerWidth - 10; });
  };
  if (await visible()) failures.push('drawer visible before opening on phone');
  await page.click('#filter-toggle');
  if (!(await visible())) failures.push('drawer did not open');
  await page.screenshot({ path: 'shots/phone-360_drawer-open.png' });
  await page.selectOption('#f-remote', 'remote');
  await page.click('#apply-filters');
  if (await visible()) failures.push('drawer did not close after apply');
  const n = await page.locator('.job-card:not([hidden])').count();
  console.log('remote filter shows', n, 'cards (expect 3)');
  if (n !== 3) failures.push(`remote filter expected 3 got ${n}`);
  await page.click('#filter-toggle'); await page.keyboard.press('Escape');
  if (await visible()) failures.push('Escape did not close drawer');
  await page.goto(BASE + '/jobs?type=internship&q=nlp', { waitUntil: 'networkidle' });
  console.log('url-param filter shows', await page.locator('.job-card:not([hidden])').count(), 'card (expect 1)');
  await ctx.close();
}
// Detail: report buttons (mock) work.
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(BASE + '/jobs/ai-engineer-acme-ai-bengaluru-8f3a', { waitUntil: 'networkidle' });
  await page.click('[data-report="closed"]');
  const note = await page.textContent('#report-note');
  console.log('report note:', note);
  if (!/recorded/.test(note ?? '')) failures.push('report handler gave no confirmation');
  const apply = await page.getAttribute('a.btn.primary', 'href');
  if (!apply?.startsWith('https://')) failures.push('apply link missing');
  await ctx.close();
}
// Dark mode + reduced motion screenshot.
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/jobs', { waitUntil: 'networkidle' });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  console.log('dark body bg', bg);
  if (bg !== 'rgb(14, 16, 19)') failures.push('dark mode not applied');
  await page.screenshot({ path: 'shots/phone-360_dark.png' });
  await ctx.close();
}
// Offline: after SW installs, go offline and reload a visited page and an unvisited page.
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'allow' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  await ctx.setOffline(true);
  await page.goto(BASE + '/jobs', { waitUntil: 'domcontentloaded' });
  const cached = await page.textContent('h1');
  await page.goto(BASE + '/about', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const fallback = await page.textContent('h1');
  console.log('offline cached /jobs h1:', cached, '| offline unvisited /about h1:', fallback);
  if (cached !== 'Jobs') failures.push('cached shell not served offline');
  if (fallback !== 'You are offline') failures.push('offline fallback not shown');
  await ctx.close();
}
await browser.close();
if (failures.length) { console.error('FAILURES:\n' + failures.join('\n')); process.exit(1); }
console.log('Layout checks OK across', matrix.map((m) => m[0]).join(', '));
