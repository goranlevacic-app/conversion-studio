// Times the three first-run paths from a cleared browser, from the landing page to the first finding on screen.
// Counts the clicks and keystroke fields a person needs inside the app. Steps outside the app (installing the
// extension, opening Figma) are listed separately, not timed. Run after `npm run build`:
//   node scripts/onboarding-timing.mjs [curious|figma|live] [--json out.json]
import fs from 'node:fs';
import { open, servers, APP, SITE_URL } from '../e2e/lib.mjs';
import { screenClipboard } from '../e2e/figmaClip.mjs';

const only = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--json');
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const paths = {
  // Nothing yet: the sample project.
  async curious(page, step) {
    await step('Explore a sample project', () => page.getByRole('link', { name: 'Explore a sample project' }).first().click());
    await page.locator('#main').getByText(/Open findings/).first().waitFor({ timeout: 60000 });
    await page.locator('#main').getByText(/contrast|Navigation/i).first().waitFor({ timeout: 60000 });
  },
  // A designer with Figma frames (copied in Figma, pasted here).
  async figma(page, step, flow) {
    await flow.start(page, step, 'figma');
    await step('Paste (Ctrl/⌘ V)', () => page.evaluate((h) => { const dt = new DataTransfer(); dt.setData('text/html', h); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, screenClipboard()));
    await step('Import and audit', () => page.getByRole('button', { name: 'Import and audit' }).click());
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 60000 });
  },
  // A product or growth person with a live address (best case: the extension is already installed).
  async live(page, step, flow) {
    await flow.start(page, step, 'live');
    await step('Type the address', () => page.getByLabel('Page address').fill(`${SITE_URL}index.html`));
    await step('Capture and audit', () => page.getByRole('button', { name: 'Capture and audit' }).click());
    await page.getByRole('complementary', { name: 'Audit results' }).waitFor({ timeout: 240000 });
  },
};

// How each path gets from the landing page to the right place in the app. Replaced when the first-run flow changes.
export const flow = {
  async start(page, step, kind) {
    await step('Open the app', () => page.getByRole('link', { name: 'Open the app' }).first().click());
    const welcome = page.getByRole('dialog', { name: /Design decisions you can explain|What do you want to check first/ });
    await welcome.waitFor({ timeout: 15000 });
    if (await welcome.getByRole('button', { name: 'Skip tour' }).count()) {
      await step('Skip tour (welcome screen)', () => welcome.getByRole('button', { name: 'Skip tour' }).click());
      await step(kind === 'figma' ? 'Figma: analyze a design' : 'Analyze a page (live website)', () => page.getByRole('button', { name: kind === 'figma' ? 'Figma: analyze a design' : /^Analyze a page \(live website\)/ }).first().click());
      if (kind === 'live') await step('Quick set (sizes)', () => page.getByRole('button', { name: /^Quick set/ }).click());
    } else {
      await step(kind === 'figma' ? 'A Figma design' : 'A live page', () => welcome.getByRole('button', { name: kind === 'figma' ? /^A Figma design/ : /^A live page/ }).click());
    }
  },
};

const results = {};
for (const [name, run] of Object.entries(paths)) {
  if (only && only !== name) continue;
  const { ctx, page } = await open({ width: 1440, height: 900 });
  try {
    await page.evaluate(() => { localStorage.clear(); indexedDB.deleteDatabase('conversion-studio-captures'); });
    await page.goto(APP + '?fresh=' + Date.now());
    await page.getByRole('heading', { level: 1, name: 'Design decisions you can explain.' }).waitFor({ timeout: 15000 });
    const steps = [];
    const t0 = Date.now();
    const step = async (label, fn) => { steps.push(label); await fn(); };
    await run(page, step, flow);
    const seconds = (Date.now() - t0) / 1000;
    results[name] = { steps: steps.length, seconds: Math.round(seconds * 10) / 10, actions: steps };
    console.log(`${name}: ${steps.length} steps, ${seconds.toFixed(1)} s · ${steps.join(' → ')}`);
  } catch (e) { results[name] = { error: String(e.message || e).split('\n')[0] }; console.log(`${name}: failed: ${results[name].error}`); }
  finally { await ctx.close(); }
}
for (const s of servers) s.close();
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 2));
