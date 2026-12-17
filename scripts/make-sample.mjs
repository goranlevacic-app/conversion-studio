// Builds the sample project's data (public/sample/northwind.json) from the fictional Northwind Notes
// site in sample-site/: the real app captures its home and pricing pages with the Reader extension at the
// quick set of sizes, then the captures are read back from the browser and written as JSON (screenshots
// as data URLs), with the local address replaced by the fictional northwind-notes.example.
// Run after `npm run build`: node scripts/make-sample.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { open, servers, APP } from '../e2e/lib.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITE = path.join(ROOT, 'sample-site'), PORT = 8131, LOCAL = `http://127.0.0.1:${PORT}/`, PUBLIC = 'https://northwind-notes.example/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const site = http.createServer((q, r) => { let f = path.join(SITE, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); r.end(d); }); }).listen(PORT);

const { ctx, page } = await open();
try {
  await page.goto(APP + '#/audit');
  await page.locator('html[data-cs-reader]').waitFor({ state: 'attached', timeout: 20000 });
  for (const p of ['', 'pricing.html', 'signup.html']) {
    const add = page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).first();
    if (await add.count()) await add.click().catch(() => {});
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(LOCAL + p);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 180000 });
    // Wait until this page is in the page list (the results panel may still show the previous page).
    const want = ['', 'pricing.html', 'signup.html'].indexOf(p) + 1;
    await page.waitForFunction((n) => JSON.parse(localStorage.getItem('conversion-studio/audit/pages/v1') ?? '[]').length >= n, want, { timeout: 180000, polling: 1000 });
    await page.waitForTimeout(1000);
    console.log(`captured ${LOCAL + p}`);
  }
  const caps = await page.evaluate(async () => {
    const db = await new Promise((ok, no) => { const r = indexedDB.open('conversion-studio-captures', 1); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const all = await new Promise((ok, no) => { const q = db.transaction('captures').objectStore('captures').getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const toUrl = (b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
    const walk = async (v) => {
      if (v instanceof Blob) return { __blob: await toUrl(v) };
      if (Array.isArray(v)) return Promise.all(v.map(walk));
      if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = await walk(x); return o; }
      return v;
    };
    return walk(all);
  });
  // Put the site's stylesheet inside each page copy, so the sample needs nothing from the (fictional) site.
  const css = fs.readFileSync(path.join(SITE, 'style.css'), 'utf8').replace(/<\/style/gi, '<\\/style');
  const inline = (v) => typeof v === 'string' ? v.replace(new RegExp(`<link rel="stylesheet" href="${LOCAL}style\\.css"( data-cs-id="\\d+")?>`, 'g'), (_, id) => `<style${id ?? ''}>${css}</style>`) : Array.isArray(v) ? v.map(inline) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inline(x)])) : v;
  const inlined = inline(caps);
  let text = JSON.stringify({ format: 'conversion-studio/sample', version: 1, name: 'Northwind Notes', createdAt: new Date().toISOString(), captures: inlined.sort((a, b) => a.url.length - b.url.length) });
  text = text.split(LOCAL).join(PUBLIC).split(LOCAL.replace(/\/$/, '')).join(PUBLIC.replace(/\/$/, ''));
  if (text.includes('127.0.0.1')) console.warn('warning: the local address is still in the data');
  if (/<link rel=\\"stylesheet/.test(text)) console.warn('warning: a stylesheet link is left in a page copy');
  fs.mkdirSync(path.join(ROOT, 'public', 'sample'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'public', 'sample', 'northwind.json'), text);
  console.log(`wrote public/sample/northwind.json: ${caps.length} captures, ${(text.length / 1e6).toFixed(1)} MB`);
} finally { await ctx.close(); site.close(); for (const s of servers) s.close(); }
