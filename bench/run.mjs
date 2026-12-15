// Accuracy benchmark: captures each clean page and each page with a seeded problem through the real
// app and Reader extension, then checks that the rule for the seeded problem fires (recall) and doesn't
// fire on the clean page (false alarm). axe-core runs on the same pages for the rules both check.
// Writes bench/results.json. With --gate, fails if a seeded rule's recall falls below bench/baseline.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, servers, APP } from '../e2e/lib.mjs';
import { SEEDS, AXE_PAIRS } from './seeds.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(DIR, 'pages');
const PORT = 8126, BASE = `http://127.0.0.1:${PORT}/`;
const AXE = fs.readFileSync(path.join(DIR, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, BASE); const f = path.join(PAGES, path.basename(u.pathname) || 'landing.html');
  if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  let body = fs.readFileSync(f, f.endsWith('.html') ? 'utf8' : undefined);
  const seed = u.searchParams.get('seed');
  if (seed && SEEDS[seed]) body = SEEDS[seed].apply(body);
  r.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  r.end(body);
}).listen(PORT);

const { ctx, page } = await open();
async function audit(url) {
  // One page at a time: the audit list starts empty, so the results shown are this capture's.
  await page.goto(APP + '#/audit'); await page.evaluate(() => localStorage.removeItem('conversion-studio/audit/pages/v1')); await page.reload();
  await page.locator('html[data-cs-reader]').waitFor({ state: 'attached', timeout: 15000 });
  if (!(await page.getByLabel('Page address').count())) await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
  const quick = page.getByRole('button', { name: /^Quick set/ });
  if (await quick.count()) await quick.click();
  await page.getByLabel('Page address').fill(url);
  await page.getByRole('button', { name: 'Capture and audit' }).click();
  const results = page.getByRole('complementary', { name: 'Audit results' });
  await results.waitFor({ timeout: 180000 });
  return new Set(await results.locator('[data-rule]').evaluateAll((els) => els.map((e) => e.getAttribute('data-rule'))));
}
async function axe(url) {
  const p = await ctx.newPage(); await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(url); await p.addScriptTag({ content: AXE });
  const v = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((x) => x.id));
  await p.close(); return new Set(v);
}

const pages = ['landing', 'pricing', 'signup', 'checkout'];
const clean = {}, axeClean = {};
for (const pg of pages) { clean[pg] = await audit(`${BASE}${pg}.html`); axeClean[pg] = await axe(`${BASE}${pg}.html`); console.log(`clean ${pg}: ${[...clean[pg]].join(' ') || '(none)'}`); }
const rules = {}, pairs = {};
const pair = (rule, ours, theirs) => { const p = (pairs[rule] ??= { agree: 0, n: 0, cases: [] }); const a = ours.has(rule), b = (AXE_PAIRS[rule] ?? []).some((x) => theirs.has(x)); p.n++; if (a === b) p.agree++; else p.cases.push({ engine: a, axe: b }); };
for (const [name, s] of Object.entries(SEEDS)) {
  const r = (rules[s.rule] ??= { rule: s.rule, also: s.also ?? [], seeded: 0, found: 0, cleanFires: 0, cleanChecked: 0, misses: [] });
  for (const pg of s.pages) {
    const url = `${BASE}${pg}.html?seed=${name}`;
    const got = await audit(url);
    const hit = [s.rule, ...(s.also ?? [])].some((x) => got.has(x)), cleanHit = [s.rule, ...(s.also ?? [])].some((x) => clean[pg].has(x));
    r.seeded++; if (hit) r.found++; else r.misses.push(`${pg}?seed=${name}`);
    r.cleanChecked++; if (cleanHit) r.cleanFires++;
    if (AXE_PAIRS[s.rule]) { pair(s.rule, got, await axe(url)); pair(s.rule, clean[pg], axeClean[pg]); }
    console.log(`${name} on ${pg}: ${hit ? 'found' : 'MISSED'} ${[s.rule, ...(s.also ?? [])].join(' or ')}${cleanHit ? ' (also fires on the clean page)' : ''}`);
  }
}
const out = { generatedAt: new Date().toISOString(), pages, rules: Object.values(rules).map((r) => ({ ...r, recall: r.found / r.seeded })), axe: Object.entries(pairs).map(([rule, p]) => ({ rule, axeRules: AXE_PAIRS[rule], n: p.n, agreement: p.agree / p.n, disagreements: p.cases })) };
fs.writeFileSync(path.join(DIR, 'results.json'), JSON.stringify(out, null, 1));
console.log(`\nRecall: ${out.rules.map((r) => `${r.rule} ${r.found}/${r.seeded}`).join(', ')}\naxe-core agreement: ${out.axe.map((a) => `${a.rule} ${Math.round(a.agreement * 100)}%`).join(', ')}`);

let failed = false;
if (process.argv.includes('--gate')) {
  const base = JSON.parse(fs.readFileSync(path.join(DIR, 'baseline.json'), 'utf8'));
  for (const b of base.rules) {
    const r = out.rules.find((x) => x.rule === b.rule);
    if (!r || r.recall < b.recall) { console.error(`✗ ${b.rule}: recall ${r ? r.recall : 'missing'} is below the baseline ${b.recall}`); failed = true; }
    if (r && r.cleanFires > b.cleanFires) { console.error(`✗ ${b.rule}: fires on ${r.cleanFires} clean pages (baseline ${b.cleanFires})`); failed = true; }
  }
  if (!failed) console.log('✓ No rule fell below the benchmark baseline.');
}
await ctx.close(); srv.close(); for (const s of servers) s.close();
process.exit(failed ? 1 : 0);
