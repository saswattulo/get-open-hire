// One-off: renders PNG icons and the default OG image from inline SVG/HTML with Playwright.
const { chromium } = require('playwright');
const path = require('path');
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${s}" height="${s}"><rect width="512" height="512" fill="#0e1013"/><g fill="#fff"><rect x="96" y="96" width="96" height="96" rx="12"/><rect x="208" y="208" width="96" height="96" rx="12"/><rect x="320" y="320" width="96" height="96" rx="12"/></g></svg>`;
(async () => {
  const b = await chromium.launch();
  const out = path.join(__dirname, '../public/icons');
  for (const s of [192, 512]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${svg(s)}</body>`);
    await p.screenshot({ path: `${out}/icon-${s}.png` });
  }
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(`<body style="margin:0;background:#0e1013;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;gap:56px;height:630px;padding:0 96px"><div>${svg(200)}</div><div><div style="font-size:84px;font-weight:700">Get Open Hire</div><div style="font-size:38px;color:#a2a9b4;margin-top:16px">Free, open-source jobs with crowd-verified status</div></div></body>`);
  await p.screenshot({ path: `${out}/og.png` });
  await b.close();
})();
