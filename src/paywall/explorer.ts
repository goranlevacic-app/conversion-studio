// Psychology explorer: a transparent, heuristic model for "what if" exploration.
// Outputs are relative indexes (0–100), NOT predictions of real conversion or timings.
// Formulas are shown in the UI so users can judge them.
import type { Paywall } from './types';
import { isPaid, enabledSteps } from './model';
import { detectDecoy } from './principles';

export interface ExploreInputs {
  plans: number; features: number; discount: number; trialDays: number; steps: number; fields: number;
  socialProof: boolean; guarantee: boolean; priceIndex: number; decoy: boolean; renewalClear: boolean; deceptive: number;
}
export interface ExploreOutputs { decisionEffort: number; cognitiveEffort: number; confidence: number; potential: number }

export const INPUT_META: Record<keyof ExploreInputs, { label: string; principle: string; help: string }> = {
  plans: { label: 'Plans shown', principle: 'Hick’s Law · Choice overload', help: 'More options → longer, harder choice (log-shaped).' },
  features: { label: 'Feature lines to read', principle: 'Cognitive load', help: 'Each line adds reading and comparison effort.' },
  discount: { label: 'Discount %', principle: 'Price framing · Anchoring', help: 'A genuine discount lowers price resistance, with diminishing returns.' },
  trialDays: { label: 'Free trial (days)', principle: 'Risk perception', help: 'A trial lowers the risk of trying. Benefit flattens after ~2 weeks.' },
  steps: { label: 'Checkout steps', principle: 'Decision fatigue', help: 'Each step is another chance to drop out.' },
  fields: { label: 'Form fields', principle: 'Friction', help: 'Each field adds effort.' },
  socialProof: { label: 'Real social proof', principle: 'Social proof', help: 'Evidence that similar people use it.' },
  guarantee: { label: 'Money-back guarantee', principle: 'Risk perception', help: 'Reduces the cost of a wrong decision.' },
  priceIndex: { label: 'Price vs. reference', principle: 'Price sensitivity', help: '1.0 = in line with what visitors expect; 1.5 = 50% above.' },
  decoy: { label: 'Decoy plan present', principle: 'Decoy effect', help: 'Small effect in realistic settings; may cost trust.' },
  renewalClear: { label: 'Renewal terms clear', principle: 'Risk perception & trust', help: 'Transparent terms reduce perceived risk.' },
  deceptive: { label: 'Deceptive patterns', principle: 'Ethics', help: 'Count of flagged deceptive patterns. They erode trust and carry legal risk.' },
};

export function inputsFrom(p: Paywall, deceptive: number): ExploreInputs {
  const rows = p.features.enabled ? p.features.rows.length : 0;
  const feats = Math.max(rows, ...p.plans.map((x) => x.features.length), 0) + p.copy.valueProps.length;
  const steps = enabledSteps(p).length;
  const fields = enabledSteps(p).reduce((s, k) => s + ({ account: 2, contact: 2, shipping: 3, billing: 2, payment: 3, review: 0 } as const)[k], 0) + p.checkout.extraFields;
  return {
    plans: p.plans.length, features: feats, discount: p.pricing.discount.enabled ? p.pricing.discount.percent : 0,
    trialDays: Math.max(0, ...p.plans.filter(isPaid).map((x) => x.trialDays)), steps, fields,
    socialProof: (p.trust.socialProof.enabled && p.trust.socialProof.verified) || p.trust.testimonials.some((t) => t.verified),
    guarantee: p.trust.guaranteeDays > 0, priceIndex: 1, decoy: !!detectDecoy(p), renewalClear: p.trust.showRenewalTerms, deceptive,
  };
}

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export function explore(i: ExploreInputs): ExploreOutputs {
  const hick = Math.log2(i.plans + 1); // bits
  const decisionEffort = clamp(10 + hick * 18 + i.features * 1.6 + (i.decoy ? 3 : 0));
  const cognitiveEffort = clamp(8 + i.features * 2.2 + hick * 8 + i.fields * 2 + i.steps * 3);
  const discountLift = 18 * (1 - Math.exp(-i.discount / 20));
  const trialLift = 12 * (1 - Math.exp(-i.trialDays / 10));
  const priceDrag = Math.max(-15, Math.min(40, (i.priceIndex - 1) * 45));
  const confidence = clamp(52 + (i.socialProof ? 10 : 0) + (i.guarantee ? 9 : 0) + (i.renewalClear ? 7 : -12) + trialLift * 0.6 + discountLift * 0.3 - priceDrag * 0.6 - i.deceptive * 9 - (i.decoy ? 2 : 0));
  const friction = i.steps * 4 + i.fields * 1.4;
  const potential = clamp(confidence * 0.55 + (100 - decisionEffort) * 0.2 + (100 - cognitiveEffort) * 0.1 + discountLift * 0.5 + trialLift * 0.6 - friction * 0.5 - priceDrag * 0.4 + 10);
  return { decisionEffort, cognitiveEffort, confidence, potential };
}

export const FORMULAS = [
  'Decision effort = 10 + 18·log₂(plans+1) + 1.6·feature lines (+3 with a decoy)',
  'Cognitive effort = 8 + 2.2·feature lines + 8·log₂(plans+1) + 2·fields + 3·steps',
  'Purchase confidence = 52 + proof 10 + guarantee 9 + clear renewal 7 (hidden −12) + trial & discount terms − price drag − 9 per deceptive pattern',
  'Conversion potential = weighted mix of the above, minus friction (4/step, 1.4/field) and price drag',
];
