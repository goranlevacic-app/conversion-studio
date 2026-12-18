// The sample project: a fictional SaaS (Northwind Notes) audited by the app, so a first visit can show
// findings, design analysis, decisions and reports instead of an empty dashboard. Loaded on request
// into its own project, labelled as a sample, next to (never over) the visitor's own work. Opening it
// again switches to the existing one. Data: public/sample/northwind.json (scripts/make-sample.mjs).
import { readFlows, FLOWS_KEY } from '../flows/store';
import type { Flow } from '../flows/model';
import type { Capture } from '../live/capture';
import { createProject, listProjects, setActiveProject, updateProject } from '../project/store';

export const SAMPLE_NAME = 'Sample: Northwind Notes';
export const SAMPLE_GOAL = 'A fictional notes app, audited by Conversion Studio to show what a project looks like. Explore it, change it, or delete it from the project menu.';
const PUBLISHED = 'https://goranlevacic-app.github.io/conversion-studio/';
/** Where the sample data is: next to the app, or on the published site for the single-file app. */
export const sampleUrl = () => (/^https?:$/.test(location.protocol) && !/claudeusercontent|claude\.ai/.test(location.host) ? new URL('sample/northwind.json', document.baseURI).href : `${PUBLISHED}sample/northwind.json`);

const rehydrate = async (v: unknown): Promise<unknown> => {
  if (Array.isArray(v)) return Promise.all(v.map(rehydrate));
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.__blob === 'string' && o.__blob.startsWith('data:')) return (await fetch(o.__blob)).blob();
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) out[k] = await rehydrate(x);
    return out;
  }
  return v;
};

/** Opens the sample project, creating it the first time. Returns its id. */
export async function openSampleProject(onProgress: (t: string) => void = () => {}): Promise<string> {
  const existing = listProjects().find((p) => p.sample);
  if (existing) { setActiveProject(existing.id); return existing.id; }
  onProgress('Downloading the sample project…');
  const r = await fetch(sampleUrl());
  if (!r.ok) throw new Error(`The sample project couldn’t be downloaded (${r.status}).`);
  const b = await r.json() as { format?: string; captures?: unknown[] };
  if (b.format !== 'conversion-studio/sample' || !Array.isArray(b.captures) || !b.captures.length) throw new Error('The sample project data isn’t valid.');
  onProgress('Setting up the sample project…');
  const caps = (await rehydrate(b.captures)) as Capture[];
  const project = createProject(SAMPLE_NAME, SAMPLE_GOAL, { sample: true });
  // The sample says what it is for, so Fix these first and the weights show how a goal changes the order.
  updateProject(project.id, { outcome: 'signups', device: 'both' });
  const stamp = Math.random().toString(36).slice(2, 8);
  const fresh = caps.map((c, i) => ({ ...c, id: `sample-${stamp}-${i}` }));
  const { addToAudit } = await import('../audit/pages');
  // Home first, then pricing, then sign-up, whatever order the file lists them in.
  const order = (c: Capture) => (/signup/.test(c.url) ? 2 : /pricing/.test(c.url) ? 1 : 0);
  fresh.sort((a, b) => order(a) - order(b));
  await addToAudit(fresh);
  seedFlow(fresh, project.id);
  await seedDecisions(fresh);
  return project.id;
}

/** The trial sign-up journey across the sample's three pages, so User flows isn't empty. */
function seedFlow(caps: Capture[], projectId: string) {
  const [home, pricing, signup] = caps;
  if (!home || !pricing || !signup) return;
  const device = (c: Capture) => c.shots.find((s) => s.width >= 1280)?.device ?? c.shots[0]?.device;
  const flow: Flow = {
    projectId, id: `sample-flow-${home.id}`, name: 'Sample: start a free trial', source: 'crawl', createdAt: new Date().toISOString(),
    start: 'home', goal: 'signup',
    nodes: [
      { id: 'home', title: home.title, url: home.url, captureId: home.id, device: device(home), role: 'other' },
      { id: 'pricing', title: pricing.title, url: pricing.url, captureId: pricing.id, device: device(pricing), role: 'plans' },
      { id: 'signup', title: signup.title, url: signup.url, captureId: signup.id, device: device(signup), role: 'details' },
    ],
    edges: [
      { from: 'home', to: 'pricing', label: 'Start free trial', kind: 'link' },
      { from: 'pricing', to: 'signup', label: 'Start free trial', kind: 'link' },
    ],
    notes: ['A sample flow on a fictional site, mapped from its three captured pages.'],
  };
  try { localStorage.setItem(FLOWS_KEY, JSON.stringify([flow, ...readFlows()])); } catch { /* storage full: the sample works without its flow */ }
}

/** Two decisions and a planned experiment from the home page's real findings, so Decisions isn't empty. */
async function seedDecisions(caps: Capture[]) {
  const home = caps[0]; if (!home) return;
  const { auditPage } = await import('../audit/engine');
  const { fromAuditIssue } = await import('../evidence/finding');
  const { addDecision, addExperiment, updateDecision, updateExperiment } = await import('../decisions/store');
  const issues = auditPage(home).issues.filter((i) => i.severity !== 'info');
  const page = { captureId: home.id, title: home.title, url: home.url };
  const pick = (re: RegExp) => issues.find((i) => re.test(i.title));
  const compete = pick(/compete|main button|main action/i) ?? issues[0];
  const contrast = pick(/contrast/i) ?? issues.find((i) => i !== compete);
  if (compete) {
    const d = addDecision({ title: 'One main action in the first screen', rationale: 'Sample decision: keep “Start free trial” as the only filled button; make the others secondary.', findings: [fromAuditIssue(compete, page)], status: 'accepted' });
    const x = addExperiment({ name: 'A/B: one main action vs three', decisionId: d.id, hypothesis: { change: 'make “Book a demo” and the tour link secondary', audience: 'new visitors to the home page', metric: 'trial starts', expected: 'more trial starts without fewer demo requests' }, design: 'ab', plan: { baseline: 0.035, mde: 0.15, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1200, allocation: 1 }, arms: [{ name: 'Three actions (now)', visitors: 0, conversions: 0 }, { name: 'One main action', visitors: 0, conversions: 0 }] });
    updateDecision(d.id, (r) => ({ ...r, seed: true })); updateExperiment(x.id, (r) => ({ ...r, seed: true }));
  }
  if (contrast) { const c = addDecision({ title: 'Raise contrast of small grey text', rationale: 'Sample decision: a standard requirement, fixed and verified by re-auditing.', findings: [fromAuditIssue(contrast, page)], status: 'proposed' });
    updateDecision(c.id, (r) => ({ ...r, seed: true })); }
}
