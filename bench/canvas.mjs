// Canvas fidelity check: how faithful the editable copy is, measured, on the benchmark pages (and any
// pages given as arguments, e.g. your own sites:  node bench/canvas.mjs https://example.com/).
// For each page, through the real Reader extension:
//   1. selectors: every element's selector in the copy finds exactly one element of the same tag on the live page;
//   2. layout: at 390, 768 and 1440 the copy is laid out like the live page (element boxes compared);
//   3. edits: changes applied through the extension land on the intended elements.
// Writes bench/canvas-results.json. With --gate, fails below the thresholds at the bottom.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, servers, SITE_URL } from '../e2e/lib.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(DIR, 'pages');
const PORT = 8128, BASE = `http://127.0.0.1:${PORT}/`;
const srv = http.createServer((q, r) => {
  const f = path.join(PAGES, path.basename(new URL(q.url, BASE).pathname) || 'landing.html');
  if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8' });
  r.end(fs.readFileSync(f));
}).listen(PORT);

const args = process.argv.slice(2);
const gate = args.includes('--gate');
const urls = [...['landing', 'pricing', 'signup', 'checkout'].map((p) => `${BASE}${p}.html`), `${SITE_URL}index.html`, `${SITE_URL}landing.html`, ...args.filter((a) => /^https?:/.test(a))];
const WIDTHS = [390, 768, 1440];
const { ctx, page } = await open();

const ask = (type, payload, timeout = 240000) => page.evaluate(({ type, payload, timeout }) => new Promise((resolve, reject) => {
  const id = Math.random().toString(36).slice(2);
  const t = setTimeout(() => reject(new Error('timed out')), timeout);
  addEventListener('message', function on(e) { if (e.data?.type === 'cs-reader-response' && e.data.id === id) { removeEventListener('message', on); clearTimeout(t); resolve(e.data); } });
  postMessage({ type, id, ...payload }, location.origin);
}), { type, payload, timeout });

// Box of every element (by snapshot id) in a document laid out at the current viewport.
const boxesById = () => { const out = {}; for (const el of document.querySelectorAll('[data-cs-id]')) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out[el.getAttribute('data-cs-id')] = [r.left + scrollX, r.top + scrollY, r.width, r.height, el.tagName]; } return out; };

