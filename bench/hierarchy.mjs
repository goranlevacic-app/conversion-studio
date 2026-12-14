// Runs the design analyses (src/intel: visual hierarchy and composition) on pages in a real browser and writes,
// per page, the results as JSON and screenshots with each drawn on the page (NN.png hierarchy, NN-comp.png composition).
// Usage: [W=1440 H=900 OUT=dir] node bench/hierarchy.mjs <url, file or .txt list> [...]
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const OUT = process.env.OUT ?? 'bench/out/hierarchy';
mkdirSync(OUT, { recursive: true });
import { execSync } from 'node:child_process';
mkdirSync('bench/out', { recursive: true });
execSync('npx esbuild src/intel/bench-entry.ts --bundle --format=iife --global-name=CSH --outfile=bench/out/hierarchy.iife.js --log-level=warning');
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
    // Composition, drawn on a clean page.
    const c = await page.evaluate(() => { document.querySelectorAll('body > div[style*="2147483647"]').forEach((x) => x.remove()); const h = window.CSH.analyseHierarchy(document, window); return window.CSH.analyseComposition(document, window, h); });
    await page.evaluate((c) => {
      const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2147483647';
      const add = (css, text) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;box-sizing:border-box;' + css; if (text) { d.textContent = text; } layer.appendChild(d); return d; };
      if (c.grid) { const cw = (c.grid.width - (c.grid.columns - 1) * c.grid.gutter) / c.grid.columns; for (let k = 0; k < c.grid.columns; k++) add(`left:${c.grid.left + k * (cw + c.grid.gutter)}px;top:0;width:${cw}px;height:${c.page.h}px;background:rgba(244,63,94,.07);border-left:1px solid rgba(244,63,94,.25);border-right:1px solid rgba(244,63,94,.25)`); }
      for (const s of c.sections) add(`left:${s.box.x + 2}px;top:${s.box.y + 2}px;width:${s.box.w - 4}px;height:${s.box.h - 4}px;border:2px dashed rgba(37,99,235,.55)`).appendChild(Object.assign(document.createElement('span'), { textContent: `${s.label.slice(0, 30)} · pad ${s.padTop}/${s.padBottom} · ${Math.round(s.coverage * 100)}%`, style: 'position:absolute;left:4px;top:4px;background:#2563eb;color:#fff;font:600 11px/16px system-ui;padding:0 4px;border-radius:3px' }));
      for (const g of c.gaps) add(`left:${g.x - 2}px;top:${g.y}px;width:3px;height:${g.px}px;background:${g.onScale ? 'rgba(16,185,129,.8)' : 'rgba(239,68,68,.9)'}`);
      for (const m of c.nearMisses) { const el = document.querySelector(`[data-cs-id="${m.el}"]`); if (!el) continue; const r = el.getBoundingClientRect(); add(`left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;border:2px solid #ef4444`); add(`left:${m.line}px;top:${r.top + scrollY - 12}px;width:1px;height:${r.height + 24}px;background:#ef4444`); }
      for (const p of c.proximity) { const el = document.querySelector(`[data-cs-id="${p.heading}"]`); if (!el) continue; const r = el.getBoundingClientRect(); add(`left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;border:2px solid #f59e0b`); }
      add(`left:${c.balance.cx - 10}px;top:${c.balance.cy - 10}px;width:20px;height:20px;border:3px solid #7c3aed;border-radius:50%`);
      document.body.appendChild(layer);
    }, c);
    await page.screenshot({ path: `${OUT}/${name}-comp.png` });
    // Typography and colour, on a clean page (timed: colour reads every element).
    const tc = await page.evaluate(() => { document.querySelectorAll('body > div[style*="2147483647"]').forEach((x) => x.remove()); const h = window.CSH.analyseHierarchy(document, window); const t0 = performance.now(); const t = window.CSH.analyseTypography(document, window, h); const t1 = performance.now(); const c = window.CSH.analyseColour(document, window, h); const t2 = performance.now();
      return { t: { flags: t.flags, passed: t.passed, body: t.body, families: t.families.slice(0, 5), weights: t.weights, sizes: t.sizes.map((s) => ({ px: s.px, share: s.share, roles: s.roles, onScale: s.onScale, proposed: s.proposed })), scale: t.scale, headings: t.headings, measure: t.measure, lowContrast: t.lowContrast }, c: { flags: c.flags, passed: c.passed, groups: c.groups.map((g) => ({ hex: g.hex, role: g.role, why: g.roleWhy, area: g.area, text: g.text, cta: g.ctaFills, members: g.members.length })), harmony: c.harmony, states: c.states, imageShare: c.imageShare }, ms: [Math.round(t1 - t0), Math.round(t2 - t1)] }; });
    const cp = await page.evaluate(() => { const h = window.CSH.analyseHierarchy(document, window); const t0 = performance.now(); const p = window.CSH.analyseComponents(document, window, h); return { ms: Math.round(performance.now() - t0), counts: p.counts, radii: p.radii, flags: p.flags, passed: p.passed, variants: p.variants.map((v) => ({ id: v.id, type: v.type, count: v.count, sample: v.sample, sig: v.sig, merge: v.mergeInto, diff: v.diff, hover: v.hover, focus: v.focus })) }; });
    const dec = await page.evaluate((url) => { const C = window.CSH; const h = C.analyseHierarchy(document, window); const t0 = performance.now(); const r = C.analyseDecisions(document, window, { h, c: C.analyseComposition(document, window, h), t: C.analyseTypography(document, window, h), k: C.analyseColour(document, window, h), p: C.analyseComponents(document, window, h) }, url); return { ms: Math.round(performance.now() - t0), context: r.context, decisions: r.decisions.map((d) => ({ role: d.role, label: d.label.slice(0, 60), status: d.status, facts: d.facts, answers: d.answers.map((a) => `${a.q}:${a.verdict}:${a.basis}: ${a.text}`), recs: d.recommendations.map((x) => `${x.id} [${x.confidence.level}] ${x.problem}`) })) }; }, url);
    // Proposals: apply each one's first alternative on its own, re-analyse, record what moved, then undo it.
    const prop = await page.evaluate((url) => {
      const C = window.CSH, audit = { issues: [], passes: [] };
      const t0 = performance.now(); const base = C.analyseAll(document, window, audit, url, {}, { focus: false }); const props = C.buildProposals(document, window, base);
      const out = [];
      for (const p of props) {
        const alt = p.alternatives[0]; const undo = [];
        for (const e of alt.edits) { const n = document.querySelector(`[data-cs-id="${e.el}"]`); if (!n) continue; for (const [k, v] of Object.entries(e.styles)) { undo.push([n, k, n.style.getPropertyValue(k), n.style.getPropertyPriority(k)]); n.style.setProperty(k, v, 'important'); } }
        const after = C.analyseAll(document, window, audit, url, {}, { focus: false }); const d = C.diffSnapshots(base, after);
        for (const [n, k, v, pr] of undo.reverse()) { if (v) n.style.setProperty(k, v, pr); else n.style.removeProperty(k); }
        out.push({ id: p.id, alt: alt.label, edits: alt.edits.length, overall: [d.overall.before, d.overall.after], moved: d.scores.filter((x) => x.delta).map((x) => `${x.id} ${x.delta > 0 ? '+' : ''}${x.delta}`), resolved: d.resolved.map((f) => f.id), added: d.added.map((f) => f.id), changed: d.changed.map((c) => c.to), decisionsResolved: d.decisions.resolved, worse: d.metrics.filter((m) => m.better === false).map((m) => m.id), better: d.metrics.filter((m) => m.better === true).map((m) => m.id) });
      }
      return { ms: Math.round(performance.now() - t0), count: props.length, results: out };
    }, url);
    writeFileSync(`${OUT}/${String(i).padStart(2, '0')}-proposals.json`, JSON.stringify(prop, null, 1));
    writeFileSync(`${OUT}/${String(i).padStart(2, '0')}-decisions.json`, JSON.stringify(dec, null, 1));
    writeFileSync(`${OUT}/${String(i).padStart(2, '0')}-comp-lib.json`, JSON.stringify(cp, null, 1));
    tc.cp = { flags: cp.flags.map((f) => f.id), counts: cp.counts, ms: cp.ms };
    writeFileSync(`${OUT}/${String(i).padStart(2, '0')}-type.json`, JSON.stringify(tc, null, 1));
    const top = h.elements.slice(0, 8).map((e) => ({ kind: e.kind, label: e.label, prominence: e.prominence, tier: e.tier, order: e.order }));
    writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ url: t, flags: h.flags, passed: h.passed, composition: { flags: c.flags, passed: c.passed, grid: c.grid, rhythm: { ...c.rhythm, values: undefined }, balance: { ...c.balance, cells: undefined }, density: c.density, sections: c.sections.map((s) => ({ label: s.label, pad: [s.padTop, s.padBottom], coverage: s.coverage })) }, top, counts: { elements: h.elements.length, primary: h.elements.filter((e) => e.tier === 1).length, secondary: h.elements.filter((e) => e.tier === 2).length } }, null, 1));
    summary.push({ i: name, url: t, flags: h.flags.map((f) => f.id), comp: c.flags.map((f) => f.id), type: tc.t.flags.map((f) => f.id), colour: tc.c.flags.map((f) => f.id), components: tc.cp.flags, componentCounts: tc.cp.counts, componentMs: tc.cp.ms, pageType: dec.context.pageType.value + ' ' + dec.context.pageType.confidence, goal: dec.context.goal.value, decisions: dec.decisions.map((d) => `${d.role}:${d.status}:${d.recs.length}`), proposals: prop.results.map((r) => `${r.id}:${r.overall[0]}→${r.overall[1]}`), proposalMs: prop.ms, scale: `${tc.t.scale.ratioName} ${Math.round(tc.t.scale.fit * 100)}%`, primaryColour: tc.c.groups.find((g) => g.role === 'primary')?.hex, ms: tc.ms, grid: c.grid && `${c.grid.columns}col/${c.grid.gutter}px ${Math.round(c.grid.explained * 100)}%`, primary: top.filter((e) => e.tier === 1).map((e) => `${e.kind}:${e.label.slice(0, 30)}`) });
    console.log(name, t.slice(0, 60), '| comp:', c.flags.map((f) => f.id).join(',') || '-', c.grid ? `grid ${c.grid.columns}/${c.grid.gutter} ${Math.round(c.grid.explained * 100)}%` : 'no grid', `rhythm ${c.rhythm.base}px ${Math.round(c.rhythm.onScale * 100)}% ${c.rhythm.distinct}`, `sections ${c.sections.length}`, `bal ${c.balance.offsetX.toFixed(2)}`, `dens ${c.density.firstScreen}`, '| flags:', h.flags.map((f) => f.id).join(',') || '-', '| primary:', top.filter((e) => e.tier === 1).map((e) => `${e.kind}:${e.label.slice(0, 24)}`).join(' / '));
  } catch (e) { console.log(String(i).padStart(2, '0'), t, 'FAILED', e.message.split('\n')[0]); summary.push({ url: t, error: e.message.split('\n')[0] }); }
  await page.close();
}
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 1));
await browser.close();
