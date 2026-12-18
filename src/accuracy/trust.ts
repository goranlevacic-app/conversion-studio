// How far to trust one check, for showing on a finding: its labelled precision once it has enough labels
// (src/accuracy/labels.ts), otherwise "not yet measured". Never a guess.
import { ruleStats, ruleOf, MIN_LABELS, BAR, type RuleStats } from './labels';

export type TrustStatus = 'verified' | 'below' | 'unmeasured';
export interface Trust { status: TrustStatus; precision: number | null; n: number; label: string; detail: string }

let cache: { at: number; map: Map<string, RuleStats> } | null = null;
const stats = () => { const now = Date.now(); if (!cache || now - cache.at > 1000) cache = { at: now, map: new Map(ruleStats().map((s) => [s.rule, s])) }; return cache.map; };
/** Call after labels change so the next read is fresh. */
export const resetTrust = () => { cache = null; };

export function trustOf(rule: string): Trust {
  const s = stats().get(ruleOf(rule));
  const n = s?.n ?? 0;
  if (!s || n < MIN_LABELS) {
    return { status: 'unmeasured', precision: null, n, label: 'Not yet measured', detail: n ? `${s!.correct} of ${n} labelled findings of this check were right; it needs ${MIN_LABELS} labels for a figure.` : `Nobody has labelled this check yet. Mark findings right or wrong to measure it (${MIN_LABELS} labels give a figure).` };
  }
  const pct = Math.round(s.precision! * 100);
  return s.precision! >= BAR
    ? { status: 'verified', precision: s.precision, n, label: `Right ${pct}%`, detail: `${s.correct} of ${n} labelled findings of this check were right (at or above the ${Math.round(BAR * 100)}% bar).` }
    : { status: 'below', precision: s.precision, n, label: `Right ${pct}%`, detail: `${s.correct} of ${n} labelled findings of this check were right, below the ${Math.round(BAR * 100)}% bar: shown as lower confidence and left out of scores.` };
}
