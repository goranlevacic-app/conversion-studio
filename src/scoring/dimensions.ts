// The scoring framework: twelve dimensions of a design, each scored 0–100 only from the checks that
// produced a result for it, with the evidence and a confidence level beside the number. A dimension with
// too little evidence is "not evaluated" rather than given a score. Checks map to one primary dimension
// (full weight) and optionally secondary ones (half weight); the map is listed here so it can be read.
import type { AuditCategory, Severity } from '../audit/engine';

export type DimId = 'visual' | 'hierarchy' | 'usability' | 'accessibility' | 'system' | 'navigation' | 'interaction' | 'cognitive' | 'responsive' | 'conversion' | 'trust' | 'platform';

export interface Dimension { id: DimId; label: string; criteria: string; notCovered: string }
export const DIMENSIONS: Dimension[] = [
  { id: 'visual', label: 'Visual design quality', criteria: 'A small, consistent palette; colour used for meaning; alignment to a grid; consistent spacing and fonts.', notCovered: 'Aesthetic taste and brand fit are not judged.' },
  { id: 'hierarchy', label: 'Visual hierarchy', criteria: 'One clear headline; a type scale with distinct steps; the main action stands out from the rest; the key message appears early.', notCovered: 'Where people actually look is not measured (no eye tracking).' },
  { id: 'usability', label: 'Usability', criteria: 'A clear primary action, descriptive buttons and links, readable body text, no dialog in the way on arrival.', notCovered: 'Task success needs testing with people; one page shows part of a task.' },
  { id: 'accessibility', label: 'Accessibility', criteria: 'WCAG 2.2: text and control contrast, names for controls and images, labels, headings, language, keyboard focus, order and traps.', notCovered: 'Screen-reader behaviour beyond names and roles, captions and cognitive accessibility are not tested.' },
  { id: 'system', label: 'Design system consistency', criteria: 'Few button styles and corner radii; fonts and colours from a small set; components used consistently (Figma: from the library, named).', notCovered: 'Hover, pressed, disabled and error states can’t be seen in a capture.' },
  { id: 'navigation', label: 'Navigation efficiency', criteria: 'Navigation exists and fits on small screens; current location shown; a manageable number of items; search and footer where expected.', notCovered: 'How quickly people find things needs a tree test or analytics.' },
  { id: 'interaction', label: 'Interaction quality', criteria: 'Visible keyboard focus in a logical order, no traps, nothing covering the main action, fast loading (LCP), little layout shift (CLS), little main-thread blocking.', notCovered: 'Interaction latency (INP) needs real interactions; motion and feedback states aren’t captured.' },
  { id: 'cognitive', label: 'Cognitive load', criteria: 'A limited number of choices and navigation items, comfortable line length and reading level, value explained before prices, no hidden fine print.', notCovered: 'Mental effort is inferred from the page, not measured on people.' },
  { id: 'responsive', label: 'Responsive design', criteria: 'Content fits every captured width; nothing important hidden or reordered on phones; the headline and key content stay early.', notCovered: 'Only the captured widths are checked; rotation and zoom are not.' },
  { id: 'conversion', label: 'Conversion readiness', criteria: 'A visible, prominent, well-labelled main action above the fold; pricing visible and comparable; value stated before the ask.', notCovered: 'This is readiness from design conventions, not a predicted conversion rate.' },
  { id: 'trust', label: 'User trust', criteria: 'Trust signals near the decision; no pre-ticked boxes, fake timers or hidden fine print; prices shown openly.', notCovered: 'Brand reputation and reviews off the page are not assessed.' },
  { id: 'platform', label: 'Platform compliance', criteria: 'Touch targets of 44px or more on phones, inputs at 16px so iOS doesn’t zoom, a phone menu, body text sized for small screens.', notCovered: 'Apple Human Interface and Material guidelines for native apps come with mobile app analysis.' },
];
export const DIM_LABEL: Record<DimId, string> = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d.label])) as Record<DimId, string>;

