// The evidence the assistant may use: the project's own findings, pages, decisions, experiments,
// traffic data, funnels and monitor results, each with a short id ([F3], [D1]…) that answers must cite.
// The model never sees anything else about the project, and it is told to say so when this isn't enough.
import { collectFindings } from '../evidence/collect';
import { CONFIDENCE, SEVERITY_LABEL, priorityOf, type Finding } from '../evidence/finding';
import { readDecisions, readExperiments, readDatasets, STATUS } from '../decisions/store';
import { readFlows } from '../flows/store';
import { readIndex, isActive } from '../audit/pages';
import { readMonitors } from '../monitor/store';
import { compareRuns, regressions } from '../monitor/model';
import { evaluate } from '../decisions/experiments';
import { advise } from '../decisions/experiments';
import { normPath } from '../decisions/data';
import { snapshotOf } from '../cloud/kinds';
import { inProject } from '../project/store';

export type EvidenceKind = 'F' | 'P' | 'D' | 'X' | 'T' | 'N' | 'M';
export const KIND_LABEL: Record<EvidenceKind, string> = { F: 'Finding', P: 'Page', D: 'Decision', X: 'Experiment', T: 'Traffic', N: 'Funnel', M: 'Monitor' };
export interface EvidenceItem {
  id: string; kind: EvidenceKind;
  /** One compact line given to the model (and shown to the person). */
  text: string;
  /** What to open: a finding key, decision id, capture id, flow id… */
  ref: string;
  /** Baseline importance before matching the question. */
  weight: number;
  finding?: Finding;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

/** Everything in the project that can be evidence, with ids assigned. */
export async function projectEvidence(projectId: string): Promise<EvidenceItem[]> {
  const items: EvidenceItem[] = [];
  const { findings } = await collectFindings(projectId);
  const fid = new Map<string, string>();
  [...findings].sort((a, b) => priorityOf(b).points - priorityOf(a).points).forEach((f, i) => {
    const id = `F${i + 1}`; fid.set(f.key, id);
    const where = [f.source.label, f.where].filter(Boolean).join(' · ');
    items.push({ id, kind: 'F', ref: f.key, finding: f, weight: priorityOf(f).points,
      text: clip(`${SEVERITY_LABEL[f.severity]} ${f.category} finding (${CONFIDENCE[f.evidence].label.toLowerCase()}${f.reference ? `; ${f.reference}` : ''}) on ${where}: ${f.title}. Problem: ${f.problem} Recommendation: ${f.recommendation}`, 420) });
  });

  readIndex().filter((p) => inProject(p, projectId) && isActive(p)).forEach((p, i) => {
    const s = snapshotOf(p.captureId);
    const scores = s ? s.scores.filter((x) => x.score !== null).map((x) => `${x.label} ${x.score}`).join(', ') : '';
    items.push({ id: `P${i + 1}`, kind: 'P', ref: p.captureId, weight: 4, text: clip(`Page "${p.title}" (${p.url}), ${p.pageType}, overall score ${p.overall ?? 'n/a'} out of 100, captured ${p.capturedAt.slice(0, 10)}${p.devices ? ` at ${p.devices} sizes` : ''}${scores ? `; category scores: ${scores}` : ''}.`, 360) });
  });

  readDecisions().filter((d) => inProject(d, projectId)).forEach((d, i) => {
    const based = d.findings.map((f) => fid.get(f.key) ?? `"${f.title}"`).slice(0, 6).join(', ');
    items.push({ id: `D${i + 1}`, kind: 'D', ref: d.id, weight: 8, text: clip(`Decision "${d.title}", status ${STATUS[d.status].label.toLowerCase()}${d.rationale ? `; why: ${d.rationale}` : ''}${based ? `; based on ${based}` : ''}; last change ${d.history[d.history.length - 1]?.at.slice(0, 10)}${d.history[d.history.length - 1]?.note ? ` (${d.history[d.history.length - 1].note})` : ''}.`, 380) });
  });

  readExperiments().filter((e) => inProject(e, projectId)).forEach((e, i) => {
    const plan = advise(e.plan, e.design);
    const r = evaluate(e.design, e.arms, e.plan.alpha, Number.isFinite(plan.perVariant) ? plan.perVariant : Infinity);
    const arms = e.arms.filter((a) => a.visitors).map((a) => `${a.name} ${a.conversions}/${a.visitors} (${pct(a.conversions / a.visitors, 2)})`).join(' vs ');
    const c = r.comparisons[0];
    items.push({ id: `X${i + 1}`, kind: 'X', ref: e.id, weight: 9, text: clip(`Experiment "${e.name}" (${e.design === 'ab' ? 'A/B test' : 'before/after'}, ${e.status}): hypothesis "${e.hypothesis.change}" for ${e.hypothesis.audience || 'everyone'} on ${e.hypothesis.metric || 'the metric'}; planned ${Number.isFinite(plan.perVariant) ? `${plan.perVariant} per version, about ${plan.days} days` : 'incomplete'}${arms ? `; results ${arms}` : '; no results yet'}${c ? `; relative lift ${c.lift >= 0 ? '+' : ''}${pct(c.lift)}, p=${c.p.toFixed(3)}` : ''}; verdict: ${r.verdict.message}`, 460) });
  });

  const sets = readDatasets().filter((d) => inProject(d, projectId));
  let t = 0;
  for (const d of sets) {
    const total = d.rows.reduce((n, r) => n + r.sessions, 0) || 1;
    for (const r of d.rows.slice(0, 12)) {
      t++;
      items.push({ id: `T${t}`, kind: 'T', ref: `${d.id}:${r.path}`, weight: 3 + 10 * (r.sessions / total), text: `Traffic data "${d.name}"${d.days ? ` (${d.days} days)` : ''}: ${r.path} had ${r.sessions.toLocaleString('en')} sessions, ${pct(r.sessions / total)} of the file${r.conversions != null && r.sessions ? `, ${pct(r.conversions / r.sessions, 2)} converted` : ''}.` });
    }
  }

  readFlows().filter((f) => inProject(f, projectId)).forEach((f, i) => {
    if (!f.funnel) return;
    const steps = f.funnel.steps.map((s, j) => `${s.path} ${s.count.toLocaleString('en')}${j ? ` (${pct(s.count / Math.max(1, f.funnel!.steps[j - 1].count), 0)} of previous)` : ''}`).join(' → ');
    items.push({ id: `N${i + 1}`, kind: 'N', ref: f.id, weight: 10, text: clip(`Ordered funnel for flow "${f.name}" from PostHog, last ${f.funnel.days} days: ${steps}.`, 420) });
  });

  readMonitors().filter((m) => inProject(m, projectId)).forEach((m, i) => {
    const ok = m.runs.filter((r) => !r.error);
    const last = ok[ok.length - 1];
    const ch = ok.length >= 2 ? compareRuns(ok[ok.length - 2], last) : [];
    items.push({ id: `M${i + 1}`, kind: 'M', ref: m.id, weight: regressions(ch).length ? 9 : 2, text: clip(`Monitor of "${m.title}" (${m.url}), ${m.every}: ${last ? `last run ${last.at.slice(0, 10)}, score ${last.overall ?? 'n/a'}` : 'not run yet'}${ch.length ? `; since the run before: ${ch.map((c) => c.text).join('; ')}` : ok.length >= 2 ? '; no change since the run before' : ''}.`, 420) });
  });
  return items;
}

// ---------------------------------------------------------------- choosing what fits

const STOP = new Set('a an the and or of to in on for is are was were be why how what which who whom where when do does did our my we i it its this that these those with without from at by as can could should would will about than then there their more most less least any all some much many very not no yes into over under'.split(' '));
const SYN: Record<string, string[]> = {
  mobile: ['mobile', 'phone', 'touch', 'm390', 'm375', '390', '375', 'small', 'tap'],
  phone: ['mobile', 'phone', 'touch', '390', '375'],
  desktop: ['desktop', 'd1440', '1440', '1920', 'wide'],
  checkout: ['checkout', 'payment', 'pay', 'card', 'cart', 'billing', 'order'],
  pricing: ['pricing', 'price', 'plan', 'plans', 'tier', 'paywall'],
  signup: ['signup', 'sign', 'register', 'account', 'trial'],
  accessibility: ['accessibility', 'a11y', 'contrast', 'wcag', 'label', 'keyboard', 'focus', 'screen'],
  slow: ['slow', 'performance', 'lcp', 'cls', 'speed', 'load', 'loading'],
  weak: ['weak', 'problem', 'issue', 'critical', 'major', 'drop', 'friction'],
  drop: ['drop', 'funnel', 'leave', 'exit', 'abandon', 'conversion'],
  test: ['test', 'experiment', 'ab', 'variant', 'hypothesis'],
  trust: ['trust', 'security', 'guarantee', 'reviews', 'social'],
};
export function terms(q: string): string[] {
  const words = q.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s/-]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
  const out = new Set<string>();
  for (const w of words) { out.add(w); for (const s of SYN[w] ?? []) out.add(s); if (w.endsWith('s')) out.add(w.slice(0, -1)); if (w.startsWith('/')) out.add(normPath(w)); }
  return [...out];
}

