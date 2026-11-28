// Behavioural-science & UX principles applied to the current scenario.
// Each principle reports how it applies, any value we can legitimately calculate,
// and its limitations. Principles are NOT combined into a predictive formula.

import type { CTAConfig } from '../engine/types';
import type { Factors, FrictionResult } from './factors';
import type { DataKind } from './types';

export interface Calibration { a: number; b: number; r2: number; n: number; device: string }

export interface PrincipleResult {
  id: string;
  name: string;
  kind: DataKind; // 'calculated' when a formula is applied to known inputs, else 'heuristic'
  value?: string; // headline figure, if any
  applies: string;
  limitations: string;
  sources: string[];
  status: 'ok' | 'watch' | 'concern';
}

/** Typical pointer travel distance to the CTA (px), by placement & device. Rough design-time estimate. */
export function typicalDistance(c: CTAConfig, device: string): number {
  const mobile = device === 'mobile';
  const base: Record<string, number> = { hero: 320, header: 520, 'product-card': 300, pdp: 380, pricing: 360, form: 160, modal: 220, 'sticky-footer': 280, fab: 420, sidebar: 480, inline: 300, checkout: 200, 'empty-state': 260, notification: 480, onboarding: 220 };
  const d = base[c.context.placement] ?? 320;
  return Math.round(mobile ? d * 0.6 : device === 'kiosk' ? d * 1.6 : d);
}

export const fittsID = (D: number, W: number) => Math.log2(D / Math.max(1, W) + 1);
export const hickH = (n: number) => Math.log2(Math.max(1, n) + 1);

