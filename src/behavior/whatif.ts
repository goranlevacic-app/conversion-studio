// What-if analysis: apply a change to the factor set, compare against the baseline,
// and spell out trade-offs instead of assuming lower friction / faster is always better.

import type { Factors, Dim, FrictionResult } from './factors';
import { friction, DIMS, type DimWeights } from './factors';

export interface WhatIf {
  id: string;
  question: string;
  patch: (f: Factors) => Factors;
  tradeoffs: string;
}

const num = (f: Factors, k: string) => Number(f[k]);

export const WHAT_IFS: WhatIf[] = [
  { id: 'bigger', question: 'What if the button becomes larger?', patch: (f) => ({ ...f, size: Math.min(96, num(f, 'size') + 16), prominence: Math.min(100, num(f, 'prominence') + 10) }),
    tradeoffs: 'Easier to hit and notice, but an oversized CTA can feel pushy, crowd content, and pull attention from information users need first. On small screens it may push key content below the fold.' },
  { id: 'competing', question: 'What if the number of competing actions increases?', patch: (f) => ({ ...f, competingVisual: num(f, 'competingVisual') + 3, choices: num(f, 'choices') + 3 }),
    tradeoffs: 'More options can serve more user goals (some visitors need the secondary path), but each adds decision effort and dilutes the primary action.' },
  { id: 'specific', question: 'What if the CTA copy becomes more specific?', patch: (f) => ({ ...f, clarity: Math.min(100, num(f, 'clarity') + 25), uncertainty: Math.max(0, num(f, 'uncertainty') - 20), outcomeConfidence: Math.min(100, num(f, 'outcomeConfidence') + 15) }),
    tradeoffs: 'Clearer expectations, but longer labels wrap on mobile and grow in translation. Specificity can also filter out people who would have explored. That may be correct, so measure completion, not just clicks.' },
  { id: 'low-intent', question: 'What if the user has low purchase intent?', patch: (f) => ({ ...f, intent: 'low', motivation: 25 }),
    tradeoffs: 'This is a change in audience, not design. Expect more hesitation. Pushing harder (urgency, popups) usually increases friction and distrust; a lower-commitment step often fits better.' },
  { id: 'financial', question: 'What if the action requires financial commitment?', patch: (f) => ({ ...f, financial: true, risk: Math.min(100, num(f, 'risk') + 25), commitment: Math.min(100, num(f, 'commitment') + 25) }),
    tradeoffs: 'Higher stakes justify slower, more deliberate decisions. A longer time-to-click here can signal appropriate care, not a design failure.' },
  { id: 'trust-signals', question: 'What if trust signals are introduced?', patch: (f) => ({ ...f, trust: Math.min(100, num(f, 'trust') + 20), risk: Math.max(0, num(f, 'risk') - 10), infoDensity: Math.min(100, num(f, 'infoDensity') + 10) }),
    tradeoffs: 'Can reduce perceived risk, but only if genuine and relevant (security, returns, cancellation). Extra badges add visual noise and density.' },
  { id: 'earlier', question: 'What if the CTA appears earlier?', patch: (f) => ({ ...f, journeyFit: Math.max(0, num(f, 'journeyFit') - 30), outcomeConfidence: Math.max(0, num(f, 'outcomeConfidence') - 10) }),
    tradeoffs: 'Ready users can act sooner, but people without enough context may feel interrupted or click prematurely and abandon later.' },
  { id: 'later', question: 'What if the CTA appears later?', patch: (f) => ({ ...f, journeyFit: Math.min(100, num(f, 'journeyFit') + 20), distractions: Math.max(0, num(f, 'distractions') - 5) }),
    tradeoffs: 'Users have more context when it appears, but some may leave before it shows, and in-flow CTAs hidden behind triggers can simply be missed.' },
  { id: 'fewer-steps', question: 'What if the checkout requires fewer steps?', patch: (f) => ({ ...f, steps: Math.max(1, num(f, 'steps') - 1), formFields: Math.max(0, num(f, 'formFields') - 3) }),
    tradeoffs: 'Less interaction cost, but cramming fields onto one screen raises density, and removing a review step can increase errors and returns.' },
];

export type Change = 'improved' | 'worse' | 'same';

export interface Comparison {
  before: FrictionResult;
  after: FrictionResult;
  dims: { dim: Dim; label: string; before: number; after: number; change: Change }[];
  factors: { id: string; before: unknown; after: unknown }[];
}

export function compareFactors(base: Factors, next: Factors, w?: DimWeights): Comparison {
  const before = friction(base, w), after = friction(next, w);
  const ch = (a: number, b: number): Change => (b < a - 1 ? 'improved' : b > a + 1 ? 'worse' : 'same');
  return {
    before, after,
    dims: DIMS.map((d) => ({ dim: d.id, label: d.label, before: before.dims[d.id].score, after: after.dims[d.id].score, change: ch(before.dims[d.id].score, after.dims[d.id].score) })),
    factors: Object.keys(next).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(next[k])).map((k) => ({ id: k, before: base[k], after: next[k] })),
  };
}
