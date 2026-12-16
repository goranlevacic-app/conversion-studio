import type { CTAConfig, Category, CategoryScore, Evaluation, Finding, Weights } from './types';
import { DEFAULT_WEIGHTS, defaultCTA, mergeCTA } from './defaults';
import { BUILT_IN_PRESETS } from './presets';
import { accessibilityFindings } from './accessibility';
import { copyFindings } from './copy';
import { contextRules, hierarchyRules, interactionRules, placementRules, triggerRules, trustRules, CUSTOM_RULES, strengthsOf, type Rule } from './rules';

export const CATEGORIES: { id: Category; label: string; blurb: string }[] = [
  { id: 'hierarchy', label: 'Visual hierarchy & prominence', blurb: 'Emphasis level, competing actions, size and fill contrast against the surface.' },
  { id: 'copy', label: 'Copy clarity & effectiveness', blurb: 'Verb-led, specific, purpose-matched, concise labels and supporting text.' },
  { id: 'context', label: 'Contextual relevance', blurb: 'Fit with journey stage, intent, commitment, auth status and platform.' },
  { id: 'accessibility', label: 'Accessibility', blurb: 'WCAG 2.2 checks: contrast, target size, focus, naming, motion, status, reflow.' },
  { id: 'placement', label: 'Placement & discoverability', blurb: 'Whether users will look for this action where it is placed, on this platform.' },
  { id: 'interaction', label: 'Interaction & usability', blurb: 'Feedback timing, loading/success/error states, double-submit protection.' },
  { id: 'trigger', label: 'Trigger timing', blurb: 'When and how often the CTA appears; intrusiveness and dismissal.' },
  { id: 'trust', label: 'Trust & perceived value', blurb: 'Value proposition, reassurance, and absence of manipulative patterns.' },
];

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 } as const;

const run = (rules: Rule[], c: CTAConfig): Finding[] =>
  rules.flatMap((r) => {
    const out = r(c);
    return out ? (Array.isArray(out) ? out : [out]) : [];
  });

export function allFindings(c: CTAConfig): Finding[] {
  return [
    ...run(hierarchyRules, c),
    ...copyFindings(c),
    ...run(contextRules, c),
    ...accessibilityFindings(c),
    ...run(placementRules, c),
    ...run(interactionRules, c),
    ...run(triggerRules, c),
    ...run(trustRules, c),
    ...run(CUSTOM_RULES, c),
  ];
}

/** The most a CTA can score while it still carries a template's claims unconfirmed. */
export const DRAFT_CAP = 75;
let templateTexts: Set<string> | null = null;
/** Supporting lines and value propositions as the built-in templates ship them. */
function templateClaimSet(): Set<string> {
  if (templateTexts) return templateTexts;
  const all = [defaultCTA(), ...BUILT_IN_PRESETS.map((p) => mergeCTA(defaultCTA(), p.patch))];
  templateTexts = new Set(all.flatMap((x) => [x.copy.supporting, x.copy.valueProp]).map((t) => t.trim()).filter(Boolean));
  return templateTexts;
}
/** Template claims still in the design, not yet edited or confirmed as true for the product. */
export function draftClaims(c: CTAConfig): string[] {
  if (c.copy.claimsConfirmed) return [];
  const set = templateClaimSet();
  return [c.copy.supporting, c.copy.valueProp].map((t) => t.trim()).filter((t) => t && set.has(t));
}

/**
 * Category score = 100 − Σ deductions (floored at 0). Deductions are fixed per rule
 * and visible in the UI. Overall = Σ(weight × score) / Σ weight.
 * This is a heuristic design assessment, not a conversion prediction.
 */
