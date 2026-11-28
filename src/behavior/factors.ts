// Decision Factor model + Decision Friction Index (DFI).
//
// The DFI is a TRANSPARENT HEURISTIC: each factor maps to a 0–100 friction contribution
// through a documented rule; dimensions average their contributions; the DFI is the
// weighted mean of dimensions. It is NOT a validated psychological measurement and does
// not predict behaviour. Use it to reason about trade-offs, then test with participants.

import type { CTAConfig } from '../engine/types';
import { effectiveSize, platformIsTouch } from '../engine/geometry';
import { textContrast, boundaryContrast, accessibilityChecks } from '../engine/accessibility';
import { evaluate } from '../engine/scoring';
import { PLACEMENT_FIT, JOURNEY_FIT } from '../engine/rules';

export type FactorCat = 'visual' | 'cognitive' | 'motivation' | 'context' | 'friction';
export type Dim = 'visual' | 'cognitive' | 'motivational' | 'trust' | 'interaction' | 'contextual' | 'accessibility';
export type FValue = number | string | boolean;
export type Factors = Record<string, FValue>;

export const DIMS: { id: Dim; label: string; blurb: string }[] = [
  { id: 'visual', label: 'Visual friction', blurb: 'How hard the CTA may be to notice and pick out from its surroundings.' },
  { id: 'cognitive', label: 'Cognitive friction', blurb: 'Choices, density, clarity and the mental effort the decision may need.' },
  { id: 'motivational', label: 'Motivational friction', blurb: 'Gap between what the action asks and the value or intent behind it.' },
  { id: 'trust', label: 'Trust friction', blurb: 'Perceived risk, uncertainty about the outcome, irreversibility.' },
  { id: 'interaction', label: 'Interaction friction', blurb: 'Motor effort, steps, forms, waiting and feedback.' },
  { id: 'contextual', label: 'Contextual friction', blurb: 'Fit with journey stage, prior experience, device, distractions.' },
  { id: 'accessibility', label: 'Accessibility friction', blurb: 'Barriers for people using assistive tech, keyboard, low vision or reduced motion.' },
];

export interface FactorDef {
  id: string;
  cat: FactorCat;
  label: string;
  kind: 'scale' | 'count' | 'bool' | 'enum';
  min?: number; max?: number; step?: number; unit?: string;
  options?: string[];
  low?: string; high?: string; // scale end labels
  hint: string;
  derive: (c: CTAConfig) => FValue;
  derivedFrom?: string; // which configuration field it comes from (shown in UI)
  contrib: Partial<Record<Dim, (v: any, f: Factors) => number>>;
}

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const lvl = (l: string) => (l === 'low' ? 25 : l === 'medium' ? 55 : 85);
const lin = (x: number, x0: number, x1: number, y0: number, y1: number) => clamp(y0 + ((x - x0) / (x1 - x0)) * (y1 - y0));
const inv = (v: number) => clamp(100 - v);
const HIGH_RISK = ['purchase', 'subscription', 'account', 'destructive', 'booking'];