/**
 * The items most relevant to the question, within a character budget (small in-browser models have a
 * 4,096-token window). Matching words count most; importance breaks ties; a few of the project's most
 * important findings are always included so a broad question still has something to stand on.
 */
export function pick(items: EvidenceItem[], question: string, budget = 5600): EvidenceItem[] {
  const t = terms(question);
  const wants = (k: EvidenceKind) => (k === 'X' && t.some((w) => ['test', 'experiment', 'variant', 'ab', 'hypothesis', 'validated'].includes(w))) || (k === 'D' && t.some((w) => ['decision', 'decided', 'decide', 'plan', 'ship', 'shipped'].includes(w))) || ((k === 'T' || k === 'N') && t.some((w) => ['traffic', 'sessions', 'visitors', 'funnel', 'drop', 'data', 'conversion'].includes(w))) || (k === 'M' && t.some((w) => ['monitor', 'regression', 'changed', 'worse', 'since'].includes(w)));
  const scored = items.map((it) => {
    const text = it.text.toLowerCase();
    const hits = t.filter((w) => text.includes(w)).length;
    return { it, s: hits * 10 + Math.min(it.weight, 30) / 3 + (wants(it.kind) ? 15 : 0) };
  }).sort((a, b) => b.s - a.s || a.it.id.localeCompare(b.it.id, undefined, { numeric: true }));
  const out: EvidenceItem[] = []; let used = 0;
  const add = (it: EvidenceItem) => { if (out.includes(it) || used + it.text.length + 8 > budget) return; out.push(it); used += it.text.length + 8; };
  for (const f of items.filter((i) => i.kind === 'F').slice(0, 3)) add(f);
  for (const { it, s } of scored) if (s > 0) add(it);
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

export const evidenceBlock = (items: EvidenceItem[]) => items.map((i) => `[${i.id}] ${i.text}`).join('\n');
