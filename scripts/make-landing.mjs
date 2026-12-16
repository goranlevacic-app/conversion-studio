// Builds the landing page's pictures and the sample report from the real app and the sample project:
// public/landing/{overview,audit,build,decisions}.jpg, public/landing/og.png (1200×630) and
// public/sample/report.html (the HTML report the Reports workspace downloads for the sample project).
// Run after `npm run build` (and after scripts/make-sample.mjs if the sample changed): node scripts/make-landing.mjs
import fs from 'node:fs';
import path from 'node:path';
import { open, servers, APP, ROOT } from '../e2e/lib.mjs';

const LANDING = path.join(ROOT, 'public', 'landing');
fs.mkdirSync(LANDING, { recursive: true });
const nav = (page, name) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click();
const shot = async (page, name) => { await page.waitForTimeout(1200); await page.screenshot({ path: path.join(LANDING, `${name}.jpg`), type: 'jpeg', quality: 78 }); console.log(`wrote public/landing/${name}.jpg`); };

const { ctx, page } = await open({ width: 1440, height: 900 });
try {
  await page.goto(APP + '#/sample');
  await page.getByText('This is the sample project').first().waitFor({ timeout: 30000 });
  // Let the "Opened the sample project" message go before taking the picture.
  await page.getByText('Opened the sample project').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.mouse.move(1400, 880);
  await shot(page, 'overview');

  await nav(page, 'Page audits');
  await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 20000 });
  const pricing = page.getByText('Pricing: Northwind Notes').first();
  await pricing.click().catch(() => {});
  await shot(page, 'audit');

  await nav(page, 'Paywall & Checkout');
  await page.getByRole('radiogroup', { name: 'Paywall & Checkout' }).waitFor({ timeout: 20000 });
  await shot(page, 'build');

  await nav(page, 'Decisions');
  await page.getByRole('radio', { name: 'Decisions' }).click();
  await shot(page, 'decisions');

  // The Open Graph picture: the overview with the full sidebar, 1440×756 scaled to 1200×630.
  await page.setViewportSize({ width: 1440, height: 756 });
  await nav(page, 'Overview');
  await page.mouse.move(1400, 740);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(LANDING, 'og.png') });
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto('about:blank');
  await page.setContent(`<body style="margin:0"><img src="data:image/png;base64,${fs.readFileSync(path.join(LANDING, 'og.png')).toString('base64')}" style="width:1200px;height:630px;display:block"></body>`);
  await page.screenshot({ path: path.join(LANDING, 'og.png') });
  console.log('wrote public/landing/og.png');
  await page.goto(APP + '#/home');
  await page.setViewportSize({ width: 1440, height: 900 });

  await nav(page, 'Reports');
  const sec = page.getByRole('region', { name: 'Shareable report' });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), sec.getByRole('button', { name: 'Download HTML report' }).click()]);
  // Marked as a sample: a fictional company, with a way back to the app.
  const note = '<p style="margin:0;padding:10px 16px;background:#eef2ff;color:#312e81;font:14px/1.5 system-ui,sans-serif;border-bottom:1px solid #c7d2fe">Sample report for Northwind Notes, a fictional company, made with Conversion Studio. <a href="../" style="color:#3730a3;font-weight:600">Try Conversion Studio</a> · <a href="../#/sample" style="color:#3730a3">Open the sample project</a></p>';
  const html = fs.readFileSync(await dl.path(), 'utf8')
    .replace(/<title>[^<]*<\/title>/, '<title>Sample report: Northwind Notes (fictional) · Conversion Studio</title><meta name="robots" content="noindex">')
    .replace(/<body([^>]*)>/, (m) => m + note);
  if (html.includes('127.0.0.1') || html.includes('localhost:')) console.warn('warning: a local address is in the report');
  fs.writeFileSync(path.join(ROOT, 'public', 'sample', 'report.html'), html);
  console.log(`wrote public/sample/report.html (${(html.length / 1e6).toFixed(1)} MB)`);
} finally { await ctx.close(); for (const s of servers) s.close(); }
