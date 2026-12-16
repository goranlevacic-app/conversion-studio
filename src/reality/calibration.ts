// Calibration: how often the app's predictions and recommendations held up against real behaviour.
//
// 1. The attention model: every predicted-vs-real-clicks check with enough data is kept (latest per
//    page and device). Summary: average agreement (Spearman's ρ) and how often the predicted main
//    action was the most clicked one. Shown from MIN_PAGES pages.
// 2. Recommendations: concluded experiments linked to a decision, grouped by the kind of evidence
//    behind the decision's findings (measured, standard, research, convention, heuristic,
//    hypothesis) and by category. A/B tests count as evidence; before/after comparisons are listed
//    apart as observations. A rate is shown from MIN_OUTCOMES results in a group.
import { persist } from '../lib/persist';
import { activeProjectId, inProject } from '../project/store';
import type { ClickDevice } from './clicks';
import type { AttentionCheck } from './compare';
import type { DecisionRecord, ExperimentRecord } from '../decisions/store';
import type { EvidenceKind } from '../evidence/finding';

export const MIN_PAGES = 5, MIN_OUTCOMES = 5;
export const ATTENTION_KEY = 'conversion-studio/reality/attention/v1';
export const CALIBRATION_EVENT = 'cs:calibration';

export interface AttentionRecord { key: string; projectId?: string; path: string; device: ClickDevice; captureId: string; title: string; rho: number; topAgrees: boolean; groups: number; clicks: number; coverage: number; model: number; at: string }
const read = (): AttentionRecord[] => { try { const v = JSON.parse(localStorage.getItem(ATTENTION_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const readAttention = () => read().filter((r) => inProject(r));

/** Keeps a check with enough data (latest per page and device); others are not recorded. */
export function recordAttention(c: AttentionCheck, meta: { path: string; device: ClickDevice; captureId: string; title: string; model: number }): boolean {
  if (c.status !== 'ok' || c.rho === null || c.topAgrees === null) return false;
  const key = `${meta.path}|${meta.device}`;
  const r: AttentionRecord = { key, projectId: activeProjectId(), ...meta, rho: c.rho, topAgrees: c.topAgrees, groups: c.groups.length, clicks: c.matchedClicks, coverage: Math.round(c.coverage * 100) / 100, at: new Date().toISOString() };
  const rest = read().filter((x) => !(inProject(x) && x.key === key));
  persist(ATTENTION_KEY, JSON.stringify([r, ...rest].slice(0, 500)));
  window.dispatchEvent(new CustomEvent(CALIBRATION_EVENT));
  return true;
}
export function forgetAttention(key: string) { persist(ATTENTION_KEY, JSON.stringify(read().filter((x) => !(inProject(x) && x.key === key)))); window.dispatchEvent(new CustomEvent(CALIBRATION_EVENT)); }

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export interface AttentionSummary { n: number; enough: boolean; meanRho: number | null; topHit: number | null; agree: number; partly: number; differ: number; byDevice: Record<'desktop' | 'mobile', { n: number; meanRho: number | null }>; pages: AttentionRecord[] }
export function attentionSummary(recs: AttentionRecord[] = readAttention()): AttentionSummary {
  const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  const dev = (d: 'desktop' | 'mobile') => { const a = recs.filter((r) => r.device === d); return { n: a.length, meanRho: r2(mean(a.map((r) => r.rho))) }; };
  return {
    n: recs.length, enough: recs.length >= MIN_PAGES,
    meanRho: r2(mean(recs.map((r) => r.rho))), topHit: recs.length ? r2(recs.filter((r) => r.topAgrees).length / recs.length) : null,
    agree: recs.filter((r) => r.rho >= 0.6).length, partly: recs.filter((r) => r.rho >= 0.3 && r.rho < 0.6).length, differ: recs.filter((r) => r.rho < 0.3).length,
    byDevice: { desktop: dev('desktop'), mobile: dev('mobile') },
    pages: [...recs].sort((a, b) => a.rho - b.rho),
  };
}

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = { measured: 'Measured', standard: 'Standard', research: 'Research', convention: 'Convention', heuristic: 'Heuristic', hypothesis: 'Hypothesis' };
export interface Tally { n: number; improved: number; worse: number; flat: number; rate: number | null }
export interface RecommendationSummary {
  ab: { byEvidence: Partial<Record<EvidenceKind, Tally>>; byCategory: Record<string, Tally>; total: Tally };
  observed: { total: Tally; items: { name: string; outcome: string; decision: string }[] };
  pending: number;
}
const empty = (): Tally => ({ n: 0, improved: 0, worse: 0, flat: 0, rate: null });
function add(t: Tally, o: string) { t.n++; if (o === 'winner') t.improved++; else if (o === 'loser') t.worse++; else t.flat++; t.rate = t.n >= MIN_OUTCOMES ? Math.round((t.improved / t.n) * 100) / 100 : null; }

/** Concluded experiments against the evidence behind their decisions. Inconclusive counts as “no clear change”; invalid and SRM results are left out. */
export function recommendationSummary(experiments: ExperimentRecord[], decisions: DecisionRecord[]): RecommendationSummary {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const out: RecommendationSummary = { ab: { byEvidence: {}, byCategory: {}, total: empty() }, observed: { total: empty(), items: [] }, pending: 0 };
  for (const e of experiments) {
    const d = e.decisionId ? byId.get(e.decisionId) : undefined;
    if (!d) continue;
    if (e.measured?.source === 'posthog-sample') continue; // made-up numbers never count
    if (e.status !== 'done' || !e.outcome) { out.pending++; continue; }
    if (!['winner', 'loser', 'inconclusive'].includes(e.outcome)) continue;
    if (e.design === 'before-after') { add(out.observed.total, e.outcome); out.observed.items.push({ name: e.name, outcome: e.outcome, decision: d.title }); continue; }
    add(out.ab.total, e.outcome);
    for (const k of new Set(d.findings.map((f) => f.evidence))) add(out.ab.byEvidence[k] ??= empty(), e.outcome);
    for (const c of new Set(d.findings.map((f) => f.category))) add(out.ab.byCategory[c] ??= empty(), e.outcome);
  }
  return out;
}