const results = [];
for (const url of urls) {
  const row = { url };
  try {
    const DEV = { 390: { id: 'm390', width: 390, height: 844, dsf: 1, mobile: true }, 768: { id: 't768', width: 768, height: 1024, dsf: 1, mobile: true }, 1440: { id: 'd1440', width: 1440, height: 900, dsf: 1, mobile: false } };
    const cap = await ask('cs-reader-capture', { url, devices: WIDTHS.map((w) => DEV[w]), snapshot: true, keyboard: false });
    // One copy per width (Reader 2.8); the widest is used for the selector check.
    const snaps = Object.fromEntries((cap.shots ?? []).filter((s) => s.snapshot?.html).map((s) => [s.width, s.snapshot]));
    const sn = snaps[1440];
    if (!sn?.html) throw new Error(cap.shots?.find((s) => s.snapshot?.error)?.snapshot.error ?? cap.error ?? 'no snapshot');
    row.elements = sn.map.length; row.mb = +(sn.html.length / 1e6).toFixed(2);
    // 1. Selectors against the live page.
    const live = await ctx.newPage();
    await live.goto(url, { waitUntil: 'load' }); await live.waitForTimeout(2000); // late content, as the capture waits for it
    const tags = await (async () => { const p = await ctx.newPage(); await p.setContent(sn.html.replace(/<base [^>]*>/, `<base href="${url}">`), { waitUntil: 'load' }); const t = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-cs-id]')].map((e) => [e.getAttribute('data-cs-id'), e.tagName]))); await p.close(); return t; })();
    const sel = await live.evaluate(({ map, tags }) => { let ok = 0, n = 0; map.forEach((s, i) => { if (!s || !tags[i]) return; n++; try { const m = document.querySelectorAll(s); if (m.length === 1 && m[0].tagName === tags[i]) ok++; } catch {} }); return { ok, n }; }, { map: sn.map, tags });
    row.selectors = +(sel.ok / sel.n).toFixed(4);
    // 2. Layout at each width: live page (stamped with the same ids through the selectors) vs the copy.
    row.layout = {};
    for (const w of WIDTHS) {
      const own = snaps[w] ?? sn, h = DEV[w].height;
      await live.setViewportSize({ width: w, height: h }); await live.goto(url, { waitUntil: 'load' }); await live.waitForTimeout(1500);
      // Scroll through first, as the capture does, so lazily loaded sections have their real size on both sides.
      await live.evaluate(async () => { const step = innerHeight * 0.8; for (let y = 0; y < document.documentElement.scrollHeight && y < 40000; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 600)); });
      await live.evaluate((map) => map.forEach((s, i) => { try { const m = document.querySelectorAll(s); if (m.length === 1) m[0].setAttribute('data-cs-id', String(i)); } catch {} }), own.map);
      const a = await live.evaluate(boxesById);
      const copy = await ctx.newPage(); await copy.setViewportSize({ width: w, height: h });
      await copy.setContent(own.html, { waitUntil: 'load' }); await copy.waitForTimeout(300);
      const b = await copy.evaluate(boxesById); await copy.close();
      let within = 0, n = 0; const devs = [];
      for (const [id, x] of Object.entries(a)) { const y = b[id]; if (!y) { n++; continue; } n++; const d = Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2]), Math.abs(x[3] - y[3])); devs.push(d); if (d <= 4) within++; }
      devs.sort((p, q) => p - q);
      row.layout[w] = { ownCopy: !!snaps[w], within4px: +(within / Math.max(1, n)).toFixed(4), median: devs.length ? +devs[Math.floor(devs.length / 2)].toFixed(1) : null, compared: n };
    }
    await live.close();
    // 3. Edits through the extension: outline 20 elements spread through the page; count those that land.
    const ids = sn.map.map((_, i) => i).filter((i) => tags[i] && !/^(HTML|HEAD|BODY|META|LINK|STYLE|TITLE|BASE)$/.test(tags[i]));
    const pickIds = Array.from({ length: Math.min(20, ids.length) }, (_, k) => ids[Math.floor((k * ids.length) / Math.min(20, ids.length))]);
    const edited = await ask('cs-reader-capture', { url, devices: [{ id: 'm390', width: 390, height: 844, dsf: 1, mobile: true }], keyboard: false, edits: pickIds.map((i) => ({ sel: sn.map[i], styles: { 'outline-color': 'rgb(255, 0, 255)' } })) });
    row.edits = edited.shots?.[0]?.edited ?? { error: edited.error };
  } catch (e) { row.error = e.message; }
  results.push(row);
  console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(DIR, 'canvas-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n');
await ctx.close(); servers.forEach((s) => s.close()); srv.close();

// Thresholds for the benchmark pages (static pages: the copy should match the live page closely).
const fails = [];
for (const r of results.slice(0, 4)) {
  if (r.error) { fails.push(`${r.url}: ${r.error}`); continue; }
  if (r.selectors < 0.99) fails.push(`${r.url}: ${(r.selectors * 100).toFixed(1)}% of selectors stable (need 99%)`);
  for (const w of WIDTHS) if (r.layout[w].within4px < 0.95) fails.push(`${r.url} at ${w}: ${(r.layout[w].within4px * 100).toFixed(1)}% of elements within 4px (need 95%)`);
  if (!r.edits || r.edits.missing !== 0 || !(r.edits.applied > 0)) fails.push(`${r.url}: edits ${JSON.stringify(r.edits)}`);
}
if (fails.length) { console.log(fails.join('\n')); if (gate) process.exit(1); }
else console.log('canvas fidelity: all benchmark pages pass');