export const FACTORS: FactorDef[] = [
  // ---------- Visual ----------
  { id: 'size', cat: 'visual', label: 'Button size (smallest side)', kind: 'count', min: 16, max: 96, unit: 'px', hint: 'Target width in the movement direction (Fitts). Smaller and farther targets take longer and cause more misses.', derivedFrom: 'Visual → height / min target',
    derive: (c) => Math.round(Math.min(effectiveSize(c).width, effectiveSize(c).height)),
    contrib: { visual: (v) => lin(v, 24, 56, 70, 0), interaction: (v) => (v < 24 ? 100 : lin(v, 24, 48, 60, 0)), accessibility: (v) => (v < 24 ? 100 : lin(v, 24, 44, 40, 0)) } },
  { id: 'contrast', cat: 'visual', label: 'Label contrast ratio', kind: 'count', min: 1, max: 21, step: 0.1, unit: ':1', hint: 'WCAG contrast of label vs. background. Below 4.5:1 fails AA for normal text.', derivedFrom: 'Visual → colours',
    derive: (c) => Math.round(textContrast(c) * 10) / 10,
    contrib: { visual: (v) => (v >= 7 ? 0 : v >= 4.5 ? 20 : v >= 3 ? 60 : 100), accessibility: (v) => (v >= 4.5 ? 0 : v >= 3 ? 60 : 100) } },
  { id: 'prominence', cat: 'visual', label: 'Visual prominence', kind: 'scale', low: 'Blends in', high: 'Dominant', hint: 'Emphasis relative to the page: fill, hierarchy, separation from surface.', derivedFrom: 'Visual → hierarchy, variant, fill vs surface',
    derive: (c) => { const v = c.visual; const base = v.variant === 'solid' ? 60 : v.variant === 'outline' ? 40 : 20; return clamp(base + (v.hierarchy === 'primary' ? 15 : 0) + lin(boundaryContrast(c), 1, 4, 0, 25) - (c.context.primaryCount - 1) * 10); },
    contrib: { visual: inv } },
  { id: 'typography', cat: 'visual', label: 'Typographic legibility', kind: 'scale', low: 'Hard to read', high: 'Effortless', hint: 'Size, weight and case of the label.', derivedFrom: 'Visual → font size, weight, case',
    derive: (c) => clamp(lin(c.visual.fontSize, 11, 18, 30, 90) + (c.visual.fontWeight >= 500 ? 10 : 0) - (c.visual.textTransform === 'uppercase' ? 15 : 0)),
    contrib: { visual: inv, cognitive: (v) => inv(v) * 0.5 } },
  { id: 'iconRecognition', cat: 'visual', label: 'Icon recognition', kind: 'scale', low: 'Ambiguous', high: 'Instantly recognised', hint: 'Whether the icon reinforces the meaning. No icon is neutral; an ambiguous icon adds noise.', derivedFrom: 'Visual → icon',
    derive: (c) => (c.visual.icon === 'none' ? 60 : ['cart', 'download', 'lock', 'trash', 'arrow-right', 'calendar', 'mail', 'play'].includes(c.visual.icon) ? 80 : 55),
    contrib: { visual: (v) => inv(v) * 0.5, cognitive: (v) => inv(v) * 0.4 } },
  { id: 'positionFit', cat: 'visual', label: 'Position matches expectations', kind: 'scale', low: 'Unexpected', high: 'Where users look', hint: 'Whether the placement is where people expect this action.', derivedFrom: 'Context → placement × purpose',
    derive: (c) => { const f = PLACEMENT_FIT[c.context.purpose]?.[c.context.placement]; return f === 2 ? 85 : f === 1 ? 60 : f === 0 ? 20 : 45; },
    contrib: { visual: inv, contextual: (v) => inv(v) * 0.6 } },
  { id: 'whitespace', cat: 'visual', label: 'Surrounding whitespace', kind: 'scale', low: 'Cramped', high: 'Generous', hint: 'Space separating the CTA from neighbouring elements.', derive: () => 60, contrib: { visual: (v) => inv(v) * 0.7, interaction: (v) => lin(v, 0, 30, 40, 0) } },
  { id: 'competingVisual', cat: 'visual', label: 'Competing visual elements', kind: 'count', min: 0, max: 12, hint: 'Other prominent elements in the same view (buttons, banners, badges).', derivedFrom: 'Context → competing actions',
    derive: (c) => c.context.competingActions, contrib: { visual: (v) => clamp(v * 14), cognitive: (v) => clamp(v * 8) } },
  { id: 'animation', cat: 'visual', label: 'Animation intensity', kind: 'scale', low: 'Static', high: 'Very animated', hint: 'Motion draws attention but distracts and can harm people with vestibular disorders.', derivedFrom: 'Interaction → hover, press, appear',
    derive: (c) => clamp((c.interaction.hover === 'lift' ? 25 : c.interaction.hover === 'glow' ? 20 : 10) + (1 - c.interaction.pressScale) * 300 + (c.trigger.appear === 'slide-up' ? 25 : c.trigger.appear === 'scale' ? 20 : c.trigger.appear === 'fade' ? 10 : 0)),
    contrib: { visual: (v) => lin(v, 40, 100, 0, 60), accessibility: (v, f) => (f.reducedMotion ? 0 : lin(v, 20, 80, 0, 60)) } },
  { id: 'reducedMotion', cat: 'visual', label: 'Respects reduced motion', kind: 'bool', hint: 'prefers-reduced-motion honoured.', derivedFrom: 'Interaction → reduced motion', derive: (c) => c.interaction.respectReducedMotion, contrib: {} },
  { id: 'visualComplexity', cat: 'visual', label: 'Page visual complexity', kind: 'scale', low: 'Minimal', high: 'Busy', hint: 'Overall visual clutter of the surrounding interface (designer estimate).', derive: () => 45, contrib: { visual: (v) => v * 0.8, cognitive: (v) => v * 0.5 } },

  // ---------- Cognitive ----------
  { id: 'choices', cat: 'cognitive', label: 'Number of available choices', kind: 'count', min: 1, max: 20, hint: 'Alternatives the user weighs at this moment (Hick–Hyman: decision time grows with log₂(n+1) for simple choices).', derivedFrom: 'Context → competing actions + 1',
    derive: (c) => c.context.competingActions + 1, contrib: { cognitive: (v) => clamp((Math.log2(v + 1) - 1) / (Math.log2(21) - 1) * 100) } },
  { id: 'infoDensity', cat: 'cognitive', label: 'Information density', kind: 'scale', low: 'Sparse', high: 'Dense', hint: 'Amount of text and data near the decision point.', derive: () => 45, contrib: { cognitive: (v) => v * 0.9 } },
  { id: 'clarity', cat: 'cognitive', label: 'Message clarity', kind: 'scale', low: 'Vague', high: 'Specific', hint: 'Does the label say exactly what happens? Taken from the copy evaluation.', derivedFrom: 'Copy score',
    derive: (c) => evaluate(c).categories.find((x) => x.category === 'copy')!.score, contrib: { cognitive: inv, trust: (v) => inv(v) * 0.6 } },
  { id: 'familiarity', cat: 'cognitive', label: 'Familiarity with the interface', kind: 'scale', low: 'Never seen', high: 'Routine', hint: 'Prior exposure to this interface or pattern.', derivedFrom: 'Audience → familiarity',
    derive: (c) => lvl(c.context.user.familiarity), contrib: { cognitive: (v) => inv(v) * 0.7, contextual: (v) => inv(v) * 0.5 } },
  { id: 'actionComplexity', cat: 'cognitive', label: 'Complexity of the requested action', kind: 'scale', low: 'Trivial', high: 'Complex', hint: 'How much the action involves (e.g. opening an account vs. viewing pricing).', derivedFrom: 'Purpose',
    derive: (c) => ({ navigation: 10, discovery: 15, download: 25, lead: 35, contact: 35, trial: 40, activation: 30, onboarding: 40, confirmation: 30, registration: 50, booking: 55, subscription: 60, purchase: 65, account: 80, destructive: 60 } as Record<string, number>)[c.context.purpose] ?? 40,
    contrib: { cognitive: (v) => v * 0.8, interaction: (v) => v * 0.5 } },
  { id: 'extraneousLoad', cat: 'cognitive', label: 'Extraneous cognitive load', kind: 'scale', low: 'None', high: 'High', hint: 'Load caused by presentation rather than the task itself (Cognitive Load Theory). Designer estimate.', derive: () => 35, contrib: { cognitive: (v) => v } },
  { id: 'uncertainty', cat: 'cognitive', label: 'Decision uncertainty', kind: 'scale', low: 'Certain', high: 'Unsure', hint: 'How unsure users may be about whether this is the right action.', derivedFrom: 'Copy clarity + supporting text',
    derive: (c) => clamp(70 - evaluate(c).categories.find((x) => x.category === 'copy')!.score * 0.4 - (c.copy.supporting ? 15 : 0) - (c.copy.valueProp ? 10 : 0)), contrib: { cognitive: (v) => v * 0.8, trust: (v) => v * 0.6 } },
  { id: 'mentalEffort', cat: 'cognitive', label: 'Required mental effort', kind: 'scale', low: 'Effortless', high: 'Demanding', hint: 'Effort to work out consequences (comparisons, calculations, remembering).', derive: (c) => (HIGH_RISK.includes(c.context.purpose) ? 55 : 30), contrib: { cognitive: (v) => v } },

  // ---------- Psychological & motivational ----------
  { id: 'value', cat: 'motivation', label: 'Perceived value', kind: 'scale', low: 'Unclear', high: 'Compelling', hint: 'How clearly the benefit is communicated.', derivedFrom: 'Copy → value proposition', derive: (c) => (c.copy.valueProp ? 65 : 40), contrib: { motivational: inv } },
  { id: 'motivation', cat: 'motivation', label: 'User motivation', kind: 'scale', low: 'Low', high: 'High', hint: 'How much the person wants the outcome right now.', derivedFrom: 'Audience → intent', derive: (c) => lvl(c.context.user.intent), contrib: { motivational: inv } },
  { id: 'trust', cat: 'motivation', label: 'Trust & credibility', kind: 'scale', low: 'Sceptical', high: 'Trusting', hint: 'Trust in the brand and interface. Trust lowers perceived risk (Pavlou 2003).', derivedFrom: 'Audience → trust + reassurance',
    derive: (c) => clamp(lvl(c.context.user.trust) + (c.copy.supporting ? 8 : 0)), contrib: { trust: inv } },
  { id: 'risk', cat: 'motivation', label: 'Perceived risk', kind: 'scale', low: 'None', high: 'High', hint: 'Money, data, time or reputation at stake.', derivedFrom: 'Purpose + reassurance',
    derive: (c) => clamp(({ destructive: 85, purchase: 70, account: 70, subscription: 65, booking: 50, registration: 45, trial: 40, lead: 35, contact: 25, download: 20, activation: 25, onboarding: 20, confirmation: 40, discovery: 10, navigation: 5 } as Record<string, number>)[c.context.purpose] - (c.copy.supporting ? 10 : 0)),
    contrib: { trust: (v) => v, motivational: (v) => v * 0.4 } },
  { id: 'outcomeConfidence', cat: 'motivation', label: 'Confidence in the outcome', kind: 'scale', low: 'No idea', high: 'Knows exactly', hint: 'Whether users can predict what happens after they click.', derivedFrom: 'Copy + success state',
    derive: (c) => clamp(40 + (c.copy.supporting ? 20 : 0) + (c.interaction.successLabel ? 10 : 0) + (evaluate(c).categories.find((x) => x.category === 'copy')!.score > 80 ? 15 : 0)), contrib: { trust: inv } },
  { id: 'emotionalRelevance', cat: 'motivation', label: 'Emotional relevance', kind: 'scale', low: 'Indifferent', high: 'Personally meaningful', hint: 'How much the offer connects to the user’s situation (designer estimate).', derive: () => 50, contrib: { motivational: (v) => inv(v) * 0.6 } },
  { id: 'urgency', cat: 'motivation', label: 'Perceived urgency', kind: 'enum', options: ['none', 'genuine', 'artificial'], hint: 'Real deadlines can help people prioritise; fake urgency is a deceptive pattern and erodes trust (FTC 2022).', derivedFrom: 'Copy → urgency',
    derive: (c) => c.copy.urgency, contrib: { motivational: (v) => (v === 'none' ? 15 : 0), trust: (v) => (v === 'artificial' ? 90 : v === 'genuine' ? 15 : 0), cognitive: (v) => (v === 'none' ? 0 : 20) } },
  { id: 'commitment', cat: 'motivation', label: 'Commitment level', kind: 'scale', low: 'Tiny step', high: 'Big commitment', hint: 'What the action asks of the user.', derivedFrom: 'Audience → commitment', derive: (c) => lvl(c.context.user.commitment), contrib: { motivational: (v, f) => clamp(v - Number(f.motivation) * 0.5 + 20), interaction: (v) => v * 0.3 } },
  { id: 'fearOfMistake', cat: 'motivation', label: 'Fear of making a wrong decision', kind: 'scale', low: 'Relaxed', high: 'Anxious', hint: 'Rises with risk and irreversibility.', derive: (c) => clamp((c.context.purpose === 'destructive' ? 70 : HIGH_RISK.includes(c.context.purpose) ? 50 : 20) - (c.interaction.confirmStep ? 10 : 0)), contrib: { trust: (v) => v * 0.8 } },

  // ---------- Contextual ----------
  { id: 'intent', cat: 'context', label: 'User intent', kind: 'enum', options: ['low', 'medium', 'high'], hint: 'Low-intent visitors are browsing; high-intent are ready to act.', derivedFrom: 'Audience → intent', derive: (c) => c.context.user.intent, contrib: { contextual: (v, f) => (v === 'low' && Number(f.commitment) >= 60 ? 80 : v === 'low' ? 45 : v === 'medium' ? 25 : 5) } },
  { id: 'journeyFit', cat: 'context', label: 'Fit with journey stage', kind: 'scale', low: 'Premature / late', high: 'Right moment', hint: 'Does this action match where the user is in their journey?', derivedFrom: 'Context → journey × purpose', derive: (c) => (JOURNEY_FIT[c.context.purpose].includes(c.context.journey) ? 85 : 30), contrib: { contextual: inv, motivational: (v) => inv(v) * 0.4 } },
  { id: 'experience', cat: 'context', label: 'Previous experience', kind: 'scale', low: 'First visit', high: 'Regular', hint: 'Returning users have more context and established trust.', derivedFrom: 'Audience → visitor', derive: (c) => (c.context.user.visitor === 'returning' ? 70 : 30), contrib: { contextual: (v) => inv(v) * 0.6 } },
  { id: 'device', cat: 'context', label: 'Device type', kind: 'enum', options: ['desktop', 'tablet', 'mobile', 'kiosk'], hint: 'Screen size and posture change reach, precision and attention.', derivedFrom: 'Context → platform',
    derive: (c) => (c.context.platform === 'kiosk' ? 'kiosk' : c.context.platform === 'tablet' ? 'tablet' : ['mobile-web', 'native-mobile'].includes(c.context.platform) ? 'mobile' : 'desktop'),
    contrib: { contextual: (v) => (v === 'mobile' ? 20 : v === 'kiosk' ? 25 : 5), interaction: (v, f) => (v === 'mobile' && Number(f.size) < 44 ? 40 : 0) } },
  { id: 'input', cat: 'context', label: 'Input method', kind: 'enum', options: ['mouse', 'touch', 'keyboard', 'mixed'], hint: 'Touch needs bigger targets; keyboard users need visible focus.', derivedFrom: 'Audience → input',
    derive: (c) => (platformIsTouch(c) && c.context.user.input === 'mixed' ? 'touch' : c.context.user.input),
    contrib: { interaction: (v, f) => (v === 'touch' && Number(f.size) < 44 ? 50 : 0), accessibility: (v, f) => (v === 'keyboard' && !f.focusVisible ? 90 : 0) } },
  { id: 'focusVisible', cat: 'context', label: 'Visible keyboard focus', kind: 'bool', hint: 'Keyboard users can see where they are.', derivedFrom: 'Interaction → focus', derive: (c) => c.interaction.focusVisible && c.visual.focusWidth > 0, contrib: { accessibility: (v) => (v ? 0 : 70) } },
  { id: 'distractions', cat: 'context', label: 'Environmental distractions', kind: 'scale', low: 'Quiet', high: 'Chaotic', hint: 'Commuting, multitasking, interruptions (designer estimate).', derive: (c) => (platformIsTouch(c) ? 50 : 30), contrib: { contextual: (v) => v * 0.8 } },
  { id: 'timePressure', cat: 'context', label: 'Time pressure', kind: 'scale', low: 'Relaxed', high: 'Rushed', hint: 'Rushing raises error risk (speed–accuracy trade-off).', derive: () => 30, contrib: { contextual: (v) => v * 0.6, interaction: (v) => v * 0.3 } },
  { id: 'offerRelevance', cat: 'context', label: 'Relevance of the offer', kind: 'scale', low: 'Off-target', high: 'Exactly what they need', hint: 'Match between the CTA and the user’s current goal.', derive: (c) => (c.context.user.auth === 'authenticated' && ['registration', 'account'].includes(c.context.purpose) ? 10 : 60), contrib: { contextual: inv, motivational: (v) => inv(v) * 0.5 } },

  // ---------- Interaction friction ----------
  { id: 'steps', cat: 'friction', label: 'Required steps after click', kind: 'count', min: 1, max: 10, hint: 'Screens or confirmations until the goal is reached.', derive: (c) => ({ purchase: 3, account: 4, registration: 2, trial: 2, booking: 2, subscription: 2, lead: 1, destructive: 2 } as Record<string, number>)[c.context.purpose] ?? 1, contrib: { interaction: (v) => clamp((v - 1) * 18) } },
  { id: 'formFields', cat: 'friction', label: 'Form fields to complete', kind: 'count', min: 0, max: 30, hint: 'Each field adds effort and a chance of validation errors.', derive: (c) => ({ purchase: 10, account: 14, registration: 4, trial: 3, booking: 5, subscription: 6, lead: 3, contact: 4 } as Record<string, number>)[c.context.purpose] ?? 0, contrib: { interaction: (v) => clamp(v * 6) } },
  { id: 'personalInfo', cat: 'friction', label: 'Personal information required', kind: 'scale', low: 'None', high: 'Sensitive (ID, finances)', hint: 'Sensitivity of data requested.', derive: (c) => ({ account: 85, purchase: 70, registration: 50, booking: 45, subscription: 55, lead: 40, contact: 40, trial: 35 } as Record<string, number>)[c.context.purpose] ?? 10, contrib: { trust: (v, f) => clamp(v - Number(f.trust) * 0.4), interaction: (v) => v * 0.3 } },
  { id: 'accountRequired', cat: 'friction', label: 'Account creation required', kind: 'bool', hint: 'Forced registration is a documented checkout barrier (Baymard).', derive: (c) => ['account', 'registration', 'trial'].includes(c.context.purpose), contrib: { interaction: (v) => (v ? 55 : 0), motivational: (v) => (v ? 30 : 0) } },
  { id: 'financial', cat: 'friction', label: 'Financial commitment', kind: 'bool', hint: 'Money changes hands now or later.', derive: (c) => ['purchase', 'subscription'].includes(c.context.purpose), contrib: { trust: (v) => (v ? 45 : 0), motivational: (v) => (v ? 35 : 0) } },
  { id: 'loadingMs', cat: 'friction', label: 'Loading time', kind: 'count', min: 0, max: 15000, step: 100, unit: 'ms', hint: '~0.1 s feels instant, ~1 s keeps flow, ~10 s loses attention (NN/g response-time limits).', derivedFrom: 'Interaction → simulated latency',
    derive: (c) => c.interaction.simulatedLatencyMs, contrib: { interaction: (v) => (v <= 1000 ? lin(v, 100, 1000, 0, 15) : lin(v, 1000, 10000, 15, 85)) } },
  { id: 'unclearFeedback', cat: 'friction', label: 'Unclear feedback', kind: 'scale', low: 'Always clear', high: 'Silent', hint: 'Whether users get loading, success and error feedback.', derivedFrom: 'Interaction → loading / status / labels',
    derive: (c) => clamp((c.interaction.loading === 'none' && c.interaction.simulatedLatencyMs > 1000 ? 55 : 5) + (c.interaction.announceStatus ? 0 : 20) + (c.interaction.successLabel ? 0 : 15) + (c.interaction.errorLabel ? 0 : 10)),
    contrib: { interaction: (v) => v, trust: (v) => v * 0.4, accessibility: (v) => v * 0.4 } },
  { id: 'reversibility', cat: 'friction', label: 'Reversibility of the action', kind: 'scale', low: 'Irreversible', high: 'Fully undoable', hint: 'Easy undo lowers the stakes of trying.', derive: (c) => ({ destructive: 10, purchase: 55, subscription: 60, account: 50, booking: 65 } as Record<string, number>)[c.context.purpose] ?? 90, contrib: { trust: (v) => inv(v) * 0.7 } },
  { id: 'a11yBarriers', cat: 'friction', label: 'Accessibility barriers found', kind: 'count', min: 0, max: 10, hint: 'Failed automated WCAG checks (warnings count half).', derivedFrom: 'Accessibility checks',
    derive: (c) => { const ch = accessibilityChecks(c); return ch.filter((x) => x.status === 'fail').length + Math.round(ch.filter((x) => x.status === 'warn').length / 2); }, contrib: { accessibility: (v) => clamp(v * 30) } },
];