export function evaluate(c: CTAConfig, weights: Weights = DEFAULT_WEIGHTS): Evaluation {
  const findings = allFindings(c).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.deduction - a.deduction);
  const byCat: Record<string, number> = {};
  const categories: CategoryScore[] = CATEGORIES.map(({ id }) => {
    const fs = findings.filter((x) => x.category === id);
    byCat[id] = fs.length;
    const score = Math.max(0, 100 - fs.reduce((s, x) => s + x.deduction, 0));
    return { category: id, score, findings: fs };
  });
  const totalW = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  let overall = categories.reduce((s, cs) => s + cs.score * (weights[cs.category] || 0), 0) / totalW;
  // A critical accessibility or manipulation issue caps the overall score: a pretty button that
  // excludes users or deceives them is not "effective".
  const hasCritical = findings.some((x) => x.severity === 'critical' && (x.category === 'accessibility' || x.category === 'trust'));
  if (hasCritical) overall = Math.min(overall, 69);
  // Template claims (“No credit card required”, “14 days”) unchanged and unconfirmed: a draft, not “Strong”.
  const draft = draftClaims(c);
  if (draft.length) overall = Math.min(overall, DRAFT_CAP);
  return { overall: Math.round(overall), categories, findings, strengths: strengthsOf(c, byCat), conflicts: conflicts(c), weights, ...(draft.length ? { draft } : {}) };
}

export const CRITICAL_CAP = 69;

/** Design decisions that contradict each other (reported separately from findings). */
export function conflicts(c: CTAConfig): Finding[] {
  const out: Finding[] = [];
  const add = (title: string, detail: string) => out.push({ ruleId: 'conflict.' + out.length, category: 'context', severity: 'medium', evidence: 'convention', title, detail, suggestion: '', deduction: 0, sources: [] });
  if (c.copy.tone === 'urgent' && c.context.user.trust === 'low') add('Urgent tone vs. low-trust audience', 'Pressure tends to amplify hesitation when trust is not yet established.');
  if (c.visual.hierarchy === 'primary' && c.visual.variant === 'text') add('“Primary” hierarchy with text-only variant', 'Hierarchy says most important; styling says least important.');
  if (c.context.user.commitment === 'low' && ['purchase', 'subscription'].includes(c.context.purpose)) add('Low commitment level vs. purchase/subscription purpose', 'Paying is by definition a higher-commitment action. Check the commitment setting.');
  if (c.context.platform === 'native-mobile' && c.context.user.input === 'mouse') add('Native mobile app with mouse input', 'Check the input method.');
  if (c.interaction.respectReducedMotion === false && c.context.user.a11yNeeds.includes('reduced-motion')) add('Audience needs reduced motion, but motion is forced', 'Enable “Respect reduced motion”.');
  if (c.copy.personalization === 'first-person' && c.copy.tone === 'formal') add('First-person (“my”) copy with a formal tone', 'First-person labels read as conversational; check the tone is consistent.');
  if (c.trigger.dismissible === false && c.trigger.durationMs > 0 && ['modal'].includes(c.context.placement)) add('Non-dismissible modal that auto-closes', 'Users can neither close it nor control when it leaves.');
  if (c.copy.urgency !== 'none' && c.context.journey === 'awareness') add('Urgency at the awareness stage', 'Users who just met the product have little reason to act fast.');
  return out;
}

export function applyAllFixes(c: CTAConfig, weights?: Weights): { config: CTAConfig; applied: string[] } {
  let cur = c;
  const applied: string[] = [];
  for (let pass = 0; pass < 3; pass++) {
    const fixes = evaluate(cur, weights).findings.filter((x) => x.fix && !applied.includes(x.ruleId));
    if (!fixes.length) break;
    for (const fx of fixes) {
      cur = fx.fix!(cur);
      applied.push(fx.ruleId);
    }
  }
  return { config: cur, applied };
}

export function scoreBand(score: number, draft = false) {
  if (draft) return { label: 'Draft', tone: 'ok' as const };
  if (score >= 85) return { label: 'Strong', tone: 'good' as const };
  if (score >= 70) return { label: 'Solid, with gaps', tone: 'ok' as const };
  if (score >= 50) return { label: 'Needs work', tone: 'warn' as const };
  return { label: 'Significant issues', tone: 'bad' as const };
}
