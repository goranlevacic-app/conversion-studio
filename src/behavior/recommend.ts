import type { CTAConfig } from '../engine/types';
import { mergeCTA, type DeepPartial } from '../engine/defaults';
import { analyzeCopy } from '../engine/copy';
import { applyAllFixes } from '../engine/scoring';
import type { Factors, FrictionResult } from './factors';
import type { Aggregate } from './metrics';
import type { DataKind } from './types';
import { fmtMs, fmtPct } from './bstats';

export interface BehaviorRec {
  id: string;
  problem: string;
  evidence: { kind: DataKind; text: string }[];
  factors: string[];
  improvement: string;
  benefit: string;
  tradeoffs: string;
  sources: string[];
  confidence: 'low' | 'medium' | 'high';
  ctaPatch?: DeepPartial<CTAConfig>;
  fullConfig?: CTAConfig; // when the change is computed (e.g. a11y fixes)
  factorPatch?: Factors;
  priority: number; // higher first
}

const n = (f: Factors, k: string) => Number(f[k]);

export function behaviorRecommendations(c: CTAConfig, f: Factors, r: FrictionResult, agg?: Aggregate | null): BehaviorRec[] {
  const out: BehaviorRec[] = [];
  const measured = agg && agg.n >= 3 ? agg : null;
  const conf = (hasMeasured: boolean, researchBacked: boolean): BehaviorRec['confidence'] => (hasMeasured && measured!.n >= 20 ? 'high' : hasMeasured ? 'medium' : researchBacked ? 'medium' : 'low');

  // 1. Target size
  const nearMissRate = measured ? measured.errorSessions.est : 0;
  if (n(f, 'size') < 44 || (measured && nearMissRate > 0.15)) {
    const ev: BehaviorRec['evidence'] = [{ kind: 'calculated', text: `Smallest target side ${f.size}px (WCAG 2.5.8 minimum 24px; Apple/Material recommend 44–48px for touch).` }];
    if (measured) ev.push({ kind: 'measured', text: `${fmtPct(nearMissRate)} of ${measured.n} sessions had an interaction error (near-miss, repeat or wrong target).` });
    out.push({ id: 'size', problem: 'The CTA is a small motor target.', evidence: ev, factors: ['size', 'input'], improvement: 'Increase the hit area to at least 44–48px (padding can enlarge it without changing the visual).', benefit: 'Lower motor effort and fewer misses, especially on touch and for people with motor impairments.', tradeoffs: 'Larger targets take space and can over-emphasise secondary actions.', sources: ['nng-fitts', 'wcag-target-min', 'apple-hig-a11y', 'material-a11y'], confidence: conf(!!measured && nearMissRate > 0.15, true), ctaPatch: { visual: { minTarget: 48, height: Math.max(48, c.visual.height) } }, priority: 80 });
  }

  // 2. Competing actions
  if (n(f, 'choices') >= 4 || n(f, 'competingVisual') >= 3) {
    out.push({ id: 'competing', problem: 'Many actions compete for the same decision.', evidence: [{ kind: 'calculated', text: `${f.choices} choices → ${Math.log2(n(f, 'choices') + 1).toFixed(2)} bits (Hick–Hyman).` }, { kind: 'heuristic', text: `Visual friction ${r.dims.visual.score}/100, cognitive ${r.dims.cognitive.score}/100.` }],
      factors: ['choices', 'competingVisual', 'prominence'], improvement: 'Remove or visually demote actions that don’t serve this step; keep one primary.', benefit: 'Simpler decision environment and clearer hierarchy.', tradeoffs: 'Some users genuinely need the secondary paths. Removing them can raise abandonment for those users.', sources: ['hick-1952', 'lawsofux-hick', 'johnson-2012'], confidence: 'medium',
      ctaPatch: { context: { competingActions: Math.max(1, c.context.competingActions - 2), primaryCount: 1 } }, priority: 60 });
  }

  // 3. Ambiguous copy
  const clarityReported = measured?.survey.clarity.n ? measured.survey.clarity.mean : NaN;
  if (n(f, 'clarity') < 75 || clarityReported < 5) {
    const alt = analyzeCopy(c).alternatives[0];
    const ev: BehaviorRec['evidence'] = [{ kind: 'heuristic', text: `Copy clarity ${f.clarity}/100 for “${c.copy.label}”.` }];
    if (isFinite(clarityReported)) ev.push({ kind: 'reported', text: `Participants rated clarity ${clarityReported.toFixed(1)}/7 (n=${measured!.survey.clarity.n}).` });
    out.push({ id: 'copy', problem: 'The label may not make the outcome clear.', evidence: ev, factors: ['clarity', 'uncertainty', 'outcomeConfidence'], improvement: alt ? `Replace with a specific verb + object, e.g. “${alt}”.` : 'Use a specific verb + object.', benefit: 'Less uncertainty and fewer unintended activations.', tradeoffs: 'Longer labels wrap and grow in translation. Specific labels may reduce exploratory clicks, which can be a good thing.', sources: ['nng-ui-copy', 'nng-get-started', 'nng-recognition'], confidence: conf(isFinite(clarityReported), true), ctaPatch: alt ? { copy: { label: alt } } : undefined, priority: 70 });
  }

  // 4. Trust before sensitive info
  if (n(f, 'personalInfo') >= 50 && n(f, 'trust') < 65 || n(f, 'risk') - n(f, 'trust') > 15) {
    const tr = measured?.survey.trust.n ? measured.survey.trust.mean : NaN;
    const ev: BehaviorRec['evidence'] = [{ kind: 'heuristic', text: `Perceived risk ${f.risk} vs. trust ${f.trust}; personal information ${f.personalInfo}/100.` }];
    if (isFinite(tr)) ev.push({ kind: 'reported', text: `Participants rated trustworthiness ${tr.toFixed(1)}/7 (n=${measured!.survey.trust.n}).` });
    out.push({ id: 'trust', problem: 'The action asks for more trust than the interface has earned.', evidence: ev, factors: ['trust', 'risk', 'personalInfo'], improvement: 'Introduce relevant, genuine trust signals before asking for sensitive information: security, regulation, cancellation or return terms, and why the data is needed.', benefit: 'Lower perceived risk at the moment of commitment.', tradeoffs: 'Extra content adds density. Generic or fake badges can reduce trust.', sources: ['pavlou-2003', 'baymard-checkout'], confidence: conf(isFinite(tr), true),
      ctaPatch: { copy: { supporting: c.context.purpose === 'account' ? 'Regulated bank · Your data is encrypted · Takes about 5 minutes' : c.context.purpose === 'purchase' ? 'Secure checkout · Free returns within 30 days' : 'Cancel anytime · We never share your data' } }, factorPatch: { trust: Math.min(100, n(f, 'trust') + 15), risk: Math.max(0, n(f, 'risk') - 10) }, priority: 65 });
  }

  // 5. Explain outcome
  const und = measured?.survey.understoodNext.n ? measured.survey.understoodNext.mean : NaN;
  if (n(f, 'outcomeConfidence') < 55 || und < 5) {
    out.push({ id: 'outcome', problem: 'Users may not know what happens after they click.', evidence: [{ kind: 'heuristic', text: `Outcome confidence ${f.outcomeConfidence}/100.` }, ...(isFinite(und) ? [{ kind: 'reported' as const, text: `“Did you understand what would happen next?” ${und.toFixed(1)}/7.` }] : [])],
      factors: ['outcomeConfidence', 'uncertainty'], improvement: 'Explain the outcome before activation in one line of supporting text (what happens, how long, whether it can be undone).', benefit: 'Fewer hesitant pauses and fewer reversals after activation.', tradeoffs: 'More text near the button. Keep it to one line.', sources: ['nng-ui-copy'], confidence: conf(isFinite(und), false),
      ctaPatch: c.copy.supporting ? undefined : { copy: { supporting: 'Takes about 2 minutes · You can change this later' } }, priority: 50 });
  }

  // 6. Steps
  const slowComplete = measured && isFinite(measured.timeToComplete.est) && measured.timeToComplete.est > 60000;
  if (n(f, 'steps') >= 3 || n(f, 'formFields') >= 8 || slowComplete) {
    out.push({ id: 'steps', problem: 'Completing the action takes many steps.', evidence: [{ kind: 'heuristic', text: `${f.steps} steps, ${f.formFields} form fields → interaction friction ${r.dims.interaction.score}/100.` }, ...(measured && isFinite(measured.timeToComplete.est) ? [{ kind: 'measured' as const, text: `Typical time to completion ${fmtMs(measured.timeToComplete.est)} (n=${measured.timeToComplete.n}).` }] : [])],
      factors: ['steps', 'formFields', 'accountRequired'], improvement: 'Remove unnecessary steps and fields; allow guest checkout or defer account creation; pre-fill what you know.', benefit: 'Lower completion effort and fewer chances to abandon.', tradeoffs: 'Merging steps raises per-screen density. Removing a review step can increase mistakes, so keep confirmation for high-stakes actions.', sources: ['baymard-checkout', 'nng-progressive'], confidence: conf(!!slowComplete, true),
      factorPatch: { steps: Math.max(1, n(f, 'steps') - 1), formFields: Math.max(0, n(f, 'formFields') - 3) }, priority: 55 });
  }

  // 7. Hierarchy / discoverability
  const slowFirst = measured && isFinite(measured.timeToHover.est) && measured.timeToHover.est > 5000;
  if (n(f, 'prominence') < 55 || slowFirst) {
    out.push({ id: 'hierarchy', problem: 'The CTA may be hard to discover.', evidence: [{ kind: 'heuristic', text: `Prominence ${f.prominence}/100; visual friction ${r.dims.visual.score}/100.` }, ...(slowFirst ? [{ kind: 'measured' as const, text: `Typical time from exposure to first hover ${fmtMs(measured!.timeToHover.est)} (a behavioural proxy, not attention).` }] : [])],
      factors: ['prominence', 'contrast', 'positionFit'], improvement: 'Strengthen visual hierarchy: solid fill, distinct from surface, one primary per view, placed where users expect it.', benefit: 'Easier to find, especially for scanning users.', tradeoffs: 'If everything is emphasised, nothing is. Don’t raise prominence of a CTA that shouldn’t be the main path.', sources: ['material-buttons', 'sdt', 'nng-fitts'], confidence: conf(!!slowFirst, false),
      ctaPatch: { visual: { variant: 'solid', hierarchy: c.context.purpose === 'destructive' ? 'destructive' : 'primary' } }, priority: 58 });
  }

  // 8. Premature promotional CTA
  if (['modal', 'notification'].includes(c.context.placement) && (c.trigger.rules.some((x) => x.type === 'page-load') || n(f, 'journeyFit') < 50)) {
    out.push({ id: 'timing', problem: 'A promotional CTA interrupts before users have context.', evidence: [{ kind: 'heuristic', text: `Overlay placement with ${c.trigger.rules.some((x) => x.type === 'page-load') ? 'page-load trigger' : 'low journey fit'}.` }], factors: ['journeyFit', 'distractions'],
      improvement: 'Delay it until users have engaged (e.g. ≥50% scroll or after a completed step), cap it at once per session, and make it easy to dismiss.', benefit: 'Less interruption and fewer reflexive dismissals.', tradeoffs: 'Fewer people will see it, so measure completions per visitor, not impressions.', sources: ['nng-popups', 'google-interstitials'], confidence: 'medium',
      ctaPatch: { trigger: { rules: [{ id: 'sd', type: 'scroll-depth', op: 'gte', value: 50 }], frequencyCap: 1, dismissible: true, delayMs: 0 } }, priority: 62 });
  }

  // 9. Feedback / repeat clicks
  if ((measured && measured.n > 0 && measured.errorsPerSession > 0.3) || n(f, 'unclearFeedback') > 40) {
    out.push({ id: 'feedback', problem: 'Feedback after clicking may be unclear.', evidence: [{ kind: 'heuristic', text: `Unclear-feedback factor ${f.unclearFeedback}/100; loading ${f.loadingMs} ms.` }, ...(measured ? [{ kind: 'measured' as const, text: `${measured.errorsPerSession.toFixed(2)} interaction errors per session.` }] : [])], factors: ['unclearFeedback', 'loadingMs'],
      improvement: 'Show an immediate pressed state, a loading indicator for anything over ~1s, an announced result, and ignore clicks while busy.', benefit: 'Fewer repeat clicks and duplicate submissions.', tradeoffs: 'None significant. Keep animations subtle and respect reduced motion.', sources: ['nng-response-times', 'wcag-status'], confidence: conf(!!measured, true),
      ctaPatch: { interaction: { loading: 'spinner', announceStatus: true, preventDoubleSubmit: true } }, priority: 52 });
  }

  // 10. Accessibility barriers
  if (n(f, 'a11yBarriers') > 0) {
    const fixed = applyAllFixes(c);
    out.push({ id: 'a11y', problem: `${f.a11yBarriers} accessibility barrier(s) detected.`, evidence: [{ kind: 'heuristic', text: `Automated WCAG 2.2 checks; accessibility friction ${r.dims.accessibility.score}/100.` }], factors: ['a11yBarriers', 'contrast', 'size', 'focusVisible'],
      improvement: 'Apply the accessibility fixes (contrast, target size, focus, status announcements).', benefit: 'Removes barriers that block some users entirely, which no amount of persuasion can offset.', tradeoffs: 'Colour changes may need brand review.', sources: ['wcag-new-22'], confidence: 'high', fullConfig: fixed.config, priority: 90 });
  }

  // 11. Fast but unsuccessful
  if (measured && measured.activation.est > 0.6 && measured.completion.est < 0.5) {
    out.push({ id: 'fast-not-successful', problem: 'Many participants activate the CTA but don’t complete the action.', evidence: [{ kind: 'measured', text: `Activation ${fmtPct(measured.activation.est)} vs. completion ${fmtPct(measured.completion.est)} (n=${measured.n}).` }], factors: ['clarity', 'outcomeConfidence', 'steps'],
      improvement: 'Check whether the CTA promised something the flow doesn’t deliver, and whether the follow-up asks for more than expected.', benefit: 'Activations that reflect genuine intent.', tradeoffs: 'A clearer CTA may get fewer clicks but more completions.', sources: ['nng-get-started'], confidence: conf(true, false), priority: 85 });
  }
  return out.sort((a, b) => b.priority - a.priority);
}

export function applyRec(c: CTAConfig, rec: BehaviorRec): CTAConfig {
  if (rec.fullConfig) return { ...rec.fullConfig, id: c.id, name: c.name };
  return rec.ctaPatch ? mergeCTA(c, rec.ctaPatch) : c;
}
