// End-to-end tests in real Chrome with the Reader extension loaded (run in CI after `npm run build`).
// Serves the built app (dist/) on :8123 and a test site with planted problems (e2e/site/) on :8124.
//   node e2e/run.mjs            all scenarios
//   node e2e/run.mjs audit      one scenario by name
// Browser: Playwright's Chromium (npx playwright-core install chromium), or CHROME_PATH. Screenshots of failures go to e2e/out/.
import path from 'node:path';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import { open, servers, APP, SITE_URL, OUT, posthogCalls, aiCalls, fakePosthog } from './lib.mjs';
import { fakeSupabase, FAKE_SB, ANON_KEY, SESSION, jobs, objects, logs as hostedLogs } from './fake-supabase.mjs';

export // The sidebar's workspace links.
const nav = (page, name) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click();
// Design analysis is the second tab of a page's review (Page audits → Review: Design analysis).
const designAnalysis = async (page) => { await nav(page, 'Page audits'); await page.getByRole('radiogroup', { name: 'Review' }).getByRole('radio', { name: 'Design analysis' }).click(); };

const axeHere = async (page, label) => {
  await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
  const v = await page.evaluate(async () => (await window.axe.run({ exclude: [['iframe']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] })).violations.map((x) => `${x.id} (${x.nodes.length}): ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(', ')}`));
  assert.deepEqual(v, [], `${label}: no WCAG 2.2 AA violations`);
};

async function freshLanding(page) {
  await page.goto(APP); await page.evaluate(() => { localStorage.clear(); indexedDB.deleteDatabase('conversion-studio-captures'); }); await page.goto(APP + '?v=' + Date.now());
  await page.getByRole('heading', { level: 1, name: 'Design decisions you can explain.' }).waitFor({ timeout: 15000 });
}

