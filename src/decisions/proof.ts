// Proof for a shipped decision, in two parts, each stated with what it rests on:
//  1. The fix is live: a re-check of the live page, taken as it is (no canvas edits) after the ship date,
//     no longer finds the problem. Measured.
//  2. The metric moved: a before/after measurement of the page's conversions around the ship date, with a
//     significance test (src/decisions/experiments.ts). Measured, with uncertainty.
import type { DecisionRecord, ExperimentRecord } from './store';
import type { RecheckResult } from '../audit/recheck';
import type { Finding } from '../evidence/finding';
import { advise, evaluate } from './experiments';

export type FixState = 'confirmed' | 'simulated' | 'still' | 'not-checked' | 'not-checkable';
export const FIX_LABEL: Record<FixState, string> = {
  confirmed: 'Confirmed live',
  simulated: 'Fixed on the canvas only',
  still: 'Still found on the live page',
  'not-checked': 'Not re-checked since it shipped',
  'not-checkable': 'Re-import the design to check',
};

export type OutcomeState = 'better' | 'worse' | 'no-change' | 'not-enough' | 'waiting' | 'not-measured';
export const OUTCOME_LABEL: Record<OutcomeState, string> = {
  better: 'Improved (statistically significant)',
  worse: 'Worse (statistically significant)',
  'no-change': 'No detectable change',
  'not-enough': 'Not enough data yet',
  waiting: 'Waiting for numbers',
  'not-measured': 'Not measured',
};

export interface FixProof { finding: Finding; state: FixState; result: RecheckResult | null }
export interface Proof {
  decision: DecisionRecord;
  shippedAt: string;
  fixes: FixProof[];
  experiment: ExperimentRecord | null;
  outcome: OutcomeState;
  /** The measurement in words (rates, change, p-value), or why there is none. */
  outcomeText: string;
}

/** When the decision shipped: the history's "shipped" entry, or the first later status. */
export const shippedAt = (d: DecisionRecord) => d.history.find((h) => h.status === 'shipped')?.at
  ?? d.history.find((h) => h.status === 'validated' || h.status === 'refuted')?.at ?? d.updatedAt;

export function fixState(f: Finding, since: string, rechecks: Record<string, RecheckResult>): FixProof {
  if (f.source.kind !== 'audit') return { finding: f, state: f.source.kind === 'flow' ? 'not-checked' : 'not-checkable', result: null };
  const r = rechecks[f.key] ?? null;
  if (!r || r.at < since) return { finding: f, state: 'not-checked', result: r };
  if (r.status === 'still') return { finding: f, state: 'still', result: r };
  return { finding: f, state: r.edits > 0 ? 'simulated' : 'confirmed', result: r };
}

const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`;

export function outcomeOf(e: ExperimentRecord | null): { outcome: OutcomeState; text: string } {
  if (!e) return { outcome: 'not-measured', text: 'No before/after measurement yet.' };
  const [b, a] = e.arms;
  if (!b?.visitors || !a?.visitors) return { outcome: 'waiting', text: e.design === 'ab' ? 'The A/B test is set up; add its results when it has run.' : 'The measurement is set up; fill in both periods (from PostHog or by hand).' };
  const { verdict, comparisons } = evaluate(e.design, e.arms, e.plan.alpha, advise(e.plan, e.design).perVariant);
  const rates = e.design === 'ab'
    ? `${b.name} ${pct(b.conversions / b.visitors)} vs ${a.name} ${pct(a.conversions / a.visitors)} (${b.visitors.toLocaleString()} and ${a.visitors.toLocaleString()} visitors)`
    : `${pct(b.conversions / b.visitors)} before → ${pct(a.conversions / a.visitors)} after (${b.visitors.toLocaleString()} and ${a.visitors.toLocaleString()} visitors)`;
  const c = comparisons[0];
  switch (verdict.status) {
    case 'winner': return { outcome: 'better', text: `${rates}; ${c ? `${(c.lift * 100).toFixed(1)}% relative, p=${c.p.toFixed(3)}` : verdict.message}.` };
    case 'loser': return { outcome: 'worse', text: `${rates}; ${c ? `${(c.lift * 100).toFixed(1)}% relative, p=${c.p.toFixed(3)}` : verdict.message}.` };
    case 'inconclusive': return { outcome: 'no-change', text: `${rates}. ${verdict.message}` };
    case 'underpowered': return { outcome: 'not-enough', text: `${rates}. ${verdict.message}` };
    default: return { outcome: 'waiting', text: verdict.message };
  }
}

export function proofOf(d: DecisionRecord, rechecks: Record<string, RecheckResult>, experiments: ExperimentRecord[]): Proof {
  const since = shippedAt(d);
  const experiment = experiments.find((x) => x.id === d.experimentId) ?? experiments.find((x) => x.decisionId === d.id) ?? null;
  const o = outcomeOf(experiment);
  return { decision: d, shippedAt: since, fixes: d.findings.map((f) => fixState(f, since, rechecks)), experiment, outcome: o.outcome, outcomeText: o.text };
}

/** Decisions that have shipped (or been judged), newest first. */
export const shippedDecisions = (all: DecisionRecord[]) => all.filter((d) => d.status === 'shipped' || d.status === 'validated' || d.status === 'refuted').sort((a, b) => shippedAt(b).localeCompare(shippedAt(a)));