export function principles(c: CTAConfig, f: Factors, r: FrictionResult, cal?: Calibration | null): PrincipleResult[] {
  const W = Number(f.size);
  const D = typicalDistance(c, String(f.device));
  const ID = fittsID(D, W);
  const n = Number(f.choices);
  const H = hickH(n);
  const M = (Number(f.motivation) + Number(f.value) + Number(f.offerRelevance)) / 3;
  const A = 100 - r.dims.interaction.score;
  const signal = (Number(f.prominence) + Math.min(100, (Number(f.contrast) / 7) * 100)) / 2;
  const noise = Math.min(100, Number(f.competingVisual) * 12 + Number(f.visualComplexity) * 0.5);

  return [
    {
      id: 'fitts', name: 'Fitts’s Law', kind: 'calculated', status: ID > 4 ? 'concern' : ID > 3 ? 'watch' : 'ok',
      value: `ID = log₂(${D}/${W} + 1) = ${ID.toFixed(2)} bits${cal ? ` → ≈ ${Math.round(cal.a + cal.b * ID)} ms movement time (your calibration, n=${cal.n})` : ''}`,
      applies: `Target width W = ${W}px (smallest side), typical travel distance D ≈ ${D}px for a ${c.context.placement} CTA on ${f.device}. Larger or closer targets lower the index of difficulty and the chance of a miss.`,
      limitations: `D is a placement-based estimate, not measured. Movement time needs device- and person-specific constants a, b${cal ? '' : ' (calibrate them yourself in Learn → Target size)'}. Fitts covers motor movement only, not the time spent deciding; touch input and 2-D targets follow variants of the law.`,
      sources: ['fitts-1954', 'mackenzie-1992', 'nng-fitts'],
    },
    {
      id: 'hick', name: 'Hick–Hyman Law', kind: 'calculated', status: n > 6 ? 'concern' : n > 3 ? 'watch' : 'ok',
      value: `${n} choice${n > 1 ? 's' : ''} → H = log₂(${n} + 1) = ${H.toFixed(2)} bits`,
      applies: `Users weigh ${n} alternative${n > 1 ? 's' : ''} here. For simple, well-learned choices, decision time grows with information (bits), not linearly with options.`,
      limitations: 'Derived from choice-reaction experiments with equally likely, familiar stimuli. Real web decisions involve reading, search and evaluation, so the law gives direction, not a time estimate. Removing too many choices can hide what users need.',
      sources: ['hick-1952', 'hyman-1953', 'lawsofux-hick'],
    },
    {
      id: 'clt', name: 'Cognitive Load Theory', kind: 'heuristic', status: r.dims.cognitive.score > 55 ? 'concern' : r.dims.cognitive.score > 35 ? 'watch' : 'ok',
      value: `Cognitive friction ${r.dims.cognitive.score}/100 (heuristic)`,
      applies: `Extraneous load comes from presentation: density ${f.infoDensity}, clutter ${f.visualComplexity}, ${f.competingVisual} competing elements. Intrinsic load comes from the action itself (complexity ${f.actionComplexity}). Reduce the first. The second can only be staged or explained.`,
      limitations: 'CLT comes from instructional design. Load is measured with self-report or dual-task methods, so it cannot be computed from a layout. These values are designer estimates.',
      sources: ['sweller-1988'],
    },
    {
      id: 'sdt', name: 'Signal Detection Theory', kind: 'heuristic', status: signal - noise < 15 ? 'concern' : signal - noise < 35 ? 'watch' : 'ok',
      value: `Signal ≈ ${Math.round(signal)} vs. noise ≈ ${Math.round(noise)} (heuristic)`,
      applies: 'Discoverability depends on how strongly the CTA stands out (prominence, contrast) relative to competing stimuli, and on whether users expect a CTA at all (their criterion).',
      limitations: 'A real sensitivity measure (d′) needs hit and false-alarm rates from a detection task. This is only a qualitative stand-in. Use participant time-to-first-interaction as behavioural evidence.',
      sources: ['sdt'],
    },
    {
      id: 'fogg', name: 'Fogg Behavior Model (B = MAP)', kind: 'heuristic', status: M + A < 100 ? 'concern' : M + A < 130 ? 'watch' : 'ok',
      value: `Motivation ≈ ${Math.round(M)}, Ability ≈ ${Math.round(A)}, Prompt: ${c.trigger.rules.some((x) => x.type === 'page-load') ? 'on load' : 'conditional'}`,
      applies: `Behaviour occurs when motivation and ability are high enough at the moment a prompt arrives. ${A < 50 ? 'Ability is the weaker side, so making the action easier is likely more effective than adding persuasion.' : M < 50 ? 'Motivation is the weaker side, so clarify value and relevance rather than adding prompts.' : 'Both are reasonable; check the prompt timing.'}`,
      limitations: 'A conceptual model. It has no calibrated scale or threshold, and these M/A values are heuristic composites. Use it to diagnose, not to predict.',
      sources: ['fogg-model', 'fogg-2009'],
    },
    {
      id: 'choice', name: 'Choice architecture', kind: 'heuristic', status: f.urgency === 'artificial' ? 'concern' : c.context.primaryCount > 1 ? 'watch' : 'ok',
      value: `${c.context.primaryCount} primary · ${n} options · urgency: ${f.urgency}`,
      applies: 'How options are presented (defaults, emphasis, ordering, number) shapes choices. A single clear primary option with honest alternatives helps people choose. Pressure tactics steer them.',
      limitations: 'Effects depend strongly on context and population. Steering can become manipulation, so the tool flags fake urgency and confirmshaming as deceptive.',
      sources: ['johnson-2012', 'ftc-dark-patterns'],
    },
    {
      id: 'fluency', name: 'Processing fluency', kind: 'heuristic', status: Number(f.typography) < 50 || Number(f.contrast) < 4.5 ? 'concern' : Number(f.clarity) < 70 ? 'watch' : 'ok',
      value: `Contrast ${f.contrast}:1 · legibility ${f.typography} · clarity ${f.clarity}`,
      applies: 'Easy-to-process labels (contrast, familiar wording, legible type) tend to be judged more positively and trustworthy.',
      limitations: 'Fluency effects are typically modest and vary by context. Disfluency can sometimes prompt more careful reading, which may be desirable for high-stakes actions.',
      sources: ['reber-2004'],
    },
    {
      id: 'recognition', name: 'Recognition over recall', kind: 'heuristic', status: Number(f.clarity) < 60 ? 'concern' : Number(f.iconRecognition) < 55 ? 'watch' : 'ok',
      value: `Label clarity ${f.clarity} · icon ${f.iconRecognition}`,
      applies: 'A specific visible label (and a familiar icon) lets users recognise the right action instead of remembering where it lives or what a vague label means.',
      limitations: 'Icons are only recognisable if conventional for the audience. Test unfamiliar icons with users.',
      sources: ['nng-recognition'],
    },
    {
      id: 'progressive', name: 'Progressive disclosure', kind: 'heuristic', status: Number(f.infoDensity) > 65 && Number(f.steps) <= 1 ? 'watch' : Number(f.steps) > 4 ? 'watch' : 'ok',
      value: `${f.steps} step(s) · density ${f.infoDensity}`,
      applies: 'Show information when it becomes relevant. Too much up front increases load, but splitting into many steps adds interaction cost, so balance the two.',
      limitations: 'Hidden information must still be findable. Extra steps can increase abandonment, so measure completion rather than assuming fewer screens is better.',
      sources: ['nng-progressive'],
    },
    {
      id: 'trust', name: 'Trust and perceived risk', kind: 'heuristic', status: Number(f.risk) - Number(f.trust) > 20 ? 'concern' : Number(f.risk) > 50 ? 'watch' : 'ok',
      value: `Trust ${f.trust} vs. risk ${f.risk}`,
      applies: 'When stakes (money, data, irreversibility) exceed trust, people hesitate or abandon. Trust signals and clear outcomes reduce perceived risk.',
      limitations: 'Evidence is mostly from surveys of intention in e-commerce, which is not observed behaviour. Trust signals must be genuine, and fake badges backfire.',
      sources: ['pavlou-2003', 'baymard-checkout'],
    },
  ];
}