/** Where each check counts. First entry is the primary dimension. Checks not listed fall back to their area. */
export const RULE_DIMS: Record<string, DimId[]> = {
  // Accessibility (WCAG)
  'a-alt': ['accessibility'], 'a-dialog-name': ['accessibility'], 'a-headings': ['accessibility', 'hierarchy'], 'a-labels': ['accessibility', 'usability'], 'a-lang': ['accessibility'],
  'a-main': ['accessibility'], 'a-skip': ['accessibility', 'navigation'], 'a-unnamed': ['accessibility'], 't-contrast': ['accessibility', 'visual'], 'cta-contrast': ['accessibility', 'conversion'],
  'kb-focus': ['interaction', 'accessibility'], 'kb-order': ['interaction', 'accessibility'], 'kb-trap': ['interaction', 'accessibility'], 'kb-hidden': ['interaction', 'accessibility'], 'kb-reach': ['interaction', 'accessibility'],
  // Hierarchy and typography
  'h-headline': ['hierarchy'], 'h-sizes': ['hierarchy'], 'h-fonts': ['system', 'visual'], 'h-late': ['hierarchy', 'conversion'], 'fold-summary': ['hierarchy', 'conversion'], 'cta-rivals': ['hierarchy', 'conversion'],
  'ty-scale': ['hierarchy', 'system'], 't-body': ['usability', 'platform'], 't-leading': ['usability'], 't-measure': ['cognitive', 'usability'], 'f-fonts': ['system'], 'vis-fonts': ['system', 'visual'],
  // Visual and layout
  'col-palette': ['visual', 'system'], 'col-semantic': ['visual'], 'l-align': ['visual'], 'l-spacing': ['visual', 'system'], 'f-spacing': ['system', 'visual'],
  // Components / system
  'comp-buttons': ['system'], 'comp-radii': ['system', 'visual'], 'f-detached': ['system'], 'f-names': ['system'], 'f-autolayout': ['responsive', 'system'],
  // Usability and content
  'ux-primary': ['usability', 'conversion'], 'ux-dialog': ['usability', 'interaction'], 'ux-choices': ['cognitive'], 'c-buttons': ['usability'], 'c-links': ['usability'], 'c-reading': ['cognitive'],
  // Navigation
  'n-none': ['navigation'], 'n-mobile': ['navigation', 'platform'], 'n-current': ['navigation'], 'n-items': ['navigation', 'cognitive'], 'n-search': ['navigation'], 'n-footer': ['navigation'], 'n-pricing': ['navigation'],
  // Performance → interaction
  'p-lcp': ['interaction'], 'p-cls': ['interaction', 'visual'], 'p-tbt': ['interaction'], 'p-weight': ['interaction'], 'p-img-size': ['interaction'],
  // Responsive and platform
  'r-headline': ['responsive', 'hierarchy'], 'r-hidden': ['responsive'], 'r-order': ['responsive'], 'r-whitespace': ['responsive'], 'r-overflow': ['responsive'], 'r-overlay': ['responsive', 'usability'],
  'r-targets': ['platform', 'accessibility'], 'r-input-zoom': ['platform'], 'cta-size': ['platform', 'conversion'],
  // Conversion and trust
  'cta-none': ['conversion'], 'cta-fold': ['conversion'], 'x-cta-fold': ['conversion', 'responsive'], 'cta-covered': ['conversion', 'interaction'], 'x-cta-label': ['conversion', 'usability'],
  'cv-value': ['conversion', 'cognitive'], 'p-cards': ['conversion'], 'p-recommend': ['conversion'], 'p-price-weight': ['conversion', 'hierarchy'], 'p-visible': ['conversion', 'trust'], 'x-prices': ['trust', 'conversion'], 'x-plans': ['conversion', 'responsive'],
  trust: ['trust'], 'b-prechecked': ['trust'], 'b-timer': ['trust'], 'b-fineprint': ['trust', 'cognitive'],
};
/** Where a check from an area counts when it isn't in RULE_DIMS. */
const AREA_DIMS: Record<AuditCategory, DimId[]> = {
  visual: ['visual'], typography: ['hierarchy'], colour: ['visual'], layout: ['visual'], components: ['system'], ux: ['usability'], navigation: ['navigation'],
  accessibility: ['accessibility'], responsive: ['responsive'], content: ['usability'], conversion: ['conversion'], performance: ['interaction'],
};
export const dimsOf = (rule: string, area: AuditCategory): DimId[] => RULE_DIMS[rule] ?? RULE_DIMS[rule.replace(/-[^-]*$/, '')] ?? AREA_DIMS[area] ?? [];