export const factorDef = (id: string) => FACTORS.find((f) => f.id === id)!;

export function deriveFactors(c: CTAConfig): Factors {
  const out: Factors = {};
  for (const f of FACTORS) {
    const v = f.derive(c);
    out[f.id] = typeof v === 'number' ? (f.step && f.step < 1 ? Math.round(v * 10) / 10 : Math.round(v)) : v;
  }
  return out;
}

export function resolveFactors(c: CTAConfig, overrides: Factors = {}): Factors {
  return { ...deriveFactors(c), ...overrides };
}

export type DimWeights = Record<Dim, number>;
export const DEFAULT_DIM_WEIGHTS: DimWeights = { visual: 1, cognitive: 1, motivational: 1, trust: 1, interaction: 1, contextual: 1, accessibility: 1 };
export const WEIGHT_PRESETS: { id: string; label: string; w: DimWeights }[] = [
  { id: 'balanced', label: 'Balanced', w: DEFAULT_DIM_WEIGHTS },
  { id: 'checkout', label: 'Checkout / payment', w: { visual: 0.8, cognitive: 1, motivational: 0.8, trust: 1.6, interaction: 1.6, contextual: 0.8, accessibility: 1.2 } },
  { id: 'landing', label: 'Landing / acquisition', w: { visual: 1.4, cognitive: 1.2, motivational: 1.4, trust: 1, interaction: 0.7, contextual: 1.2, accessibility: 1 } },
  { id: 'public', label: 'Public service / regulated', w: { visual: 1, cognitive: 1.3, motivational: 0.6, trust: 1.3, interaction: 1, contextual: 0.8, accessibility: 2 } },
];

