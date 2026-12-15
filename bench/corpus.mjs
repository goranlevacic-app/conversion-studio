// Real-page proof: audits every address in bench/corpus/urls.txt through the real app and Reader
// extension (quick set: 390, 768, 1440), and writes a labelling pack to bench/corpus/pack/:
// data.json (each finding with its rule, text and where it was marked) and a cropped screenshot per
// finding, for people to mark correct or wrong (bench/corpus/label.html). Pages that fail to load or
// block automated browsers are recorded with the reason, not skipped silently.
//   node bench/corpus.mjs [--limit N] [extra URLs…]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, servers, APP } from '../e2e/lib.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(DIR, 'corpus', 'pack'), IMG = path.join(PACK, 'img');
fs.rmSync(PACK, { recursive: true, force: true }); fs.mkdirSync(IMG, { recursive: true });
const args = process.argv.slice(2);
const limit = args.includes('--limit') ? +args[args.indexOf('--limit') + 1] : Infinity;
const urls = [...fs.readFileSync(path.join(DIR, 'corpus', 'urls.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^https?:\/\//.test(l)).slice(0, limit), ...args.filter((a) => /^https?:/.test(a))];

const { ctx, page } = await open();
await page.goto(APP + '#/audit'); await page.evaluate(() => localStorage.setItem('conversion-studio/bench', '1'));

async function audit(url) {
  await page.goto(APP + '#/audit'); await page.evaluate(() => { localStorage.removeItem('conversion-studio/audit/pages/v1'); delete window.__csAudit; }); await page.reload();
  await page.locator('html[data-cs-reader]').waitFor({ state: 'attached', timeout: 15000 });
  if (!(await page.getByLabel('Page address').count())) await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
  const quick = page.getByRole('button', { name: /^Quick set/ }); if (await quick.count()) await quick.click();
  await page.getByLabel('Page address').fill(url);
  await page.getByRole('button', { name: 'Capture and audit' }).click();
  const results = page.getByRole('complementary', { name: 'Audit results' });
  const failed = page.getByRole('alert');
  await Promise.race([results.waitFor({ timeout: 240000 }), failed.first().waitFor({ timeout: 240000 }).then(async () => { throw new Error((await failed.first().innerText()).slice(0, 300)); })]);
  await page.waitForFunction(() => !!window.__csAudit, null, { timeout: 15000 });
  // Findings, and a crop of the screenshot around each marked area (first size it was marked at).
  return page.evaluate(async () => {
    const { cap, audit, rules } = window.__csAudit;
    const crop = async (shot, b) => {
      const bmp = await createImageBitmap(shot.image); const k = bmp.width / shot.width;
      const pad = 60, x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad), w = Math.min(shot.width - x, b.w + pad * 2), h = Math.min(shot.page.height ?? 99999, b.h + pad * 2, 700);
      const sw = Math.max(1, w * k), sh = Math.max(1, Math.min(h * k, bmp.height - y * k)); if (sh <= 1) return null;
      const scale = Math.min(1, 640 / sw); const c = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale)); const g = c.getContext('2d');
      g.drawImage(bmp, x * k, y * k, sw, sh, 0, 0, c.width, c.height);
      g.strokeStyle = '#e11d48'; g.lineWidth = 3; g.strokeRect((b.x - x) * k * scale, (b.y - y) * k * scale, b.w * k * scale, b.h * k * scale);
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
      const u8 = new Uint8Array(await blob.arrayBuffer()); let bin = ''; for (let o = 0; o < u8.length; o += 0x8000) bin += String.fromCharCode(...u8.subarray(o, o + 0x8000));
      return btoa(bin);
    };
    const out = [];
    for (const [n, i] of audit.issues.entries()) {
      const dev = Object.keys(i.boxes ?? {}).find((d) => i.boxes[d]?.length && cap.shots.some((s) => s.device === d));
      let img = null, size = null;
      if (dev) { const s = cap.shots.find((x) => x.device === dev); size = `${s.width}×${s.height}`; try { img = await crop(s, i.boxes[dev][0]); } catch { img = null; } }
      out.push({ n, id: i.id, rule: rules[n], category: i.category, severity: i.severity, title: i.title, problem: i.problem, recommendation: i.recommendation, measured: !!i.measured, experimental: !!i.experimental, scope: i.scope, devices: i.devices ?? [], size, img });
    }
    return { captureId: cap.id, url: cap.url, title: cap.title, capturedAt: cap.capturedAt, sizes: cap.shots.map((s) => s.width), failedSizes: (cap.failed ?? []).map((f) => f.error ?? String(f)), overall: audit.overall ?? null, findings: out };
  });
}

const pages = [];
for (const url of urls) {
  const t0 = Date.now();
  try {
    const r = await audit(url);
    for (const f of r.findings) { if (f.img) { const file = `${r.captureId}-${f.n}.jpg`; fs.writeFileSync(path.join(IMG, file), Buffer.from(f.img, 'base64')); f.img = `img/${file}`; } }
    pages.push({ ...r, seconds: Math.round((Date.now() - t0) / 1000) });
    console.log(`✓ ${url}: ${r.findings.length} findings (${Math.round((Date.now() - t0) / 1000)}s)`);
  } catch (e) { pages.push({ url, error: e.message.split('\n')[0] }); console.log(`✗ ${url}: ${e.message.split('\n')[0]}`); }
}
const byRule = {};
for (const p of pages) for (const f of p.findings ?? []) (byRule[f.rule] ??= { rule: f.rule, title: f.title, findings: 0, pages: 0 }).findings++;
for (const r of Object.values(byRule)) r.pages = pages.filter((p) => p.findings?.some((f) => f.rule === r.rule)).length;
const data = { format: 'conversion-studio-corpus', version: 1, generatedAt: new Date().toISOString(), pages, rules: Object.values(byRule).sort((a, b) => b.findings - a.findings) };
fs.writeFileSync(path.join(PACK, 'data.json'), JSON.stringify(data));
fs.copyFileSync(path.join(DIR, 'corpus', 'label.html'), path.join(PACK, 'index.html'));
console.log(`\n${pages.filter((p) => !p.error).length}/${pages.length} pages audited, ${pages.reduce((s, p) => s + (p.findings?.length ?? 0), 0)} findings across ${data.rules.length} rules.`);
await ctx.close(); for (const s of servers) s.close();
