// Shared set-up for the end-to-end runner and the store-asset generator: built app on :8123, the
// test site on :8124, and Chrome with the Reader extension unzipped from the built zip.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { unzipSync } from 'fflate';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const DIST = path.join(ROOT, 'dist'), SITE = path.join(ROOT, 'e2e', 'site'), OUT = path.join(ROOT, 'e2e', 'out');
// Branded Google Chrome 137+ ignores --load-extension, so CI uses Playwright's Chromium build
// in new-headless mode (channel 'chromium'; the headless shell can't load extensions). CHROME_PATH overrides.
const CHROME = process.env.CHROME_PATH || undefined;
fs.mkdirSync(OUT, { recursive: true });

// A deliberately heavy hero image (planted problem: page weight), generated so it isn't stored in git.
function noisePng(file, w = 1400, h = 1000) {
  if (fs.existsSync(file)) return;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let s = 12345; for (let i = 0; i < raw.length; i++) { s = (s * 1103515245 + 12345) >>> 0; raw[i] = i % (w * 3 + 1) === 0 ? 0 : s >>> 24; }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
noisePng(path.join(SITE, 'hero.png'));
fs.copyFileSync(path.join(ROOT, 'figma-plugin', 'src', 'ui.html'), path.join(SITE, 'plugin-ui.html'));

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.zip': 'application/zip' };
// /changing.html: a page that gets worse after /changing-break is requested (for the monitoring scenario).
let broken = false;
const CHANGING = (bad) => `<!doctype html><html lang="en"><head><title>Changing page</title><meta name="viewport" content="width=device-width"></head><body style="font:16px sans-serif;margin:24px"><h1>Plans</h1><p style="color:${bad ? '#c8c8c8' : '#222'}">Start your free trial today and cancel any time.</p>${bad ? '<button></button>' : '<button>Start trial</button>'}</body></html>`;
const serve = (root, port) => http.createServer((q, r) => { if (q.url.startsWith('/changing-break')) { broken = true; r.writeHead(204); r.end(); return; } if (q.url.startsWith('/changing.html')) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); r.end(CHANGING(broken)); return; } let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); r.end(d); }); }).listen(port);
// A stand-in for PostHog's query API: checks the key the extension sends and answers in PostHog's shape.
export const posthogCalls = [];
/** What the PostHog stand-in answers to click and period queries (set by scenarios). */
export const fakePosthog = { ship: '9999-12-31', clicks: [['Start free', null, 400, 300], ['Watch video', null, 260, 200], ['Pricing', '/pricing.html', 120, 90], ['Book a demo', null, 40, 35], ['Compare', null, 12, 10], ['Cookie settings', null, 50, 40]] };
const posthog = http.createServer((q, r) => {
  let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
    posthogCalls.push({ url: q.url, auth: q.headers.authorization, body: body ? JSON.parse(body) : null, origin: q.headers.origin ?? null });
    if (q.url !== '/api/projects/7/query/' || q.method !== 'POST') { r.writeHead(404); r.end('{}'); return; }
    if (q.headers.authorization !== 'Bearer phx_e2e_test_key_123456') { r.writeHead(401, { 'content-type': 'application/json' }); r.end('{"detail":"bad key"}'); return; }
    const { query } = JSON.parse(body);
    r.writeHead(200, { 'content-type': 'application/json' });
    const hq = String(query.query ?? '');
    const from = (hq.match(/toDateTime\('(\d{4}-\d{2}-\d{2})/) ?? [])[1] ?? '';
    r.end(JSON.stringify(query.kind === 'FunnelsQuery'
      ? { results: query.series.map((_, i) => ({ order: i, count: [1000, 420, 130, 90, 60][i] ?? 10, name: '$pageview' })) }
      // Clicks per element (autocapture), page views, and before/after periods around fakePosthog.ship.
      : /GROUP BY text, href/.test(hq) ? { columns: ['text', 'href', 'clicks', 'people'], results: fakePosthog.clicks }
      : /AS pageviews/.test(hq) ? { columns: ['pageviews'], results: [[1800]] }
      : /AS visitors/.test(hq) ? { columns: ['visitors', 'conversions'], results: [from < fakePosthog.ship ? [2000, 80] : [2100, 126]] }
      : { columns: ['path', 'sessions', 'conversions'], results: [['/index.html', 5200, 160], ['/pricing.html', 2100, 120], ['/signup.html', 700, 210]] }));
  });
}).listen(8125);
// A stand-in for an OpenAI-compatible chat API (streams like the real ones), for the assistant scenario.
export const aiCalls = [];
const ai = http.createServer((q, r) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); r.end(); return; }
  if (q.url === '/v1/models') { r.writeHead(200, { ...cors, 'content-type': 'application/json' }); r.end('{"data":[{"id":"mock-model"}]}'); return; }
  let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
    const j = JSON.parse(body || '{}'); aiCalls.push(j);
    const prompt = j.messages?.[1]?.content ?? '';
    const id = /\[(F\d+)\]/.exec(prompt)?.[1] ?? 'F1';
    const answer = `The most important problem on this page is the one listed as ${id} [${id}]. Fixing it will triple conversions.`;
    r.writeHead(200, { ...cors, 'content-type': 'text/event-stream' });
    for (const w of answer.split(/(?<= )/)) r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`);
    r.end('data: [DONE]\n\n');
  });
}).listen(8127);
export const servers = [serve(DIST, 8123), serve(SITE, 8124), posthog, ai];

// The extension exactly as users download it: unzipped from the built zip.
const EXT = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-ext-'));
for (const [name, data] of Object.entries(unzipSync(fs.readFileSync(path.join(DIST, 'conversion-studio-reader.zip'))))) { const p = path.join(EXT, name); fs.mkdirSync(path.dirname(p), { recursive: true }); if (!name.endsWith('/')) fs.writeFileSync(p, data); }
const EXT_DIR = path.join(EXT, 'conversion-studio-reader');

export const APP = 'http://localhost:8123/', SITE_URL = 'http://127.0.0.1:8124/';
export async function open(viewport = { width: 1440, height: 900 }) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'cs-profile-')), { ...(CHROME ? { executablePath: CHROME } : { channel: 'chromium' }), headless: true, viewport, acceptDownloads: true, args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`, '--no-sandbox'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP); await page.evaluate(() => localStorage.setItem('conversion-studio/onboarded/v1', '1')); await page.reload();
  await page.locator('html[data-cs-reader]').waitFor({ state: 'attached', timeout: 15000 });
  return { ctx, page, errors };
}