export const SEVERITY_PENALTY: Record<Severity, number> = { critical: 30, major: 15, minor: 6, info: 0 };
/** Below this many checks with a result, a dimension is not evaluated. */
export const MIN_CHECKS = 2;

export type Confidence = 'high' | 'medium' | 'low';
export interface Contribution { rule: string; title: string; status: 'found' | 'passed'; measured: boolean; primary: boolean; severity?: Severity; penalty: number }
export interface DimensionScore {
  id: DimId; label: string; score: number | null; confidence: Confidence | null;
  checks: number; measured: number; found: number; passed: number;
  /** Why there is no score, when there isn't one. */
  reason?: string;
  contributions: Contribution[];
}
export interface CheckInput { rule: string; area: AuditCategory; title: string; measured: boolean; severity?: Severity }

export function confidenceOf(checks: number, measured: number): Confidence {
  const share = checks ? measured / checks : 0;
  if (checks >= 4 && share >= 0.6) return 'high';
  if (checks >= 3 || (checks >= 2 && share >= 0.5)) return 'medium';
  return 'low';
}

/** Scores each dimension from findings (with severity) and passed checks. Only areas the capture could assess count. */
export function scoreDimensions(found: CheckInput[], passed: CheckInput[], assessed: Set<AuditCategory>): DimensionScore[] {
  return scoreWith(DIMENSIONS, dimsOf, found, passed, assessed) as DimensionScore[];
}

/** The same scoring over any set of categories and any mapping of checks to them (src/intel/quality.ts uses it). */
export function scoreWith<I extends string>(defs: { id: I; label: string }[], mapOf: (rule: string, area: AuditCategory) => I[], found: CheckInput[], passed: CheckInput[], assessed: Set<AuditCategory>): (Omit<DimensionScore, 'id'> & { id: I })[] {
  const DIMENSIONS = defs; const dimsOf = mapOf;
  const by = new Map<I, Contribution[]>(DIMENSIONS.map((d) => [d.id, []]));
  const add = (c: CheckInput, status: 'found' | 'passed') => {
    if (!assessed.has(c.area)) return;
    dimsOf(c.rule, c.area).forEach((d, i) => {
      const list = by.get(d)!;
      const penalty = status === 'found' && c.severity ? SEVERITY_PENALTY[c.severity] * (i === 0 ? 1 : 0.5) : 0;
      list.push({ rule: c.rule, title: c.title, status, measured: c.measured, primary: i === 0, ...(c.severity ? { severity: c.severity } : {}), penalty });
    });
  };
  found.forEach((c) => add(c, 'found'));
  // A passed check counts once per rule, and not when the same rule also found something.
  const foundRules = new Set(found.map((c) => c.rule));
  const seen = new Set<string>();
  passed.forEach((c) => { if (foundRules.has(c.rule) || seen.has(c.rule)) return; seen.add(c.rule); add(c, 'passed'); });
  return DIMENSIONS.map((d) => {
    const list = by.get(d.id)!;
    const rules = new Map<string, Contribution>();
    for (const c of list) if (!rules.has(c.rule) || c.status === 'found') rules.set(c.rule, c);
    const checks = rules.size, measured = [...rules.values()].filter((c) => c.measured).length;
    const found = [...rules.values()].filter((c) => c.status === 'found').length;
    const base = { id: d.id, label: d.label, checks, measured, found, passed: checks - found, contributions: list.sort((a, b) => b.penalty - a.penalty) };
    if (checks < MIN_CHECKS) return { ...base, score: null, confidence: null, reason: checks ? 'Only one check produced a result for this dimension.' : 'No check produced a result for this dimension on this capture.' };
    const score = Math.max(0, Math.round(100 - list.reduce((n, c) => n + c.penalty, 0)));
    return { ...base, score, confidence: confidenceOf(checks, measured) };
  });
}