export interface Contribution { factor: string; label: string; value: FValue; friction: number }
export interface FrictionResult {
  dfi: number;
  dims: Record<Dim, { score: number; contributions: Contribution[] }>;
  weights: DimWeights;
}

export function friction(f: Factors, weights: DimWeights = DEFAULT_DIM_WEIGHTS): FrictionResult {
  const dims = Object.fromEntries(DIMS.map((d) => [d.id, { score: 0, contributions: [] as Contribution[] }])) as FrictionResult['dims'];
  for (const def of FACTORS) {
    for (const [dim, fn] of Object.entries(def.contrib) as [Dim, (v: any, f: Factors) => number][]) {
      dims[dim].contributions.push({ factor: def.id, label: def.label, value: f[def.id], friction: Math.round(clamp(fn(f[def.id], f))) });
    }
  }
  for (const d of DIMS) {
    const cs = dims[d.id].contributions;
    // Mean of contributions, nudged toward the worst one so a single severe barrier isn't averaged away.
    const avg = cs.reduce((s, x) => s + x.friction, 0) / (cs.length || 1);
    const max = Math.max(0, ...cs.map((x) => x.friction));
    dims[d.id].score = Math.round(0.7 * avg + 0.3 * max);
    cs.sort((a, b) => b.friction - a.friction);
  }
  const tw = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const dfi = Math.round(DIMS.reduce((s, d) => s + dims[d.id].score * weights[d.id], 0) / tw);
  return { dfi, dims, weights };
}

/** Assessments shown on the dashboard (all heuristic). */
export function assessments(f: Factors, r: FrictionResult) {
  return {
    cognitiveFriction: r.dims.cognitive.score,
    discoverability: 100 - r.dims.visual.score,
    clarity: Number(f.clarity),
    perceivedRisk: Number(f.risk),
    interactionDifficulty: r.dims.interaction.score,
    contextualRelevance: 100 - r.dims.contextual.score,
  };
}

export function frictionBand(v: number) {
  return v < 25 ? 'Few barriers identified' : v < 45 ? 'Some barriers' : v < 65 ? 'Notable barriers' : 'Many barriers';
}
