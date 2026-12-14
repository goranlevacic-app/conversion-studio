// Runs the visual hierarchy engine (src/intel/hierarchy.ts) on pages in a real browser and writes, per page,
// the prediction as JSON and a screenshot with the tiers and the predicted order drawn on it.
// Usage: [W=1440 H=900 OUT=dir] node bench/hierarchy.mjs <url, file or .txt list> [...]
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const OUT = process.env.OUT ?? 'bench/out/hierarchy';
mkdirSync(OUT, { recursive: true });
import { execSync } from 'node:child_process';
mkdirSync('bench/out', { recursive: true });
execSync('npx esbuild src/intel/hierarchy.ts --bundle --format=iife --global-name=CSH --outfile=bench/out/hierarchy.iife.js --log-level=warning');
const engine = readFileSync('bench/out/hierarchy.iife.js', 'utf8');
const targets = process.argv.slice(2).flatMap((a) => (a.endsWith('.txt') ? readFileSync(a, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [a]));
const width = Number(process.env.W ?? 1440), height = Number(process.env.H ?? 900);
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }), args: ['--no-sandbox'] });
const summary = [];
for (const [i, t] of targets.entries()) {
  const page = await browser.newPage({ viewport: { width, height } });
  const url = existsSync(t) ? pathToFileURL(t).href : t;
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    await page.waitForTimeout(1500);
    // Lazy content: scroll down and back.
    await page.evaluate(async () => { for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 12000); y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } window.scrollTo(0, 0); });
    await page.waitForTimeout(500);
    // Ids for every element, as the app's copies have.
    await page.evaluate(() => { let n = 0; document.body.querySelectorAll('*').forEach((e) => { if (!e.hasAttribute('data-cs-id')) e.setAttribute('data-cs-id', String(n++)); }); });
    await page.addScriptTag({ content: engine });
    const h = await page.evaluate(() => window.CSH.analyseHierarchy(document, window));
    // Draw the prediction over the first screen.
    await page.evaluate((h) => {
      const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2147483647';
      const col = { 1: '#e11d48', 2: '#f59e0b', 3: '#94a3b8' };
      for (const e of h.elements) { if (e.tier === 3 && !e.order) continue; const d = document.createElement('div'); d.style.cssText = `position:absolute;left:${e.box.x}px;top:${e.box.y}px;width:${e.box.w}px;height:${e.box.h}px;border:${e.tier === 1 ? 3 : 2}px solid ${col[e.tier]};box-sizing:border-box`; if (e.order) { const b = document.createElement('span'); b.textContent = e.order; b.style.cssText = `position:absolute;left:-10px;top:-10px;min-width:20px;height:20px;border-radius:10px;background:${col[e.tier]};color:#fff;font:700 12px/20px system-ui;text-align:center`; d.appendChild(b); } layer.appendChild(d); }
      document.body.appendChild(layer);
    }, h);
    const name = String(i).padStart(2, '0');
    await page.screenshot({ path: `${OUT}/${name}.png` });
    const top = h.elements.slice(0, 8).map((e) => ({ kind: e.kind, label: e.label, prominence: e.prominence, tier: e.tier, order: e.order }));
    writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ url: t, flags: h.flags, passed: h.passed, top, counts: { elements: h.elements.length, primary: h.elements.filter((e) => e.tier === 1).length, secondary: h.elements.filter((e) => e.tier === 2).length } }, null, 1));
    summary.push({ i: name, url: t, flags: h.flags.map((f) => f.id), primary: top.filter((e) => e.tier === 1).map((e) => `${e.kind}:${e.label.slice(0, 30)}`) });
    console.log(name, t.slice(0, 60), '| flags:', h.flags.map((f) => f.id).join(',') || '-', '| primary:', top.filter((e) => e.tier === 1).map((e) => `${e.kind}:${e.label.slice(0, 24)}`).join(' / '));
  } catch (e) { console.log(String(i).padStart(2, '0'), t, 'FAILED', e.message.split('\n')[0]); summary.push({ url: t, error: e.message.split('\n')[0] }); }
  await page.close();
}
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 1));
await browser.close();