/**
 * The test Figma export carries 1×1 placeholder images. For pictures (store images), each frame is
 * drawn from its own layer data (fills, strokes, radii, text) so the image matches the layers.
 */
export async function renderFigmaPayload(ctx) {
  const SITE_DIR = path.join(ROOT, 'e2e', 'site');
  const payload = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'payload.json'), 'utf8'));
  const css = (c, o = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${(c.a ?? 1) * o})`;
  const page = await ctx.newPage();
  for (const f of payload.frames) {
    const parts = [];
    const walk = (n) => {
      if (n.visible === false) return;
      const b = n.absoluteBoundingBox, fill = (n.fills ?? []).find((x) => x.type === 'SOLID' && x.visible !== false), stroke = (n.strokes ?? []).find((x) => x.type === 'SOLID' && x.visible !== false);
      if (n.type === 'TEXT') parts.push(`<div style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.width + 2}px;white-space:nowrap;font:${n.style?.fontWeight ?? 400} ${n.style?.fontSize ?? 14}px/${Math.round((n.style?.fontSize ?? 14) * 1.2)}px Inter,system-ui,sans-serif;color:${fill ? css(fill.color, fill.opacity ?? 1) : '#000'}">${String(n.characters ?? '').replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</div>`);
      else if (fill || stroke) parts.push(`<div style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;box-sizing:border-box;border-radius:${n.cornerRadius ?? 0}px;${fill ? `background:${css(fill.color, fill.opacity ?? 1)};` : ''}${stroke ? `border:${n.strokeWeight ?? 1}px solid ${css(stroke.color)};` : ''}"></div>`);
      (n.children ?? []).forEach(walk);
    };
    walk(f.tree);
    await page.setViewportSize({ width: f.width, height: Math.min(f.height, 4000) });
    await page.setContent(`<!doctype html><body style="margin:0;position:relative;width:${f.width}px;height:${f.height}px;overflow:hidden">${parts.join('')}</body>`);
    f.image = (await page.screenshot({ fullPage: true })).toString('base64');
    f.scale = 1;
  }
  await page.close();
  fs.writeFileSync(path.join(SITE_DIR, 'payload-rendered.json'), JSON.stringify(payload));
}