const scenarios = {
  // The sample project: opened from #/sample into its own labelled project, with real audits, design
  // analysis on its self-contained page copy, and seeded decisions; opening it again doesn't duplicate it.
  // First run, three paths, each from a cleared browser on the landing page to the first finding. The checklist
  // ticks from real work only; in the sample it walks finding → decision → test and counts as practice.
  async onboardSample({ page }) {
    await freshLanding(page);
    await page.getByRole('link', { name: 'Explore a sample project' }).first().click();
    const gs = page.getByRole('region', { name: 'Getting started' });
    await gs.waitFor({ timeout: 30000 });
    await gs.getByText(/Done in the sample: Open a page or design/).waitFor({ timeout: 30000 });
    assert.match(await gs.innerText(), /You’re in the sample project/);
    assert.match(await gs.innerText(), /0 of 4 done on your own work/);
    await axeHere(page, 'Checklist (sample)');
    // Finding: "Show me" opens Page audits; opening a finding ticks it.
    await gs.getByRole('button', { name: 'Show me' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 20000 });
    await results.locator('button[data-rule]').first().click();
    await page.getByRole('note', { name: /What “(Measured|Judged)” means/ }).waitFor({ timeout: 5000 });
    await gs.getByText(/Done in the sample: Read a finding/).waitFor({ timeout: 5000 });
    // Decision: made on that finding, accepted.
    await results.getByRole('button', { name: 'Make a decision…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Record a decision' });
    await dlg.getByRole('radio', { name: 'Accepted' }).click();
    await dlg.getByRole('button', { name: 'Save decision' }).click();
    await gs.getByText(/Done in the sample: Record a decision/).waitFor({ timeout: 5000 });
    // Test: planned for that decision.
    await gs.getByRole('button', { name: 'Show me' }).click();
    await page.getByRole('button', { name: 'Plan a test…' }).first().click();
    await page.getByRole('button', { name: 'Save plan' }).click();
    await gs.getByText(/That’s the whole loop/).waitFor({ timeout: 5000 });
    assert.match(await gs.innerText(), /0 of 4 done on your own work/, 'the sample never counts as your own work');
    await page.screenshot({ path: path.join(OUT, 'onboard-sample.png') });
    // Labels from sample pages never reach rule accuracy.
    await page.goto(APP + '#/audit'); await results.waitFor({ timeout: 20000 });
    await results.locator('button[data-rule]').first().click();
    await results.getByText(/Not on sample pages/).waitFor();
    // Try your own page: leaves the sample for a project of your own.
    await gs.getByRole('button', { name: 'Capture a live page' }).click();
    await page.getByLabel('Page address').waitFor();
    assert.doesNotMatch(await page.locator('header').innerText(), /Sample:/);
    // Closing it: Help opens it again.
    await gs.getByRole('button', { name: 'Close the getting-started checklist' }).click();
    assert.equal(await gs.count(), 0);
    await page.getByRole('button', { name: 'Help' }).first().click();
    await page.getByRole('button', { name: 'Show the getting-started checklist' }).click();
    await gs.waitFor();
  },
  async onboardFigma({ page }) {
    const { screenClipboard } = await import('./figmaClip.mjs');
    await freshLanding(page);
    await page.getByRole('link', { name: 'Open the app' }).first().click();
    const q = page.getByRole('dialog', { name: 'What do you want to check first?' });
    await q.waitFor({ timeout: 15000 });
    await axeHere(page, 'First question');
    assert.match(await q.innerText(), /A Figma design[\s\S]*no account, plugin or token/);
    await q.getByRole('button', { name: /^A Figma design/ }).click();
    await page.getByRole('heading', { name: 'Import from Figma' }).waitFor();
    const gs = page.getByRole('region', { name: 'Getting started' });
    assert.match(await gs.innerText(), /Import from Figma/);
    await page.evaluate((h) => { const dt = new DataTransfer(); dt.setData('text/html', h); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, screenClipboard());
    await page.getByRole('dialog', { name: 'Import frames from Figma?' }).getByRole('button', { name: 'Import and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 30000 });
    await gs.getByText(/Done: Open a page or design/).first().waitFor({ timeout: 5000 });
    assert.match(await gs.innerText(), /1 of 4 done on your own work/);
    await results.locator('button[data-rule]').first().click();
    await gs.getByText(/Done: Read a finding/).first().waitFor({ timeout: 5000 });
    await axeHere(page, 'Checklist (Figma path)');
  },
  async onboardLive({ page }) {
    await freshLanding(page);
    await page.getByRole('link', { name: 'Open the app' }).first().click();
    const q = page.getByRole('dialog', { name: 'What do you want to check first?' });
    await q.waitFor({ timeout: 15000 });
    assert.match(await q.innerText(), /A live page[\s\S]*(Reader extension in desktop Chrome, or a free account|nothing for a quick review at a desktop and a phone size)/);
    await q.getByRole('button', { name: /^A live page/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}index.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 180000 });
    const gs = page.getByRole('region', { name: 'Getting started' });
    await gs.getByText(/Done: Open a page or design/).first().waitFor({ timeout: 5000 });
    // Phone width: the checklist fits and stays out of the way.
    await page.setViewportSize({ width: 390, height: 844 });
    // Phones: it floats, collapsed until opened, so it never covers the work.
    const fl = page.locator('[data-checklist="floating"]');
    await fl.waitFor();
    assert.equal(await fl.locator('[id^="gs-body"]').count(), 0, 'starts collapsed');
    await fl.getByRole('button', { name: /Getting started/ }).click();
    const box = await fl.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'the checklist fits a phone screen');
    await axeHere(page, 'Checklist open (phone)');
    await fl.getByRole('button', { name: /Getting started/ }).click();
    assert.equal(await fl.locator('[id^="gs-body"]').count(), 0, 'it collapses');
    await axeHere(page, 'Checklist collapsed (phone)');
  },
  // The landing page: first visits only; its links open the sample project or the app; the app's pictures and meta tags.
  async landing({ page }) {
    const fresh = async () => { await page.goto(APP); await page.evaluate(() => localStorage.clear()); await page.goto(APP + '?v=' + Date.now()); };
    await fresh();
    await page.getByRole('heading', { level: 1, name: 'Design decisions you can explain.' }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'), 'https://goranlevacic-app.github.io/conversion-studio/landing/og.png');
    for (const src of ['landing/overview.jpg', 'landing/og.png', 'sample/report.html']) assert.equal((await page.request.get(APP + src)).status(), 200, src);
    await axeHere(page, 'Landing page');
    await page.screenshot({ path: path.join(OUT, 'landing.png'), fullPage: true });
    await page.getByRole('link', { name: 'Explore a sample project' }).first().click();
    await page.getByText('This is the sample project').first().waitFor({ timeout: 30000 });
    assert.equal(await page.locator('#landing').count(), 0);
    await fresh();
    await page.getByRole('link', { name: 'Open the app' }).first().click();
    await page.getByRole('dialog').first().waitFor({ timeout: 15000 });
    assert.notEqual(new URL(page.url()).hash, '#/start', 'the start link is not left in the address');
    // Anyone who has used the app goes straight in.
    await page.evaluate(() => localStorage.setItem('conversion-studio/onboarded/v1', '1'));
    await page.goto(APP + '?v=' + Date.now());
    await page.getByRole('navigation', { name: 'Main' }).first().waitFor({ timeout: 15000 });
    assert.equal(await page.locator('#landing').count(), 0);
    // Help links the landing page (?about), for people who have used the app; its links still work.
    await page.getByRole('button', { name: 'Help' }).first().click();
    assert.match(await page.getByRole('link', { name: 'What is Conversion Studio?' }).getAttribute('href'), /\?about$/);
    await page.goto(APP + '?about');
    await page.getByRole('heading', { level: 1, name: 'Design decisions you can explain.' }).waitFor({ timeout: 15000 });
    await page.getByRole('link', { name: 'Open the app' }).first().click();
    await page.getByRole('navigation', { name: 'Main' }).first().waitFor({ timeout: 15000 });
    assert.doesNotMatch(page.url(), /about/, 'the about link is not left in the address');
  },
  async sampleProject({ page }) {
    await page.goto(APP + '#/sample');
    await page.getByRole('heading', { name: 'This is the sample project' }).or(page.getByText('This is the sample project')).first().waitFor({ timeout: 30000 });
    const main = page.locator('main');
    assert.match(await main.innerText(), /Sample: Northwind Notes/);
    await axeHere(page, 'Sample project overview');
    await page.screenshot({ path: path.join(OUT, 'sample-project.png') });
    await nav(page, 'Page audits');
    const pages = page.getByRole('region', { name: /Pages/ }).or(page.locator('aside')).first();
    await page.getByRole('button', { name: /^Page: / }).click({ timeout: 15000 });
    await page.getByRole('menuitem', { name: /Pricing: Northwind Notes/ }).waitFor({ timeout: 15000 });
    await page.keyboard.press('Escape');
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 20000 });
    assert.match(await page.getByRole('complementary', { name: 'Audit results' }).innerText(), /contrast/i);
    await designAnalysis(page);
    const f = page.frameLocator('iframe[title^="Page copy for analysis"]');
    await f.locator('#cs-intel').waitFor({ state: 'attached', timeout: 20000 });
    const bg = await f.locator('a.btn.teal').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    assert.equal(bg, 'rgb(15, 118, 110)', 'the page copy is styled without the (fictional) site');
    await nav(page, 'Decisions');
    // One row per problem: the same rule on several pages is one row (R3).
    const bc = page.getByTestId('backlog-count'); await bc.waitFor({ timeout: 20000 });
    console.log(`  backlog: ${await bc.innerText()}`);
    const titles = await page.locator('main ol > li button[aria-expanded] span.block.text-sm.font-medium').allInnerTexts();
    { const clean = titles.map((t) => t.replace(/\s*\d+ comments?$/, '').trim()); const dup = clean.filter((t, i) => clean.indexOf(t) !== i); assert.deepEqual(dup, [], 'no duplicate titles in the backlog'); }
    await axeHere(page, 'Grouped backlog (sample)');
    await page.getByRole('radio', { name: 'Decisions' }).click();
    assert.match(await main.innerText(), /One main action in the first screen/);
    // Every test in one list (R4).
    await page.getByRole('radio', { name: 'Tests' }).click();
    await page.getByRole('list', { name: 'Tests' }).waitFor({ timeout: 10000 });
    await axeHere(page, 'Tests (sample)');
    // The project report: summary, decisions with before/after, tests, then pages as appendices; previewed first (R8).
    await nav(page, 'Reports');
    const t0 = Date.now();
    await page.getByRole('region', { name: 'Project report' }).getByRole('button', { name: 'Preview report' }).click();
    const pv = page.getByRole('dialog', { name: /^Preview:/ }); await pv.waitFor({ timeout: 60000 });
    const doc = page.frameLocator('iframe[title^="Report preview"]');
    await doc.locator('#summary').waitFor();
    console.log(`  report preview: ${((Date.now() - t0) / 1000).toFixed(1)} s with the design analysis for 3 pages`);
    const sum = await doc.locator('#summary').innerText();
    for (const h of ['Summary', 'Decisions', 'Tests', 'Appendices', 'Fix first']) assert.match(sum, new RegExp(h), `the summary has ${h}`);
    assert.match(sum, /A\/B: one main action vs three/, 'the sample test is in the report');
    assert.match(sum, /sample project/i, 'the sample is marked');
    await page.waitForTimeout(400); await axeHere(page, 'Report preview');
    await page.keyboard.press('Escape');
    // Share is one click from any workspace (R15).
    await page.getByRole('button', { name: /^Share(d)?$/ }).click();
    await page.getByRole('dialog', { name: /^Share and sync/ }).waitFor(); await page.waitForTimeout(500);
    await axeHere(page, 'Share and sync');
    await page.keyboard.press('Escape');
    // Opening it again switches to it instead of making a second copy.
    await page.goto(APP + '#/sample'); await page.waitForTimeout(1500);
    const n = await page.evaluate(() => JSON.parse(localStorage.getItem('conversion-studio/projects/v1')).items.filter((p) => p.sample).length);
    assert.equal(n, 1);
    // Target sizes (WCAG 2.5.8) where the UX audit found failures: the Paywall studio at 1024px, Design System.
    await page.goto(APP + '#/system'); await page.waitForTimeout(1500);
    await axeHere(page, 'Design System (sample)');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(APP + '#/design'); await page.waitForTimeout(1500);
    await axeHere(page, 'Paywall studio at 1024px');
    await page.setViewportSize({ width: 1440, height: 900 });
    // The sample has a mapped sign-up flow.
    await page.goto(APP + '#/flows');
    await page.getByText('Sample: start a free trial').first().waitFor({ timeout: 15000 });
    assert.match(await page.locator('#main').innerText(), /3 screens · 2 connections/);
  },
  // PostHog sample data: every PostHog feature without an account, marked as made up, never counted in calibration.
  async sample({ page }) {
    await scenarios.audit({ page });
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Data' }).click();
    await page.getByRole('button', { name: 'Use sample data' }).click();
    const note = page.getByRole('note').filter({ hasText: 'Sample data, not a real project' });
    await note.waitFor();
    await axeHere(page, 'PostHog sample data');
    await page.getByLabel('Conversion event (optional)').fill('signed_up');
    await page.getByRole('button', { name: 'Import page traffic' }).click();
    await page.getByText(/PostHog sample data \(made up\) · last 30 days/).first().waitFor({ timeout: 15000 });
    assert.equal(posthogCalls.length, 0, 'nothing went to a PostHog server');
    // Clicks follow the page's own buttons and links.
    await designAnalysis(page);
    await page.frameLocator('iframe[title^="Page copy for analysis"]').locator('#cs-intel').waitFor({ state: 'attached', timeout: 20000 });
    const real = page.getByRole('complementary', { name: 'Design intelligence' }).getByRole('region', { name: 'Real clicks' });
    await real.getByRole('button', { name: 'Load sample clicks' }).click();
    await real.getByRole('note').filter({ hasText: 'these clicks are made up' }).waitFor({ timeout: 15000 });
    assert.match(await real.innerText(), /The prediction (agrees with|partly agrees with|differs from) real clicks/);
    assert.match(await real.innerText(), /Underestimated/);
    assert.match(await real.innerText(), /PostHog sample data \(made up\), last 30 days/);
    await page.screenshot({ path: path.join(OUT, 'sample-clicks.png') });
    await nav(page, 'Learn');
    await page.getByRole('radio', { name: 'Prediction accuracy' }).click();
    assert.match(await page.getByRole('region', { name: /Attention model against real clicks/ }).innerText(), /No pages checked yet/, 'sample clicks are not counted');
    // Before/after around the sample ship date shows the made-up lift.
    await page.evaluate(() => {
      const pid = JSON.parse(localStorage.getItem('conversion-studio/projects/v1') ?? '{}').activeId, now = new Date().toISOString();
      localStorage.setItem('conversion-studio/decisions/v1', JSON.stringify([{ id: 'd1', projectId: pid, title: 'One main action', rationale: '', findings: [{ key: 'k', source: { kind: 'audit', refId: 'x', label: 'Home', url: 'http://127.0.0.1:8124/index.html' }, rule: 'r', title: 't', category: 'Visual hierarchy', severity: 'major', evidence: 'heuristic', problem: '', recommendation: '' }], status: 'shipped', history: [], createdAt: now, updatedAt: now }]));
      localStorage.setItem('conversion-studio/experiments/v1', JSON.stringify([{ id: 'e1', projectId: pid, name: 'Before/after: one main action', decisionId: 'd1', hypothesis: { change: 'x', audience: '', metric: 'sign-ups', expected: '' }, design: 'before-after', plan: { baseline: 0.04, mde: 0.2, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 900, allocation: 1 }, arms: [{ name: 'Before', visitors: 0, conversions: 0 }, { name: 'After', visitors: 0, conversions: 0 }], status: 'running', createdAt: now, startedAt: now }]));
    });
    await page.reload();
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Tests' }).click();
    await page.getByRole('button', { name: 'Fill from PostHog' }).click();
    const fill = page.getByRole('group', { name: 'Fill both periods from PostHog' });
    await fill.getByRole('button', { name: 'Use that date' }).click();
    await fill.getByLabel('Event name').fill('signed_up');
    await fill.getByRole('button', { name: 'Fill' }).click();
    await page.getByRole('note').filter({ hasText: 'Filled from PostHog sample data' }).waitFor({ timeout: 15000 });
    assert.match(await page.locator('main').innerText(), /after period converted better/i);
    await axeHere(page, 'Experiment filled from sample data');
    await page.screenshot({ path: path.join(OUT, 'sample-experiment.png') });
    await page.evaluate(() => localStorage.removeItem('conversion-studio/posthog/sample/v1'));
  },
  // Predicted vs real: clicks from PostHog against the predicted hierarchy, a CSV import, calibration in
  // Learn, and a before/after experiment filled from PostHog around the ship date.
  async reality({ page }) {
    await scenarios._posthogConnect({ page });
    await scenarios.audit({ page });
    await designAnalysis(page);
    const f = page.frameLocator('iframe[title^="Page copy for analysis"]');
    await f.locator('#cs-intel').waitFor({ state: 'attached', timeout: 20000 });
    const side = page.getByRole('complementary', { name: 'Design intelligence' });
    const real = side.getByRole('region', { name: 'Real clicks' });
    await real.getByRole('button', { name: 'Load from PostHog' }).click();
    const verdict = real.getByRole('status');
    await verdict.waitFor({ timeout: 20000 });
    assert.match(await verdict.innerText(), /The prediction (agrees with|partly agrees with|differs from) real clicks \(Spearman’s ρ -?[\d.]+ over \d+ elements: those clicked and as many of the top predicted\)/);
    const q = posthogCalls.filter((c) => /GROUP BY text, href/.test(c.body?.query?.query ?? '')).at(-1).body.query.query;
    assert.match(q, /properties\.\$pathname IN \('\/index\.html', '\/index\.html\/'\)/, 'clicks are asked for this page');
    assert.match(q, /properties\.\$device_type = 'Desktop'/, 'and for the captured size’s device');
    const text = await real.innerText();
    assert.match(text, /Start free/); assert.match(text, /1,800 page views/);
    assert.match(text, /The prediction differs from real clicks/, 'Watch video and Pricing get far more clicks than predicted');
    assert.match(text, /Underestimated Watch video: predicted \d+, yet 31% of clicks/);
    await real.getByText(/Clicks on things not in this capture/).click();
    assert.match(await real.innerText(), /Cookie settings/);
    await page.getByRole('complementary', { name: 'Hierarchy' }).getByLabel('Real clicks (green)').check();
    await f.locator('[data-cs-click="Start free"]').waitFor({ state: 'attached' });
    await page.screenshot({ path: path.join(OUT, 'reality-clicks.png') });
    await axeHere(page, 'Real clicks panel');
    // A CSV replaces it for the same page and device.
    await real.locator('input[type=file]').setInputFiles({ name: 'clicks.csv', mimeType: 'text/csv', buffer: Buffer.from('Element,Clicks\nStart free,10\nBook a demo,5') });
    await real.getByText(/Too little to judge/).waitFor();
    await real.getByText(/clicks\.csv/).waitFor();
    // Calibration counted the PostHog check (enough data); the CSV one was too small to count.
    await nav(page, 'Learn');
    await page.getByRole('radio', { name: 'Prediction accuracy' }).click();
    const cal = page.getByRole('region', { name: /Attention model against real clicks/ });
    assert.match(await cal.innerText(), /1 of 5 pages checked/);
    assert.match(await cal.innerText(), /index\.html/);
    await page.screenshot({ path: path.join(OUT, 'reality-calibration.png') });
    await axeHere(page, 'Prediction accuracy');
    // A before/after experiment for a shipped decision, filled from PostHog.
    const ship = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
    fakePosthog.ship = ship;
    await page.evaluate(({ ship }) => {
      const pid = JSON.parse(localStorage.getItem('conversion-studio/projects/v1') ?? '{}').activeId;
      const now = new Date().toISOString();
      localStorage.setItem('conversion-studio/decisions/v1', JSON.stringify([{ id: 'd1', projectId: pid, title: 'One main action', rationale: '', findings: [{ key: 'k', source: { kind: 'audit', refId: 'x', label: 'Home', url: 'http://127.0.0.1:8124/index.html' }, rule: 'hi-competing', title: '3 actions compete', category: 'Visual hierarchy', severity: 'major', evidence: 'heuristic', problem: '', recommendation: '' }], status: 'shipped', history: [], createdAt: now, updatedAt: now }]));
      localStorage.setItem('conversion-studio/experiments/v1', JSON.stringify([{ id: 'e1', projectId: pid, name: 'Before/after: one main action', decisionId: 'd1', hypothesis: { change: 'keep one filled button', audience: '', metric: 'sign-ups', expected: '' }, design: 'before-after', plan: { baseline: 0.04, mde: 0.2, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 150, allocation: 1 }, arms: [{ name: 'Before', visitors: 0, conversions: 0 }, { name: 'After', visitors: 0, conversions: 0 }], status: 'running', createdAt: now, startedAt: ship + 'T09:00:00Z' }]));
    }, { ship });
    await page.reload();
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Tests' }).click();
    await page.getByRole('button', { name: 'Fill from PostHog' }).click();
    const fs_ = page.getByRole('group', { name: 'Fill both periods from PostHog' });
    assert.equal(await fs_.getByLabel('Page path').inputValue(), '/index.html', 'the page comes from the decision’s finding');
    await fs_.getByLabel('Event name').fill('signed_up');
    await fs_.getByRole('button', { name: 'Fill' }).click();
    await page.getByText(/Both periods filled from PostHog/).waitFor({ timeout: 20000 });
    assert.equal(await page.getByLabel('Before visitors').inputValue(), '2000');
    assert.equal(await page.getByLabel('After conversions').inputValue(), '126');
    const periods = posthogCalls.filter((c) => /AS visitors/.test(c.body?.query?.query ?? '')).slice(-2).map((c) => c.body.query.query);
    const before = periods.find((x) => x.includes(`< toDateTime('${ship} 00:00:00')`));
    assert.ok(before, 'the before period ends on the ship day (exclusive)');
    assert.ok(periods.some((x) => !x.includes(`'${ship} 00:00:00'`) && /event = 'signed_up'/.test(x)), 'the after period starts the day after');
    assert.match(await page.locator('main').innerText(), /From PostHog: sessions that viewed \/index\.html/);
    assert.match(await page.locator('main').innerText(), /Not enough data yet: each period needs/, 'a before/after result below the planned sample is not called');
    await page.getByRole('button', { name: 'Fill from PostHog' }).click();
    await axeHere(page, 'Fill from PostHog');
  },
  // Connects the PostHog stand-in through the extension (used by scenarios that query PostHog).
  async _posthogConnect({ page }) {
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Data' }).click();
    await page.getByLabel('PostHog cloud').selectOption('custom');
    await page.getByLabel('Address').fill('http://127.0.0.1:8125');
    await page.getByLabel('Project ID').fill('7');
    await page.getByLabel('Personal API key').fill('phx_e2e_test_key_123456');
    await page.getByRole('button', { name: 'Connect PostHog' }).click();
    await page.getByText(/key …3456/).waitFor({ timeout: 10000 });
    await page.goto(APP + '#/audit');
  },
  // The full design report (phase 9): design sections, proposals with the predicted change, original and
  // proposed pictures (captured again with the proposals applied), roadmap by effort and impact, testing plan; HTML and JSON.
  async report({ page }) {
    await scenarios.audit({ page });
    await nav(page, 'Reports');
    const sec = page.getByRole('region', { name: 'Project report' });
    await sec.getByRole('checkbox', { name: /Original and proposed pictures/ }).check();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), sec.getByRole('button', { name: 'Download HTML' }).click()]);
    const html = fs.readFileSync(await dl.path(), 'utf8');
    for (const h of ['Design quality', 'Visual hierarchy', 'Composition and layout', 'Typography', 'Colour', 'Components', 'Element intent', 'Roadmap by effort and impact', 'Testing plan', 'Sample size for an A/B test']) assert.ok(html.includes(`<h3>${h}`) || html.includes(`<h4>${h}`), `the report has “${h}”`);
    assert.match(html, /Quick wins/); assert.match(html, /Predicted/);
    assert.match(html, /Original and proposed/, 'pictures are included');
    assert.match(html, /captured again on .* with the first alternative of each proposal applied/, 'the proposed picture is a real capture, and says so');
    assert.equal((html.match(/<img src="data:image\/jpeg/g) ?? []).length >= 4, true, 'annotated captures plus original and proposed pictures are embedded');
    assert.doesNotMatch(html, /src="https?:/, 'no external requests');
    const file = path.join(OUT, 'report.html'); fs.writeFileSync(file, html);
    const [dj] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), sec.getByRole('button', { name: 'Download JSON' }).click()]);
    const j = JSON.parse(fs.readFileSync(await dj.path(), 'utf8'));
    assert.equal(j.format, 'conversion-studio-design-report');
    assert.ok(j.pages[0].design?.hierarchy.order.length, 'the JSON has the design analysis');
    assert.ok(j.pages[0].roadmap.every((r) => ['quick', 'major', 'fill', 'later'].includes(r.quadrant)));
    assert.ok(j.pages[0].testingPlan.length, 'the JSON has the testing plan');
    const view = await page.context().newPage(); await view.setViewportSize({ width: 1100, height: 900 });
    await view.goto('file://' + file); await view.screenshot({ path: path.join(OUT, 'report-full.png'), fullPage: true }); await view.close();
  },
  // A consent tool that reloads the page after the choice: the capture waits for the reload and reads the page.
  async consentReload({ page }) {
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}consent-reload.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await Promise.race([results.waitFor({ timeout: 180000 }), page.getByRole('alert').first().waitFor({ timeout: 180000 }).then(async () => { throw new Error(await page.getByRole('alert').first().innerText()); })]);
    await page.getByText(/What this audit can’t see/).click();
    assert.match(await page.locator('body').innerText(), /cookie banner was closed before capturing by choosing “Reject all”/);
    assert.doesNotMatch(await page.locator('body').innerText(), /couldn’t be captured/, 'every size was captured');
  },
  // Capture details (Reader 2.9): the cookie banner is rejected (never accepted), the main controls'
  // hover, focus and pressed states are measured, a working menu is opened and a broken toggle found.
  async states({ page }) {
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}states.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 180000 });
    const shot = await page.locator('img[alt^="Screenshot"], img').first().count();
    assert.ok(shot, 'a screenshot is shown');
    await page.getByText(/What this audit can’t see/).click();
    assert.match(await page.locator('body').innerText(), /cookie banner was closed before capturing by choosing “Reject all”/, 'the banner was rejected and that is reported');
    assert.match(await results.innerText(), /3 of 5 main buttons don’t change on hover/, "the buttons without a hover style are found");
    assert.match(await results.innerText(), /1 control marked as collapsed didn’t open/, 'the toggle that opens nothing is found');
    await page.getByRole('radio', { name: 'States' }).click();
    const panel = page.getByRole('region', { name: 'Control states' });
    const text = await panel.innerText();
    assert.match(text, /Start free trial[\s\S]*Hover[\s\S]*background-color/, 'the hover change is named');
    assert.match(text, /Book a demo[\s\S]*No visible change/, 'no hover change is shown as such');
    assert.match(text, /you@company\.com|Field/, 'the field is checked');
    const menus = await page.getByRole('region', { name: 'Opened menus and panels' }).innerText();
    assert.match(menus, /Products/);
    assert.ok(await page.getByRole('img', { name: 'Products, opened' }).count(), 'the opened menu is pictured');
    assert.ok(await page.getByRole('img', { name: /Can I cancel any time\?, opened/ }).count(), 'the opened details are pictured');
    await page.screenshot({ path: path.join(OUT, 'states.png') });
    // Click-through: a link selected on the canvas is captured and opened there, with a way back.
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const dlg = page.getByRole('dialog', { name: /Design canvas/ });
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.locator('a.cta').click();
    await dlg.getByRole('radio', { name: 'Properties' }).click();
    assert.match(await dlg.getByRole('complementary', { name: 'Inspector' }).innerText(), /Links to 127\.0\.0\.1:8124\/pricing\.html/);
    await dlg.getByRole('button', { name: 'Capture that page and open it' }).click();
    await dlg.getByRole('button', { name: /^← Back to States test page/ }).waitFor({ timeout: 180000 });
    assert.doesNotMatch(await page.getByRole('heading', { name: /Design canvas/ }).innerText(), /States test page/, 'the canvas now shows the linked page');
    await dlg.getByRole('button', { name: /^← Back to/ }).click();
    await page.getByRole('heading', { name: 'Design canvas · States test page' }).waitFor();
    await page.keyboard.press('Escape');
    assert.match(await page.getByRole('region', { name: /Pages/ }).or(page.locator('body')).first().innerText(), /States test page/);
  },
  // Hosted capture (no extension needed): signed in to a stand-in Supabase whose capture-start function
  // runs the real runner (capture/hosted.mjs) with the built extension; the result comes back once,
  // becomes a normal audit marked as hosted, and is deleted from storage.
  async hosted({ page }) {
    if (!fakeSupabase.listening) await new Promise((ok) => fakeSupabase.listen(8128, '127.0.0.1', ok));
    await page.evaluate(({ url, key, session }) => { localStorage.setItem('conversion-studio/cloud/config/v1', JSON.stringify({ url, anonKey: key })); localStorage.setItem('conversion-studio/cloud/auth', JSON.stringify(session)); }, { url: FAKE_SB, key: ANON_KEY, session: SESSION });
    await page.reload();
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('radio', { name: 'Hosted browser' }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}index.html`);
    await page.getByRole('button', { name: 'Capture on a hosted browser' }).click();
    await page.getByRole('status').filter({ hasText: /hosted browser|GitHub runner|Asking/ }).first().waitFor({ timeout: 15000 });
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await Promise.race([results.waitFor({ timeout: 240000 }), page.getByRole('alert').first().waitFor({ timeout: 240000 }).then(async () => { throw new Error(`hosted capture failed: ${await page.getByRole('alert').first().innerText()}\n${hostedLogs.join('')}`); })]);
    assert.match(await results.innerText(), /contrast/i, 'the hosted capture is audited like any other');
    const body = await page.locator('body').innerText();
    assert.match(body, /captured .* on a hosted browser/, 'the capture says where it ran');
    const [job] = [...jobs.values()];
    assert.equal(job.status, 'done');
    assert.equal(objects.size, 0, 'the stored result is deleted once downloaded');
    // On GitHub the runner first registers the address as a secret (::add-mask::, consumed by GitHub, never shown); no other line may contain it.
    const shown = hostedLogs.join('').split('\n').filter((l) => !l.startsWith('::add-mask::'));
    assert.ok(!shown.some((l) => l.includes(`${SITE_URL}index.html`)), 'the address is kept out of the runner log');
    assert.match(hostedLogs.join(''), /Captured 3 of 3 size/);
    await page.evaluate(() => { localStorage.removeItem('conversion-studio/cloud/config/v1'); localStorage.removeItem('conversion-studio/cloud/auth'); });
    fakeSupabase.close();
  },
  // Design Analysis entry → capture at three sizes → measured findings from the planted problems → link to a finding.
  // Every screen, with an audited page in place, in light and dark: for design review (e2e/out/tour/<name>-<theme>.png)
  // and to catch screens that fail to render.
  async tour({ page }) {
    await scenarios.audit({ page });
    if (process.env.TOUR_W) await page.setViewportSize({ width: +process.env.TOUR_W, height: +(process.env.TOUR_H || 844) });
    const audited = page.url();
    const dir = path.join(OUT, process.env.TOUR_DIR || 'tour'); fs.mkdirSync(dir, { recursive: true });
    const axe = {};
    const screens = [['home', '#/home'], ['audit', audited], ['intel', '#/intel'], ['flows', '#/flows'], ['decisions', '#/decisions'], ['system', '#/system'], ['reports', '#/reports'], ['design', '#/design'], ['strategy', '#/strategy'], ['compare', '#/compare'], ['test', '#/test'], ['buttons', '#/buttons'], ['learn', '#/learn']];
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => localStorage.setItem('conversion-studio/theme/v1', t), theme);
      for (const [name, where] of screens) {
        await page.goto(where.startsWith('#') ? APP + where : where); await page.reload();
        await page.locator('main').first().waitFor({ timeout: 20000 });
        await page.waitForTimeout(name === 'intel' || name === 'audit' ? 2500 : 900);
        await page.screenshot({ path: path.join(dir, `${name}-${theme}.png`) });
        // WCAG 2.2 A/AA on the app's own interface (page copies in frames are the audited sites, not ours).
        await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
        const r = await page.evaluate(async () => { const res = await window.axe.run({ exclude: [['iframe']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] }); return res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')), why: v.nodes.slice(0, 2).map((n) => n.failureSummary?.slice(0, 300)) })); });
        axe[`${name}-${theme}`] = r;
      }
    }
    // Dialogs: settings and the design canvas, in the default theme.
    const axeRun = async (key, include) => { await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') }); axe[key] = await page.evaluate(async (inc) => (await window.axe.run({ include: [[inc]], exclude: [['iframe']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) })), include); };
    if (!process.env.TOUR_W || +process.env.TOUR_W >= 1024) {
    await page.evaluate(() => localStorage.setItem('conversion-studio/theme/v1', 'light'));
    await page.goto(audited); await page.reload();
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    await page.frameLocator('iframe[title^="Editable copy"]').locator('body').waitFor({ timeout: 20000 }); await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(dir, 'canvas-light.png') }); await axeRun('canvas-light', '[role=dialog]');
    await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }).catch(() => {});
    await page.goto(APP + '#/home'); await page.reload(); await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog').waitFor(); await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(dir, 'settings-light.png') }); await axeRun('settings-light', '[role=dialog]');
    }
    fs.writeFileSync(path.join(dir, 'axe.json'), JSON.stringify(axe, null, 1));
    const total = Object.values(axe).flat().reduce((a, v) => a + v.nodes, 0);
    console.log(`  axe (WCAG 2.2 AA): ${total} failing nodes across ${Object.keys(axe).length} screens`);
    assert.equal(total, 0, `no WCAG 2.2 AA violations on any screen: ${JSON.stringify(Object.fromEntries(Object.entries(axe).filter(([, v]) => v.length)))}`);
    await page.evaluate(() => localStorage.setItem('conversion-studio/theme/v1', 'system'));
  },
  async audit({ page }) {
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}index.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 180000 });
    const text = await results.innerText();
    assert.match(text, /contrast/i, 'low-contrast text is found');
    assert.match(await page.locator('body').innerText(), /lang/i, 'missing page language is found');
    assert.match(page.url(), /#\/audit\/[^?]+\?size=/, 'the address names the audited page and size');
    const url = page.url();
    await page.goto(APP + '#/reports'); await page.goto(url);
    await results.waitFor({ timeout: 20000 });
  },
  // A new project, an audited page in it, the backlog ranks its findings, a decision, traffic data weighs them.
  // Roadmap Phase 2 (one loop): the sidebar follows Review → Decide and prove; Issues and Design analysis are
  // two tabs of one page's review; Compare sets a page against a reference page; Prove shows a shipped
  // decision with its fix check and its measurement.
  async loop({ page }) {
    await freshLanding(page);
    await page.getByRole('link', { name: 'Explore a sample project' }).first().click();
    await page.getByRole('region', { name: 'Getting started' }).getByText(/Done in the sample: Open a page or design/).waitFor({ state: 'attached', timeout: 30000 });
    await page.getByRole('heading', { name: 'Overview', level: 2 }).waitFor({ timeout: 30000 });
    const navEl = page.getByRole('navigation', { name: 'Main' });
    assert.deepEqual(await navEl.getByRole('group', { name: 'Review' }).getByRole('button').allInnerTexts(), ['Page audits', 'Analyses', 'User flows', 'Compare']);
    // One review: the page stays the same across the two tabs.
    await nav(page, 'Page audits');
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 20000 });
    await page.waitForFunction(() => /^#\/audit\/[^/?]+/.test(location.hash));
    const id = await page.evaluate(() => location.hash.match(/^#\/audit\/([^/?]+)/)[1]);
    await page.getByRole('radiogroup', { name: 'Review' }).getByRole('radio', { name: 'Design analysis' }).click();
    const pick = page.getByRole('combobox', { name: 'Page' });
    await pick.waitFor({ timeout: 20000 });
    assert.equal(await pick.inputValue(), decodeURIComponent(id), 'Design analysis opens on the same page');
    assert.equal(await navEl.getByRole('button', { name: 'Page audits', exact: true }).getAttribute('aria-current'), 'page', 'Page audits stays lit');
    await page.getByRole('radiogroup', { name: 'Review' }).getByRole('radio', { name: 'Issues' }).click();
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 20000 });
    // Mark another page as a reference, then compare.
    await nav(page, 'Analyses');
    const rows = page.getByRole('table', { name: /^Saved \(/ }).locator('tbody tr');
    await rows.first().waitFor({ timeout: 20000 });
    const other = (await rows.nth(1).locator('td').nth(1).getByRole('button').first().innerText()).trim();
    await page.getByRole('button', { name: `Actions for ${other}` }).click();
    await page.getByRole('menuitem', { name: /^Mark as a reference page/ }).click();
    await page.getByText(`“${other}” is now a reference page`).waitFor();
    await nav(page, 'Compare');
    await page.getByRole('heading', { name: 'Compare', level: 2 }).waitFor();
    const b = page.getByRole('combobox', { name: 'Against' });
    await b.waitFor();
    assert.match(await b.locator('option:checked').innerText(), /\(reference\)/, 'the reference page is picked to compare against');
    await page.getByRole('region', { name: 'By area' }).waitFor({ timeout: 20000 });
    assert.match(await page.locator('main').innerText(), /scores \d+, (the same as|\d+ points? (above|below))/);
    await axeHere(page, 'Compare');
    await page.screenshot({ path: path.join(OUT, 'compare.png') });
    // Ship the sample decision; Prove shows it with its fix check and its test.
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Decisions' }).click();
    const card = page.locator('li', { has: page.getByRole('heading', { name: /One main action in the first screen/ }) });
    await card.getByRole('button', { name: 'Mark shipped' }).click();
    await nav(page, 'Prove');
    const proof = page.getByRole('article', { name: 'One main action in the first screen' });
    await proof.waitFor({ timeout: 20000 });
    assert.match(await proof.innerText(), /Is the fix live\?/i);
    assert.match(await proof.innerText(), /Not re-checked since it shipped/);
    assert.match(await proof.innerText(), /Did the metric move\?/i);
    await proof.getByRole('button', { name: 'Re-check the live page' }).first().click();
    await proof.getByText(/Sample pages are fictional/).waitFor();
    await axeHere(page, 'Prove');
    await page.screenshot({ path: path.join(OUT, 'prove.png') });
  },
  // Roadmap Phase 1: the sample has a goal, so the Overview opens on Fix these first (each with its reasons),
  // the rest of the backlog and This week; a pick opens its finding with the check's accuracy and a ticket
  // hand-off; a new project asks what it is for; usage counts stay off and say why.
  async focus({ page, ctx }) {
    await freshLanding(page);
    await page.getByRole('link', { name: 'Explore a sample project' }).first().click();
    await page.getByRole('region', { name: 'Getting started' }).getByText(/Done in the sample: Open a page or design/).waitFor({ state: 'attached', timeout: 30000 });
    await page.getByRole('heading', { name: 'Overview', level: 2 }).waitFor({ timeout: 30000 });
    const ff = page.getByRole('region', { name: 'Fix these first' });
    await ff.waitFor({ timeout: 20000 });
    const picks = ff.getByRole('listitem');
    const n = await picks.count();
    assert.ok(n >= 1 && n <= 3, `one to three picks (${n})`);
    assert.match(await ff.innerText(), /matters for sign-ups or trials|quick to fix|measured/);
    await page.getByRole('region', { name: 'Next in the backlog' }).waitFor();
    assert.match(await page.getByRole('region', { name: 'This week' }).innerText(), /open now|quiet week/i);
    assert.equal(await page.getByRole('region', { name: 'What is this project for?' }).count(), 0, 'the sample already has a goal');
    await axeHere(page, 'Overview with Fix these first');
    await page.screenshot({ path: path.join(OUT, 'focus-overview.png') });
    // A pick opens its finding: accuracy and ticket hand-off are on it.
    await picks.first().getByRole('button').click();
    await page.getByRole('button', { name: '← All issues' }).waitFor({ timeout: 20000 });
    const main = page.locator('main');
    assert.match(await main.innerText(), /Not yet measured|Right \d+%/);
    await page.getByRole('button', { name: /^Create ticket for/ }).click();
    await ctx.route('https://linear.new/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Linear stand-in</title>' }));
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), page.getByRole('menuitem', { name: /Linear issue/ }).click()]);
    await pop.waitForLoadState('domcontentloaded').catch(() => {});
    const url = pop.url(); await pop.close().catch(() => {});
    assert.match(url, /^https:\/\/linear\.new\/?\?title=/, 'Linear opens with the issue filled in');
    await page.getByText(/Ticket drafted in Linear/).waitFor();
    await axeHere(page, 'Finding with accuracy and ticket');
    await page.getByRole('button', { name: '← All issues' }).click();
    await page.getByRole('region', { name: 'Fix these first' }).waitFor();
    // A new project asks what it is for, and the answer sets the weights.
    await page.getByRole('button', { name: /^Project: / }).first().click();
    await page.getByRole('menuitem', { name: 'New project…' }).click();
    const dlg = page.getByRole('dialog', { name: 'New project' });
    await dlg.getByLabel('Name').fill('Shop');
    await dlg.getByLabel('What should these pages make people do?').selectOption('purchases');
    await dlg.getByRole('radio', { name: 'Mostly phones' }).click();
    await dlg.getByRole('button', { name: 'Save' }).click();
    await page.getByText(/with “E-commerce and checkout” score weights/).waitFor();
    // Studios sit apart from the main groups.
    const nav = page.getByRole('navigation', { name: 'Main' });
    assert.deepEqual(await nav.getByRole('group', { name: 'Tools' }).getByRole('button').allInnerTexts(), ['Paywall & Checkout', 'CTA Studio', 'Design System']);
    // Usage counts: off, and this build has no server to send to.
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const usage = settings.getByRole('region', { name: 'Help improve Conversion Studio' });
    // A build without a server says nothing is collected; one with a server shows the switch, off.
    if (await usage.getByRole('switch').count() || await usage.getByRole('checkbox').count()) {
      const sw = usage.getByRole('switch').or(usage.getByRole('checkbox')).first();
      assert.equal(await sw.isChecked(), false, 'usage counts are off until someone says yes');
    } else assert.match(await usage.innerText(), /no server to send counts to, so nothing is collected/);
  },
  // Analyses library: every analysis saved automatically; rename, duplicate (real capture copy), archive,
  // delete with confirmation and Undo, restore from Recently deleted; names survive a reload.
  async library({ page }) {
    await freshLanding(page);
    await page.getByRole('link', { name: 'Explore a sample project' }).first().click();
    await page.getByRole('region', { name: 'Getting started' }).getByText(/Done in the sample: Open a page or design/).waitFor({ state: 'attached', timeout: 30000 });
    await page.getByRole('heading', { name: 'Overview', level: 2 }).waitFor({ timeout: 30000 });
    await nav(page, 'Analyses');
    const table = page.getByRole('table', { name: /^(Saved|Archived|Recently deleted) \(/ });
    await table.waitFor({ timeout: 20000 });
    const rows = () => table.locator('tbody tr');
    const n0 = await rows().count();
    assert.ok(n0 >= 3, `the sample's analyses are listed (${n0})`);
    await axeHere(page, 'Analyses');
    await page.screenshot({ path: path.join(OUT, 'library.png') });
    // Rename the first analysis.
    const first = (await rows().first().locator('td').nth(1).getByRole('button').first().innerText()).trim();
    await page.getByRole('button', { name: `Actions for ${first}` }).click();
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Rename analysis' });
    await dlg.getByLabel('Name').fill('Landing, before redesign');
    await dlg.getByRole('button', { name: 'Rename' }).click();
    await page.getByText('Renamed to “Landing, before redesign”').waitFor();
    // Duplicate: a real copy of the capture.
    await page.getByRole('button', { name: 'Actions for Landing, before redesign' }).click();
    await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
    await page.getByText('Duplicated as “Landing, before redesign (copy)”').waitFor({ timeout: 15000 });
    assert.equal(await rows().count(), n0 + 1);
    // Archive one, then delete two with a confirmation, then Undo.
    await page.getByRole('button', { name: 'Actions for Landing, before redesign (copy)' }).click();
    await page.getByRole('menuitem', { name: /^Archive/ }).click();
    await page.getByRole('radio', { name: 'Archived (1)' }).waitFor();
    const all = await rows().count();
    await rows().nth(0).getByRole('checkbox').check(); await rows().nth(1).getByRole('checkbox').check();
    await page.getByRole('toolbar', { name: 'Selected analyses' }).getByRole('button', { name: 'Delete…' }).click();
    await page.getByRole('dialog', { name: 'Delete 2 analyses?' }).getByRole('button', { name: 'Delete' }).click();
    assert.equal(await rows().count(), all - 2);
    await page.getByRole('radio', { name: 'Recently deleted (2)' }).waitFor();
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('radio', { name: 'Recently deleted (0)' }).waitFor();
    // Delete one, restore it from Recently deleted.
    await page.getByRole('button', { name: 'Actions for Landing, before redesign' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('radio', { name: 'Recently deleted (1)' }).click();
    await page.getByText(/30 days left/).waitFor();
    await axeHere(page, 'Recently deleted');
    await page.getByRole('button', { name: 'Actions for Landing, before redesign' }).click();
    await page.getByRole('menuitem', { name: 'Restore' }).click();
    await page.getByRole('radio', { name: 'Saved (' + (all - 0) + ')' }).waitFor();
    // Persistent: after a reload the name, the archive and the copy's screenshots are still there.
    await page.reload();
    await page.getByRole('radio', { name: 'Archived (1)' }).click();
    await page.getByRole('button', { name: 'Actions for Landing, before redesign (copy)' }).click();
    await page.getByRole('menuitem', { name: /^Open/ }).click();
    await page.getByRole('button', { name: 'Analysis actions' }).waitFor({ timeout: 20000 });
    await page.getByRole('img', { name: /annotated|screenshot|page/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    assert.doesNotMatch(await page.locator('main').innerText(), /isn’t stored in this browser/, 'the copy has its own stored capture');
    assert.match(await page.locator('main').innerText(), /Landing, before redesign \(copy\)/);
  },
  async decide({ page }) {
    await page.getByRole('button', { name: /^Project: / }).first().click();
    await page.getByRole('menuitem', { name: 'New project…' }).click();
    const dlg = page.getByRole('dialog', { name: 'New project' });
    await dlg.getByLabel('Name').fill('E2E shop'); await dlg.getByRole('button', { name: 'Save' }).click();
    await scenarios.audit({ page });
    await nav(page, 'Decisions');
    const list = page.locator('main ol').first();
    await list.waitFor({ timeout: 20000 });
    assert.ok(await list.locator(':scope > li').count() > 0, 'the backlog lists the page’s findings');
    await page.getByRole('radio', { name: 'Data' }).click();
    await page.getByLabel('…or paste CSV').fill(`path,sessions,conversions\n/index.html,5000,150\n/other,1000,10`);
    await page.getByRole('button', { name: 'Import' }).click();
    await page.getByRole('radio', { name: 'Backlog' }).click();
    await list.waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(OUT, 'decisions-backlog.png') });
    assert.match(await list.innerText(), /\d+\s+opportunity|High|Medium|Low/, 'rows show their priority or opportunity');
    await list.locator(':scope > li').first().getByRole('button').nth(0).click();
    assert.match(await page.locator('main').innerText(), /of sessions|No traffic data/, 'the opportunity formula is shown');
    await page.getByRole('button', { name: 'Make a decision…' }).first().click();
    await page.getByRole('dialog', { name: 'Record a decision' }).getByRole('button', { name: 'Save decision' }).click();
    await page.getByText(/Based on 1 finding/).waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'decisions-ledger.png') });
  },
  // PostHog through the extension: the key is kept by the extension, queries come back as page data.
  async posthog({ page }) {
    await nav(page, 'Decisions');
    await page.getByRole('radio', { name: 'Data' }).click();
    await page.getByLabel('PostHog cloud').selectOption('custom');
    await page.getByLabel('Address').fill('http://127.0.0.1:8125');
    await page.getByLabel('Project ID').fill('7');
    await page.getByLabel('Personal API key').fill('phx_wrong_key_0000000000');
    await page.getByRole('button', { name: 'Connect PostHog' }).click();
    await page.getByText(/PostHog refused the key/).waitFor({ timeout: 10000 });
    await page.getByLabel('Personal API key').fill('phx_e2e_test_key_123456');
    await page.getByRole('button', { name: 'Connect PostHog' }).click();
    await page.getByText(/key …3456/).waitFor({ timeout: 10000 });
    await page.getByLabel('Conversion event (optional)').fill('signed_up');
    await page.getByRole('button', { name: 'Import page traffic' }).click();
    await page.getByText(/PostHog · last 30 days/).first().waitFor({ timeout: 20000 });
    const call = posthogCalls.at(-1);
    assert.equal(call.auth, 'Bearer phx_e2e_test_key_123456', 'the extension sends the stored key');
    assert.equal(call.body.query.kind, 'HogQLQuery');
    assert.match(call.body.query.query, /event = 'signed_up'/);
    assert.ok(!call.origin || call.origin.startsWith('chrome-extension://'), 'the request comes from the extension, not the page');
    const leaked = await page.evaluate(() => JSON.stringify(localStorage).includes('phx_e2e'));
    assert.equal(leaked, false, 'the key is not stored by the page');
    assert.match(await page.locator('main').innerText(), /3 pages · 8,000 sessions/);
    await page.screenshot({ path: path.join(OUT, 'posthog-data.png') });
  },
  // Continuous audit: monitor a page, re-run it after the page got worse, see the regressions.
  async monitor({ page }) {
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}changing.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 180000 });
    await page.getByRole('region', { name: 'Captured design' }).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Monitor this page/ }).click();
    await page.getByRole('button', { name: /^Page: / }).click();
    await page.getByRole('menuitem', { name: /^Manage pages and monitors/ }).click();
    const mon = page.getByRole('region', { name: /Monitoring/ });
    await mon.getByRole('button', { name: /Changing page/ }).click();
    await mon.getByRole('button', { name: 'Run now' }).click();
    await mon.getByText(/No change since the previous run/).waitFor({ timeout: 180000 });
    await fetch(`${SITE_URL}changing-break`);
    await mon.getByRole('button', { name: 'Run now' }).click();
    await mon.getByText(/New critical problem|fell from/).first().waitFor({ timeout: 180000 });
    const text = await mon.innerText();
    assert.match(text, /fell from|New critical/, 'the regression is reported');
    await page.screenshot({ path: path.join(OUT, 'monitoring.png') });
  },
  // The assistant with your own key (a stand-in OpenAI-compatible API): cited answer, unsupported sentence greyed.
  async assistant({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('button', { name: /^Ask/ }).first().click();
    const dlg = page.getByRole('dialog', { name: /Ask the project/ });
    await dlg.getByRole('button', { name: 'Model' }).click();
    await dlg.getByRole('radio', { name: /Your own API key/ }).click();
    await dlg.getByLabel('Provider').selectOption('custom');
    await dlg.getByLabel('API address').fill('http://127.0.0.1:8127/v1');
    await dlg.getByLabel(/API key/).fill('test-key');
    await dlg.getByRole('button', { name: 'Load models' }).click();
    await dlg.locator('select').filter({ has: page.locator('option[value="mock-model"]') }).waitFor({ timeout: 10000 });
    await dlg.getByLabel('Model').selectOption('mock-model');
    await dlg.getByRole('button', { name: 'Done' }).click();
    await dlg.getByText(/pieces of evidence in this project/).waitFor({ timeout: 20000 });
    await dlg.getByLabel('Question').fill('What should we fix first?');
    await dlg.getByRole('button', { name: 'Ask', exact: true }).click();
    await dlg.getByText(/AI-written · Other OpenAI-compatible · mock-model/).waitFor({ timeout: 20000 });
    const call = aiCalls.at(-1);
    assert.match(call.messages[0].content, /ONLY the evidence/);
    assert.match(call.messages[1].content, /\[F1\] /, 'the evidence is sent with ids');
    assert.ok(await dlg.getByRole('button', { name: /^F\d+$/ }).count() > 0, 'the citation is a link');
    assert.match(await dlg.innerText(), /1 sentence without valid support is greyed out/);
    await page.screenshot({ path: path.join(OUT, 'assistant.png') });
  },
  // Live optimised version: fixes applied in the browser, recaptured and compared with measured scores.
  async optimise({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('region', { name: 'Captured design' }).getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Optimised version/ }).click();
    const dlg = page.getByRole('dialog', { name: /Original vs optimised/ });
    await dlg.getByRole('button', { name: /Render optimised version/ }).click();
    await dlg.getByText(/^Resolved \(/).waitFor({ timeout: 240000 });
    assert.doesNotMatch(await dlg.getByText(/^Resolved \(/).innerText(), /\(0\)/, 'at least one issue is resolved');
  },
  // A recorded journey through a sign-up and payment flow becomes a mapped flow with a route.
  async record({ page, ctx }) {
    await nav(page, 'User flows');
    await page.getByRole('radio', { name: 'Record' }).click();
    await page.getByLabel('Start page').fill(`${SITE_URL}flow-pricing.html`);
    const [rec] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('button', { name: 'Start recording' }).click()]);
    await rec.waitForLoadState(); await rec.waitForTimeout(1500);
    await rec.getByRole('link', { name: 'Start trial' }).click(); await rec.waitForLoadState(); await rec.waitForTimeout(1200);
    await rec.getByLabel('Email').fill('a@b.co'); await rec.getByLabel('Password').fill('secret12');
    await rec.getByRole('button', { name: 'Continue' }).click(); await rec.waitForLoadState(); await rec.waitForTimeout(1200);
    await rec.getByRole('link', { name: 'Next' }).click(); await rec.waitForLoadState(); await rec.waitForTimeout(1500);
    await page.getByRole('button', { name: /Finish recording/ }).click();
    const diagram = page.getByRole('group', { name: /Flow diagram with \d+ screens/ });
    await diagram.waitFor({ timeout: 180000 });
    assert.match(await diagram.getAttribute('aria-label'), /with [3-9] screens/);
    assert.match(page.url(), /#\/flows\//);
  },
  // The page crashes mid-capture: the extension reconnects, retries that size and finishes all sizes.
  async recover({ page, ctx }) {
    const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
    await page.getByRole('button', { name: /^Analyze a page \(live website\)/ }).click();
    await page.getByRole('button', { name: /^Quick set/ }).click();
    await page.getByLabel('Page address').fill(`${SITE_URL}index.html`);
    await page.getByRole('button', { name: 'Capture and audit' }).click();
    await page.waitForTimeout(4500);
    await sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find((x) => /8124/.test(x.url || '')); if (t) chrome.debugger.sendCommand({ tabId: t.id }, 'Page.crash').catch(() => {}); });
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 180000 });
    assert.equal(await page.getByText(/couldn’t be captured/).count(), 0, 'every size captured after the crash');
  },
  // Figma plugin → app hand-off through the plugin's real UI in a stand-in Figma host page.
  async figma({ page, ctx }) {
    await page.goto(`${SITE_URL}plugin-host.html`);
    const ui = page.frameLocator('#ui');
    await ui.locator('#appUrl').fill(APP);
    const [app] = await Promise.all([ctx.waitForEvent('page'), ui.getByRole('button', { name: 'Open in Conversion Studio' }).click()]);
    const dialog = app.getByRole('dialog', { name: 'Import frames from Figma?' });
    await dialog.waitFor({ timeout: 30000 });
    await dialog.getByRole('button', { name: 'Import and audit' }).click();
    await app.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 20000 });
    await ui.getByText(/Done\./).waitFor({ timeout: 10000 });
  },

  // Design canvas on a live page: the editable copy, selection, component checks, an edit, undo,
  // persistence across a reload, then the edit measured on the live page.
  // The canvas as a design-intelligence workspace: issues and sections on the left, decision evaluation and
  // alternatives on the right; apply one, see the edited copy re-analysed (scores and metrics with reasons),
  // revert it; zoom, pan and isolate a section.
  async canvasIntel({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const dlg = page.getByRole('dialog', { name: /^Design canvas/ });
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.locator('button.cta1').waitFor({ timeout: 20000 });
    // Issues: every finding and recommendation, by category.
    await dlg.getByRole('radio', { name: /^Issues/ }).click();
    const issues = dlg.getByRole('complementary', { name: 'Layers' });
    await issues.getByRole('region', { name: /^Issues: / }).first().waitFor({ timeout: 30000 });
    assert.ok(await issues.getByRole('listitem').count() >= 2, 'findings are listed');
    // Proposals with alternatives in the Intelligence tab (nothing selected: all proposals).
    await dlg.getByRole('radio', { name: 'Intelligence' }).click();
    const insp = dlg.getByRole('complementary', { name: 'Inspector' });
    const prop = insp.getByRole('region', { name: 'Proposal: Make the main action lead' });
    await prop.waitFor({ timeout: 30000 });
    const title = (await prop.getAttribute('aria-label')).replace('Proposal: ', '');
    assert.ok(await prop.getByRole('button', { name: /^Apply / }).count() >= 1, 'alternatives can be applied');
    await prop.getByRole('button', { name: /^Apply / }).first().click();
    // Impact: the edited copy is re-analysed against the original.
    await dlg.getByRole('radio', { name: /^Impact/ }).click();
    const metrics = insp.getByRole('region', { name: 'Metrics before and after' });
    await metrics.waitFor({ timeout: 30000 });
    await insp.getByText(/^Re-analysing your last change/).waitFor({ state: 'detached', timeout: 30000 });
    await insp.getByText(/Overall design quality: \d+ → \d+/).waitFor({ timeout: 30000 });
    await insp.getByText(/after 1 change|after \d+ changes/).waitFor();
    assert.match(await metrics.innerText(), /Design findings/);
    await metrics.getByText(/prominence \d+, \S+ in attention → prominence \d+/).waitFor();
    const mainRow = await metrics.getByRole('row', { name: /Main action/ }).innerText();
    const [p0, p1] = [...mainRow.matchAll(/prominence (\d+)/g)].map((m) => +m[1]);
    assert.ok(p1 > p0, `the larger main action is more prominent (${p0} → ${p1})`);
    await page.screenshot({ path: path.join(OUT, 'canvas-impact.png') });
    // The applied proposal can be reverted.
    await dlg.getByRole('radio', { name: 'Intelligence' }).click();
    await insp.getByText(/^Applied: /).first().waitFor({ timeout: 20000 });
    const applied = insp.locator('section', { hasText: title }).getByRole('button', { name: 'Revert' });
    if (await applied.count()) { await applied.first().click(); await insp.getByRole('region', { name: `Proposal: ${title}` }).getByRole('button', { name: /^Apply / }).first().waitFor({ timeout: 20000 }); }
    // Selecting an element shows its decision evaluation.
    await frame.locator('button.cta1').click();
    await insp.getByRole('region', { name: 'Decision evaluation' }).waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(OUT, 'canvas-intel.png') });
    // Zoom, pan, isolate.
    await dlg.getByRole('button', { name: 'Zoom in' }).click();
    const pct = await dlg.getByRole('group', { name: 'Zoom' }).innerText();
    assert.match(pct, /\d+%/);
    await dlg.getByRole('radio', { name: 'Sections' }).click();
    const sec = issues.getByRole('button').first(); await sec.waitFor({ timeout: 10000 }); await sec.click();
    await dlg.getByTestId('isolation-mask').waitFor();
    await dlg.getByRole('button', { name: 'Exit isolation' }).click();
    assert.equal(await dlg.getByTestId('isolation-mask').count(), 0);
    await page.screenshot({ path: path.join(OUT, 'canvas-sections.png') });
  },
  // A finding is fixed and re-checked where it is read: Fix opens the canvas on its element, the one-click fix
  // is applied, and Re-check captures the page again with the edit and finds the rule passes; the decision shows it.
  async fixRecheck({ page }) {
    await scenarios.audit({ page });
    const results = page.getByRole('complementary', { name: 'Audit results' });
    const counted = await page.getByTestId('page-open-count').innerText();
    assert.match(counted, /^This page: \d+ open \(\d+ critical · \d+ major · \d+ minor\)/, 'the page states its open findings the shared way');
    const auditUrl = page.url();
    await results.locator('button[data-rule="cta-contrast"]').click();
    const actions = results.getByRole('region', { name: 'Fix and re-check' });
    await axeHere(page, 'Finding with Fix and Re-check');
    // Before any fix: re-check the page as it is.
    await actions.getByRole('button', { name: 'Re-check' }).click();
    await results.getByTestId('recheck-result').waitFor({ timeout: 240000 });
    assert.match(await results.getByTestId('recheck-result').innerText(), /Still found[\s\S]*the live page as it is/);
    // Fix on the page: the canvas opens on the button, findings shown.
    const t0 = Date.now();
    await actions.getByRole('button', { name: 'Fix on the page' }).click();
    const dlg = page.getByRole('dialog', { name: /^Design canvas/ });
    const insp = dlg.getByRole('complementary', { name: 'Inspector' });
    await insp.getByText(/Main button text contrast/).waitFor({ timeout: 20000 });
    assert.match(await insp.innerText(), /button/i, 'the finding’s element is selected');
    await insp.getByRole('button', { name: /Text colour/ }).click();
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' }).catch(() => dlg.getByRole('button', { name: 'Close' }).click());
    await actions.getByRole('button', { name: 'Re-check' }).click();
    await results.getByText(/Fixed: no longer found/).waitFor({ timeout: 240000 });
    assert.match(await results.getByTestId('recheck-result').innerText(), /1 canvas edit applied/);
    console.log(`    fix and re-check: 3 steps (Fix on the page → Text colour → Re-check), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    // The decision carries the measured result.
    await results.getByRole('button', { name: 'Make a decision…' }).click();
    const d = page.getByRole('dialog', { name: 'Record a decision' });
    await d.getByRole('radio', { name: 'Accepted' }).click();
    await d.getByRole('button', { name: 'Save decision' }).click();
    await page.goto(APP + '#/decisions?tab=decisions');
    await page.getByRole('list', { name: 'Re-checks' }).getByText(/Re-checked: fixed/).waitFor({ timeout: 10000 });
    // Counts agree: Overview and Decisions show the same open total.
    await page.goto(APP + '#/home');
    const ovBtn = page.getByRole('button', { name: /^Open findings/ });
    await ovBtn.filter({ hasText: /Open findings\s*\d+/ }).waitFor({ timeout: 30000 });
    const ov = await ovBtn.innerText();
    await page.goto(APP + '#/decisions');
    const sum = page.getByRole('region', { name: 'Summary' });
    await sum.filter({ hasText: /Open findings\s*\d+/ }).waitFor({ timeout: 30000 });
    const dec = await sum.innerText();
    const n = (t) => Number(t.match(/Open findings\s+(\d+)/)[1]);
    assert.equal(n(ov), n(dec), `Overview (${n(ov)}) and Decisions (${n(dec)}) count open findings the same way`);
    await page.screenshot({ path: path.join(OUT, 'fix-recheck.png') });
    // The finding opens its button in CTA Studio, as captured (R16).
    await page.goto(auditUrl);
    await page.getByRole('complementary', { name: 'Audit results' }).locator('button[data-rule="cta-contrast"]').click();
    await page.getByRole('region', { name: 'Fix and re-check' }).getByRole('button', { name: 'Open in CTA Studio' }).click();
    const note = page.getByRole('note').filter({ hasText: /Opened from the audit finding/ });
    await note.waitFor({ timeout: 15000 });
    assert.match(await note.innerText(), /context, states and triggers are CTA Studio defaults/);
    await axeHere(page, 'CTA Studio opened from a finding');
  },
  // Phase 5: a test brief for Maze or Lyssna from the judged findings, and a screenshot review for screens that can't be captured.
  async validate({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('region', { name: 'Captured design' }).getByRole('button', { name: 'More', exact: true }).click();
    const dls = [];
    page.on('download', (d) => dls.push(d));
    await page.getByRole('menuitem', { name: /^Test brief for Maze or Lyssna/ }).click();
    await page.waitForTimeout(1500);
    const brief = dls.find((d) => /test-brief\.md$/.test(d.suggestedFilename()));
    assert.ok(brief, 'the brief is downloaded');
    assert.ok(dls.some((d) => /\.(png|jpg)$/.test(d.suggestedFilename())), 'with the screen to upload');
    const md = fs.readFileSync(await brief.path(), 'utf8');
    assert.match(md, /^# Test brief: /); assert.match(md, /## Block 1: /); assert.match(md, /nothing has been sent to either/);
    // Screenshot review: measured colours, a judged checklist, saved with the project's pages.
    const png = await page.screenshot();
    const file = path.join(OUT, 'review-me.png'); fs.writeFileSync(file, png);
    await page.getByRole('button', { name: 'Add page' }).click();
    await page.getByRole('dialog', { name: 'Add a page' }).getByRole('button', { name: 'Review a screenshot' }).click();
    const dlg = page.getByRole('dialog', { name: /^Review a screenshot|^Screenshot review/ });
    await dlg.getByLabel(/Screenshot \(PNG/).setInputFiles(file);
    await dlg.getByRole('region', { name: 'Measured from the pixels' }).waitFor({ timeout: 10000 });
    assert.match(await dlg.getByRole('region', { name: 'Measured from the pixels' }).innerText(), /Background \d+% of the screen/);
    assert.match(await dlg.innerText(), /in-browser models can’t read pictures/, 'no AI button without a model that reads images');
    await dlg.getByRole('radiogroup', { name: /Is there one main action/ }).getByRole('radio', { name: 'Yes' }).click();
    await dlg.getByRole('radiogroup', { name: /Is it clear what is offered/ }).getByRole('radio', { name: 'No', exact: true }).click();
    await page.waitForTimeout(300); await axeHere(page, 'Screenshot review');
    await dlg.getByRole('button', { name: 'Save review' }).click();
    await page.getByRole('button', { name: /^Page: / }).click();
    await page.getByRole('menuitem', { name: /^Manage pages and monitors/ }).click();
    await page.getByRole('heading', { name: /Screenshot reviews \(1\)/ }).waitFor();
    assert.match(await page.getByRole('dialog').innerText(), /2\/8 judged/);
  },
  async canvas({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const dlg = page.getByRole('dialog', { name: /^Design canvas/ });
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.locator('button.cta1').waitFor({ timeout: 20000 });
    assert.equal(await frame.locator('script').count(), 0, 'the copy has no scripts');
    await frame.locator('button.cta1').click();
    await dlg.getByRole('radio', { name: 'Component' }).click();
    const insp = dlg.getByRole('complementary', { name: 'Inspector' });
    await insp.getByText('Target size', { exact: true }).waitFor({ timeout: 10000 });
    assert.match(await insp.innerText(), /button · <button>/i, 'the role is named');
    assert.match(await insp.innerText(), /WCAG 2\.2 2\.5\.8/, 'the principle behind the check is shown');
    // At phone size the touch guideline applies too.
    await dlg.getByLabel('Canvas size').selectOption('m390');
    await frame.locator('button.cta1').click();
    assert.equal(await dlg.getByRole('note').filter({ hasText: /No copy was taken/ }).count(), 0, 'the phone size shows its own copy');
    await dlg.getByLabel('Canvas size').selectOption('m430');
    await dlg.getByRole('note').filter({ hasText: /No copy was taken at 430px/ }).waitFor();
    await dlg.getByLabel('Canvas size').selectOption('m390');
    await frame.locator('button.cta1').click();
    await insp.getByText('Comfortable touch target', { exact: true }).waitFor({ timeout: 10000 });
    await dlg.getByLabel('Canvas size').selectOption('d1440');
    await frame.locator('button.cta1').click();
    await dlg.getByRole('radio', { name: 'Properties' }).click();
    await insp.getByLabel('Min height').fill('48px'); await insp.getByLabel('Min height').press('Enter');
    assert.equal(await frame.locator('button.cta1').evaluate((e) => getComputedStyle(e).minHeight), '48px', 'the copy shows the edit');
    await page.getByLabel(/^Canvas: arrow keys/).focus();
    await page.keyboard.press('ArrowRight');
    await dlg.getByRole('radio', { name: /^Changes/ }).click();
    assert.match(await insp.innerText(), /min-height[\s\S]*48px/, 'the change list names property and value');
    assert.match(await insp.innerText(), /left/, 'arrow keys move the selection');
    await dlg.getByRole('button', { name: 'Undo' }).click();
    assert.doesNotMatch(await insp.innerText(), /\bleft\b/, 'undo takes back the move');
    // Survives a reload.
    await page.reload();
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    await frame.locator('button.cta1').waitFor({ timeout: 20000 });
    await page.waitForFunction(() => { const f = document.querySelector('iframe[title^="Editable copy"]'); const b = f?.contentDocument?.querySelector('button.cta1'); return b && getComputedStyle(b).minHeight === '48px'; }, null, { timeout: 10000 });
    await dlg.getByRole('radio', { name: /^Changes \(1\)/ }).click();
    await dlg.getByRole('radio', { name: 'Versions' }).click();
    await insp.getByLabel('Version name').fill('Taller buttons'); await insp.getByRole('button', { name: 'Save version' }).click();
    await insp.getByText('Taller buttons').waitFor();
    // Measured on the live page.
    await dlg.getByRole('radio', { name: /^Changes/ }).click();
    await insp.getByRole('button', { name: 'Measure on the live page' }).click();
    await insp.getByText(/^Measured: overall/).waitFor({ timeout: 240000 });
    assert.match(await insp.innerText(), /1 change\(s\) applied/, 'the edit was applied to the live page');
    // The run is recorded as a measured iteration next to the original.
    await dlg.getByRole('radio', { name: 'Versions' }).click();
    const its = insp.getByRole('region', { name: 'Measured iterations' });
    await its.getByText('Original').waitFor();
    assert.match(await its.innerText(), /1 change\(s\)/, 'the measured run is listed');
    await page.screenshot({ path: path.join(OUT, 'canvas.png') });
  },
  // Phase 5: analysis layers, one-click fixes, compare with the original, combining versions.
  async canvasLayers({ page }) {
    await scenarios.audit({ page });
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const dlg = page.getByRole('dialog', { name: /^Design canvas/ });
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.locator('button.cta1').waitFor({ timeout: 20000 });
    await dlg.getByLabel('Canvas size').selectOption('d1440');
    const layers = dlg.getByRole('group', { name: 'Analysis layers' });
    await layers.getByRole('button', { name: 'Accessibility' }).click();
    assert.equal(await layers.getByRole('button', { name: 'Accessibility' }).getAttribute('aria-pressed'), 'true');
    await dlg.getByRole('radio', { name: 'Analysis' }).click();
    const insp = dlg.getByRole('complementary', { name: 'Inspector' });
    await insp.getByText(/^Text contrast/).first().waitFor({ timeout: 10000 });
    const grey = () => frame.locator('.hero p').evaluate((e) => getComputedStyle(e).color);
    assert.equal(await grey(), 'rgb(170, 170, 170)');
    // The contrast group: fix the hero paragraph (fix all where there are several).
    const group = insp.locator('div.rounded-lg').filter({ hasText: /^Text contrast/ });
    const all = group.getByRole('button', { name: /^Fix all/ });
    if (await all.count()) await all.click(); else await group.getByRole('button', { name: 'Fix' }).first().click();
    await page.waitForFunction(() => { const f = document.querySelector('iframe[title^="Editable copy"]'); const p = f?.contentDocument?.querySelector('.hero p'); return p && getComputedStyle(p).color !== 'rgb(170, 170, 170)'; }, null, { timeout: 10000 });
    const after = await grey(); const [r] = after.match(/\d+/g).map(Number);
    assert.ok(r <= 118, `the fix darkens the grey enough for 4.5:1 (got ${after})`);
    await dlg.getByRole('radio', { name: /^Changes/ }).click();
    assert.match(await insp.innerText(), /color/, 'the fix is a normal, listed change');
    await dlg.getByRole('button', { name: 'Undo' }).click();
    assert.equal(await grey(), 'rgb(170, 170, 170)', 'one undo takes the fix back');
    await dlg.getByRole('button', { name: 'Redo' }).click();
    // Other layers draw and are labelled.
    for (const l of ['Findings', 'Spacing', 'Hierarchy', 'Attention']) await layers.getByRole('button', { name: l }).click();
    await dlg.getByRole('radio', { name: 'Analysis' }).click();
    await insp.getByText(/A model, not eye tracking/).waitFor();
    assert.match(await insp.innerText(), /H1 · /, 'the headline is listed in the hierarchy');
    // Compare with the original: a second copy without edits.
    await layers.getByRole('button', { name: 'Compare with original' }).click();
    const orig = page.frameLocator('iframe[title^="Original copy"]');
    await orig.locator('.hero p').waitFor({ timeout: 10000 });
    assert.equal(await orig.locator('.hero p').evaluate((e) => getComputedStyle(e).color), 'rgb(170, 170, 170)', 'the original keeps the captured styles');
    await page.screenshot({ path: path.join(OUT, 'canvas-layers.png') });
    // Two versions combined.
    await dlg.getByRole('radio', { name: 'Versions' }).click();
    await insp.getByLabel('Version name').fill('Contrast'); await insp.getByRole('button', { name: 'Save version' }).click();
    await frame.locator('button.cta1').click();
    await dlg.getByRole('radio', { name: 'Properties' }).click();
    await insp.getByLabel('Min height').fill('48px'); await insp.getByLabel('Min height').press('Enter');
    assert.equal(await frame.locator('button.cta1').evaluate((e) => getComputedStyle(e).minHeight), '48px', 'the edit applies with compare on');
    await dlg.getByRole('radio', { name: 'Versions' }).click();
    await insp.getByLabel('Version name').fill('Taller'); await insp.getByRole('button', { name: 'Save version' }).click();
    await insp.getByLabel('Select Contrast to combine').check(); await insp.getByLabel('Select Taller to combine').check();
    await insp.getByRole('button', { name: /^Combine selected/ }).click();
    assert.notEqual(await grey(), 'rgb(170, 170, 170)', 'the combined copy has the contrast fix');
    assert.equal(await frame.locator('button.cta1').evaluate((e) => getComputedStyle(e).minHeight), '48px', 'and the taller button');
  },
  // Design canvas on an imported Figma frame: rebuilt from layers, edits exported for the plugin.
  async canvasFigma({ page, ctx }) {
    await scenarios.figma({ page, ctx });
    const app = ctx.pages().find((p) => p.url().startsWith(APP) && p !== page) ?? ctx.pages().at(-1);
    await app.getByRole('button', { name: 'Edit on canvas' }).click();
    const dlg = app.getByRole('dialog', { name: /^Design canvas/ });
    const frame = app.frameLocator('iframe[title^="Editable copy"]');
    const text = frame.locator('[data-cs-id]').filter({ hasNotText: /^$/ }).last();
    await text.waitFor({ timeout: 20000 });
    await text.click();
    const insp = dlg.getByRole('complementary', { name: 'Inspector' });
    await insp.getByLabel('Size').fill('22px'); await insp.getByLabel('Size').press('Enter');
    await dlg.getByRole('radio', { name: /^Changes \(1\)/ }).click();
    const [dl] = await Promise.all([app.waitForEvent('download'), insp.getByRole('button', { name: 'Export changes for the plugin' }).click()]);
    const body = JSON.parse(await (await import('node:fs')).promises.readFile(await dl.path(), 'utf8'));
    assert.equal(body.kind, 'conversion-studio/figma-notes');
    assert.ok(body.frames[0].fixes.length + body.frames[0].notes.length > 1, 'the change is in the export');
  },

  // Design Intelligence: predicted hierarchy on the captured copy, an element's factors, intended order, quality.
  async intel({ page }) {
    await scenarios.audit({ page });
    await designAnalysis(page);
    const f = page.frameLocator('iframe[title^="Page copy for analysis"]');
    await f.locator('#cs-intel').waitFor({ state: 'attached', timeout: 20000 });
    const side = page.getByRole('complementary', { name: 'Design intelligence' });
    // The test page puts four buttons side by side in the first screen: the prediction flags them.
    await side.getByText(/actions compete for first place/).waitFor();
    const left = page.getByRole('complementary', { name: 'Hierarchy' });
    assert.ok(await left.getByRole('heading', { name: /^Primary/ }).isVisible());
    // An element's factors.
    await left.getByRole('button', { name: /Notes that think with you/ }).click();
    const sel = side.getByRole('region', { name: 'Selected element' });
    await sel.getByText('Contrast', { exact: true }).waitFor();
    assert.match(await sel.innerText(), /prominence \d+/);
    assert.match(await sel.innerText(), /\d+px · weight \d+/, 'measured inputs are shown');
    // Intended order: headline, then the main action, then the image.
    await side.getByRole('button', { name: 'Mark the intended order' }).click();
    await f.getByText('Notes that think with you').click();
    await f.getByRole('button', { name: 'Start free' }).click().catch(async () => f.getByText('Start free').click());
    await f.locator('img').first().click();
    await side.getByRole('button', { name: 'Done marking' }).click();
    await side.getByText(/Agreement \(Spearman’s ρ\)/).waitFor();
    assert.equal(await side.locator('table').last().locator('tbody tr').count(), 3);
    assert.equal(await f.locator('#cs-intel span').filter({ hasText: /^#\d$/ }).count(), 3, 'the intended order is drawn on the page');
    await page.screenshot({ path: path.join(OUT, 'intel-hierarchy.png') });
    // Composition: measured grid, rhythm, sections and balance, drawn on the page.
    await page.getByRole('radio', { name: 'Composition' }).click();
    const cf = page.frameLocator('iframe[title^="Page copy for composition"]');
    await cf.locator('#cs-intel').waitFor({ state: 'attached', timeout: 20000 });
    const comp = page.getByRole('complementary', { name: 'Composition', exact: true });
    await comp.getByText(/% of gaps are multiples of \d+px/).waitFor();
    await comp.getByText(/% of visual weight in the left half/).waitFor();
    const findings = page.getByRole('complementary', { name: 'Composition findings' });
    await findings.getByText('measured', { exact: false }).first().waitFor();
    await comp.getByLabel('Visual weight, first screen').check();
    assert.ok(await cf.locator('#cs-intel div').count() > 5, 'the overlay is drawn');
    await page.screenshot({ path: path.join(OUT, 'intel-composition.png') });
    // Typography: the type system, original and proposed scale side by side, previewed on the page.
    await page.getByRole('radio', { name: 'Typography' }).click();
    const scale = page.getByRole('region', { name: 'Type scale' });
    await scale.getByText(/The closest scale is the/).waitFor({ timeout: 20000 });
    assert.ok(await scale.locator('tbody tr').count() >= 2, 'the sizes in use are listed');
    const typ = page.getByRole('complementary', { name: 'Typography', exact: true });
    await typ.getByText(/px, weight \d+, line height/).waitFor();
    const tf = page.frameLocator('iframe[title^="Page copy for typography"]');
    await typ.getByLabel('Preview the proposed scale').check();
    await tf.locator('[data-cs-fs]').first().waitFor({ state: 'attached' });
    await typ.getByRole('button', { name: 'Compare the captured widths' }).click();
    await typ.getByRole('table').waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(OUT, 'intel-typography.png') });
    // Colour: roles from usage, the distribution map, and editable tokens previewed on the page.
    await page.getByRole('radio', { name: 'Colour' }).click();
    const roles = page.getByRole('region', { name: 'Colour roles' });
    await roles.getByText('Neutral').first().waitFor({ timeout: 20000 });
    const tokens = page.getByRole('region', { name: 'Colour tokens' });
    const first = tokens.locator('input[type=color]').first();
    const before = await first.inputValue();
    await first.fill(before === '#123456' ? '#654321' : '#123456');
    await tokens.getByRole('button', { name: 'Reset' }).first().waitFor();
    await tokens.getByLabel('Preview edited tokens on the page').check();
    const cfr = page.frameLocator('iframe[title^="Page copy for colour"]');
    await cfr.locator('[data-cs-orig-style]').first().waitFor({ state: 'attached', timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'intel-colour.png') });
    await page.getByRole('radio', { name: 'Distribution map' }).click();
    await page.getByRole('img', { name: /Colour distribution map/ }).waitFor();
    await page.screenshot({ path: path.join(OUT, 'intel-colour-map.png') });
    await tokens.getByRole('button', { name: 'Reset all' }).click();
    // A colour traced to its elements (R19): listed, and outlined on the page.
    await roles.getByRole('button', { name: /^Show where #[0-9a-f]{6}/ }).filter({ hasNotText: 'x' }).and(page.locator(':not([aria-label*="Neutral"])')).first().click();
    const used = page.getByRole('region', { name: /^Where #[0-9a-f]{6} is used/ });
    await used.waitFor();
    { const ut = await used.innerText(); assert.match(ut, /: [1-9]\d* elements?/, 'the colour lists its elements: ' + ut.slice(0, 300)); }
    assert.ok(await cfr.locator('#cs-intel > div').count() > 0, 'its elements are outlined');
    await axeHere(page, 'Colour traced to its elements');
    // Components: the library with variants and states, findings, and the extracted design system with export.
    await page.getByRole('radio', { name: 'Components' }).click();
    const lib = page.getByRole('complementary', { name: 'Component library' });
    await lib.getByRole('region', { name: 'Buttons' }).waitFor({ timeout: 20000 });
    assert.ok(await lib.getByRole('region', { name: 'Buttons' }).locator('li').count() >= 1, 'button styles are listed');
    await lib.getByText(/Focus [✓✗]/).first().waitFor();
    const sys = page.getByRole('region', { name: 'Extracted design system' });
    await sys.getByText('Type styles').waitFor();
    const radius = sys.getByLabel(/^Radius (sm|md|lg)$/).first();
    if (await radius.count()) { await radius.fill('12'); await sys.getByRole('button', { name: 'Reset edits' }).waitFor(); }
    const [dl] = await Promise.all([page.waitForEvent('download'), sys.getByRole('button', { name: 'Download tokens (JSON)' }).click()]);
    const tokensJson = JSON.parse(readFileSync(await dl.path(), 'utf8'));
    assert.ok(tokensJson.color && tokensJson.space && tokensJson.radius && tokensJson.component?.button, 'the token export has colour, spacing, radius and component tokens');
    await page.screenshot({ path: path.join(OUT, 'intel-components.png') });
    if (await sys.getByRole('button', { name: 'Reset edits' }).count()) await sys.getByRole('button', { name: 'Reset edits' }).click();
    // Decisions: context inferred and labelled, each element judged in it, re-judged when the context changes,
    // and an AI second opinion through the person's own engine (a stand-in API here), labelled as unverified.
    await page.getByRole('radio', { name: 'Element intent' }).click();
    const ctxPanel = page.getByRole('region', { name: 'Page context' });
    await ctxPanel.getByText(/Inferred \((high|medium|low) confidence\)/).first().waitFor({ timeout: 20000 });
    const list = page.getByRole('region', { name: 'Element intent' });
    assert.ok(await list.getByRole('listitem').count() >= 2, 'several elements are judged');
    await list.getByRole('button', { name: /^\d+ ?Main action/ }).click();
    const detail = page.getByRole('complementary', { name: 'Element intent detail' });
    await detail.getByRole('table').waitFor();
    for (const q of ['What is it for?', 'Is its prominence right?', 'Does it add unnecessary load?']) await detail.getByRole('rowheader', { name: q }).waitFor();
    await ctxPanel.getByLabel('Page type').selectOption('app');
    await detail.getByText(/its place is flexible/).waitFor({ timeout: 10000 });
    await ctxPanel.getByText('Entered by you.').waitFor();
    await page.evaluate(() => { localStorage.setItem('conversion-studio/ai/v1', JSON.stringify({ engine: 'remote', provider: 'custom', baseUrl: 'http://127.0.0.1:8127/v1', model: 'mock-model', localModel: '', rememberKey: true })); localStorage.setItem('conversion-studio/cloud/ai-key', 'test-key'); });
    const aiBefore = aiCalls.length;
    await detail.getByRole('button', { name: 'Ask for a second opinion' }).click();
    await detail.getByText(/not verified/).waitFor({ timeout: 20000 });
    await detail.getByText(/triple conversions/).waitFor({ timeout: 20000 });
    await detail.getByText(/Not in the evidence: .*“triple”/).waitFor();
    assert.ok(aiCalls.length > aiBefore && /review one design decision/.test(aiCalls.at(-1).messages[0].content), 'only the decision’s evidence is sent');
    await page.screenshot({ path: path.join(OUT, 'intel-decisions.png') });
    await ctxPanel.getByRole('button', { name: 'Use the inferred context' }).click();
    await page.evaluate(() => { localStorage.removeItem('conversion-studio/ai/v1'); localStorage.removeItem('conversion-studio/cloud/ai-key'); });
    // Design quality, including the predicted hierarchy and the composition.
    await page.getByRole('radio', { name: 'Design quality' }).click();
    await page.getByText('Includes the predicted visual hierarchy and the composition, typography, colour and component analyses.').waitFor({ timeout: 20000 });
    const table = page.locator('table').filter({ hasText: 'Conversion readiness' });
    assert.equal(await table.locator('tbody tr').count(), 12);
    await table.getByRole('button', { name: 'Visual hierarchy' }).click();
    await table.getByText('(predicted hierarchy)').first().waitFor();
    await page.screenshot({ path: path.join(OUT, 'intel-quality.png') });
  },

  // Opening a .fig file: the images come with it. FIG=path checks another file (its report is printed).
  async figFile({ page }) {
    const file = process.env.FIG ?? new URL('../tests/fixtures/figma-clipboard/openpencil-demo.fig', import.meta.url).pathname;
    await page.goto(APP + '#/audit'); await page.reload();
    await page.getByRole('heading', { name: 'Capture a page' }).waitFor();
    const imp = page.locator('details').filter({ hasText: 'Paste from clipboard' }).first();
    if (!(await imp.evaluate((d) => d.open))) await imp.locator('summary').click();
    await imp.locator('input[type=file][accept=".fig"]').setInputFiles(file);
    const dlg = page.getByRole('dialog', { name: 'Import frames from Figma?' });
    await dlg.waitFor({ timeout: 180000 });
    const txt = await dlg.innerText();
    const m = [...txt.matchAll(/(\d+(?:\.\d+)?)% of (\d+) layers at Figma’s position and size/g)].map((x) => [Number(x[1]), Number(x[2])]);
    console.log('  geometry per frame:', m.map(([p, n]) => `${p}% of ${n}`).join(', '));
    assert.ok(m.length > 0 && m.every(([p]) => p >= 95), 'at least 95% of layers within 1px');
    assert.doesNotMatch(txt, /image\(s\) missing/, 'a .fig file carries its images');
    if (process.env.FIG) {
      await dlg.getByRole('checkbox').uncheck();
      await dlg.getByRole('button', { name: 'Import and audit' }).click();
      await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 120000 });
      await page.getByRole('button', { name: 'Edit on canvas' }).click();
      const cdlg = page.getByRole('dialog', { name: /^Design canvas/ });
      await page.frameLocator('iframe[title^="Editable copy"]').locator('[data-cs-id]').first().waitFor({ timeout: 20000 });
      await cdlg.getByRole('button', { name: 'Import report' }).click();
      const rep = page.getByRole('dialog', { name: /^Import report/ });
      await rep.getByText('How this was checked').waitFor();
      console.log((await rep.innerText()).slice(0, 2500));
      await page.screenshot({ path: path.join(OUT, 'fig-file-report.png') });
    }
  },

  // A rich paste: Auto Layout, instances, vectors, glyph outlines, images missing from the copy; rendered, checked and reported.
  async figmaRich({ page }) {
    const fs = await import('node:fs');
    const html = fs.readFileSync(new URL('../tests/fixtures/figma-clipboard/openpencil-demo.clipboard.html', import.meta.url), 'utf8');
    await page.goto(APP + '#/audit'); await page.reload();
    await page.getByRole('heading', { name: 'Capture a page' }).waitFor();
    await page.evaluate((h) => { const dt = new DataTransfer(); dt.setData('text/html', h); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, html);
    const dlg = page.getByRole('dialog', { name: 'Import frames from Figma?' });
    await dlg.waitFor({ timeout: 120000 });
    const txt = await dlg.innerText();
    const m = [...txt.matchAll(/(\d+(?:\.\d+)?)% of (\d+) layers at Figma’s position and size/g)].map((x) => [Number(x[1]), Number(x[2])]);
    console.log('  geometry per frame:', m.map(([p, n]) => `${p}% of ${n}`).join(', '));
    assert.equal(m.length, 8, 'every section has a report');
    assert.ok(m.every(([p]) => p >= 95), 'at least 95% of layers within 1px of Figma’s geometry in every section');
    assert.match(txt, /image\(s\) missing/, 'images not in the copy are reported');
    await dlg.getByRole('checkbox').uncheck();
    await dlg.getByRole('button', { name: 'Import and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const cdlg = page.getByRole('dialog', { name: /^Design canvas/ });
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.locator('.cs-t').first().waitFor({ timeout: 20000 });
    assert.ok(await frame.locator('.cs-t .cs-g path').count() > 5, 'text is drawn from Figma’s glyph outlines');
    assert.ok(await frame.locator('svg[data-type="VECTOR"]').count() > 5, 'vectors are SVG');
    assert.ok(await frame.locator('[data-component]').count() > 0, 'instances keep their component');
    // Editing text shows the live text in place of the outlines.
    const t = frame.locator('.cs-t').filter({ hasText: 'Hello.' }).first();
    await t.click();
    const insp = cdlg.getByRole('complementary', { name: 'Inspector' });
    await cdlg.getByRole('radio', { name: 'Properties' }).click();
    await insp.getByLabel('Content').fill('Hello there.'); await insp.getByLabel('Content').press('Tab');
    await page.waitForFunction(() => { const f = document.querySelector('iframe[title^="Editable copy"]'); return !!f?.contentDocument?.querySelector('[data-cs-reflow] .cs-tx'); }, null, { timeout: 5000 });
    assert.equal(await frame.locator('[data-cs-reflow] .cs-tx').innerText(), 'Hello there.');
    await cdlg.getByRole('button', { name: 'Import report' }).click();
    const rep = page.getByRole('dialog', { name: /^Import report/ });
    await rep.getByText('How this was checked').waitFor();
    assert.match(await rep.innerText(), /drawn from Figma’s own glyph outlines/);
    const [dl] = await Promise.all([page.waitForEvent('download'), rep.getByRole('button', { name: 'Download the Figma data' }).click()]);
    const dbg = JSON.parse(await (await import('node:fs')).promises.readFile(await dl.path(), 'utf8'));
    assert.equal(dbg.kind, 'conversion-studio/figma-paste-debug');
    assert.match(dbg.clipboard, /\(figma\)/, 'the clipboard data is in the download');
    await page.screenshot({ path: path.join(OUT, 'figma-rich-report.png') });
    await rep.getByRole('button', { name: /close/i }).first().click();
    await page.screenshot({ path: path.join(OUT, 'figma-rich.png') });
  },

  // Paste from Figma: clipboard HTML in Figma's own format is decoded, confirmed, audited and opens on the canvas.
  async figmaPaste({ page }) {
    const { screenClipboard } = await import('./figmaClip.mjs');
    await page.goto(APP + '#/audit'); await page.reload();
    await page.getByRole('heading', { name: 'Capture a page' }).waitFor();
    const html = screenClipboard();
    await page.evaluate((h) => { const dt = new DataTransfer(); dt.setData('text/html', h); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, html);
    const dlg = page.getByRole('dialog', { name: 'Import frames from Figma?' });
    await dlg.waitFor({ timeout: 15000 });
    assert.match(await dlg.innerText(), /Pricing \/ Mobile[\s\S]*Pasted from Figma/);
    await dlg.getByRole('button', { name: 'Import and audit' }).click();
    const results = page.getByRole('complementary', { name: 'Audit results' });
    await results.waitFor({ timeout: 30000 });
    const issues = await results.innerText();
    assert.match(issues, /contrast/i, 'the grey body text on white is found from the pasted layers');
    await page.getByText(/What this audit can’t see/).click();
    await page.getByText(/Pasted from Figma: the layers were read from the clipboard/).waitFor();
    await page.screenshot({ path: path.join(OUT, 'figma-paste.png') });
    await page.getByRole('button', { name: 'Edit on canvas' }).click();
    const frame = page.frameLocator('iframe[title^="Editable copy"]');
    await frame.getByText('Start free trial').waitFor({ timeout: 15000 });
    // A picture alone is explained, not analysed.
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' })); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); });
    await page.getByText(/That’s an image, not Figma layers/).waitFor({ timeout: 5000 });
  },
};

if (process.argv[1] && process.argv[1].endsWith('run.mjs')) {
const only = process.argv.slice(2);
let failed = 0;
for (const [name, run] of Object.entries(scenarios)) {
  if (name.startsWith('_') || (only.length && !only.includes(name))) continue;
  const t0 = Date.now();
  let env;
  try {
    env = await open();
    await run(env);
    assert.deepEqual(env.errors, [], 'no uncaught page errors');
    console.log(`✓ ${name} (${Math.round((Date.now() - t0) / 1000)}s)`);
  } catch (e) {
    failed++;
    console.log(`✗ ${name}: ${e.message}`);
    await env?.page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});
  } finally { await env?.ctx.close(); }
}
servers.forEach((s) => s.close());
process.exit(failed ? 1 : 0);
}
