// Design quality: the twelve categories of the Design Intelligence brief, scored with the same method as
// the audit's dimensions (src/scoring/dimensions.ts: penalties per finding by severity, at least two checks
// for a score, confidence from how many were measured). Inputs are the audit's checks plus the design
// analyses (visual hierarchy today; composition, typography, colour and components as they are built).
import { scoreWith, type CheckInput, type Confidence, type Contribution } from '../scoring/dimensions';
import { ruleId, type AuditCategory, type PageAudit } from '../audit/engine';
import { CHECK_TITLE, type Hierarchy } from './hierarchy';
import { COMPOSITION_CHECK, type Composition } from './composition';

export type QualityId = 'hierarchy' | 'composition' | 'typography' | 'colour' | 'layout' | 'components' | 'system' | 'accessibility' | 'cognitive' | 'interaction' | 'responsive' | 'conversion';
export const QUALITY: { id: QualityId; label: string; criteria: string; notCovered: string }[] = [
  { id: 'hierarchy', label: 'Visual hierarchy', criteria: 'One clear focal point; the headline and main action lead; supporting content steps down in prominence; no competing actions.', notCovered: 'Prominence is predicted from visual properties, not measured on people.' },
  { id: 'composition', label: 'Composition and balance', criteria: 'Edges line up exactly; headings sit with their content; the first screen is balanced, uncrowded and invites scrolling; sections are visibly separate.', notCovered: 'Whether an asymmetry is intended is judged, not known; aesthetic quality is not scored.' },
  { id: 'typography', label: 'Typography', criteria: 'A type scale with distinct steps; readable body size, line height and line length; few families.', notCovered: 'Font pairing and brand fit are not judged.' },
  { id: 'colour', label: 'Colour and contrast', criteria: 'Text and controls meet contrast; a small palette; colour used for meaning.', notCovered: 'Colour roles and harmony come with the colour analysis.' },
  { id: 'layout', label: 'Layout and spacing', criteria: 'Vertical spacing follows a scale; nothing overflows; layouts adapt (Figma: Auto Layout).', notCovered: 'The column grid and section spacing are measured and shown in Composition but not scored: on well-known pages they vary on purpose.' },
  { id: 'components', label: 'Component consistency', criteria: 'Few button styles and corner radii; buttons and links labelled consistently.', notCovered: 'Cards, inputs, tabs and other components come with the component analysis.' },
  { id: 'system', label: 'Design system maturity', criteria: 'Colours, type and spacing from small sets; Figma: components from the library, named layers.', notCovered: 'Tokens and documentation outside the page are not seen.' },
  { id: 'accessibility', label: 'Accessibility', criteria: 'WCAG 2.2: contrast, names and labels, headings, language, keyboard focus, order and traps, target size.', notCovered: 'Screen-reader behaviour beyond names and roles is not tested.' },
  { id: 'cognitive', label: 'Cognitive load', criteria: 'A limited number of choices; comfortable reading; not too much competing at once; value before the ask.', notCovered: 'Mental effort is inferred from the page, not measured on people.' },
  { id: 'interaction', label: 'Interaction design', criteria: 'Visible focus, no traps, nothing covering actions, fast loading and little layout shift.', notCovered: 'Hover, pressed and error states, and motion, are not captured.' },
  { id: 'responsive', label: 'Responsive behaviour', criteria: 'Content fits every captured width; nothing important hidden or reordered on phones; targets sized for touch.', notCovered: 'Only the captured widths are checked.' },
  { id: 'conversion', label: 'Conversion readiness', criteria: 'A visible, well-labelled main action early; pricing clear; value before the ask; honest patterns.', notCovered: 'Readiness from design conventions, not a predicted conversion rate.' },
];

/** Where each check counts (first entry is its main category). Checks not listed fall back to their audit area. */
export const QUALITY_MAP: Record<string, QualityId[]> = {
  'h-headline': ['hierarchy'], 'h-sizes': ['hierarchy', 'typography'], 'h-late': ['hierarchy', 'conversion'], 'fold-summary': ['hierarchy', 'conversion'], 'cta-rivals': ['hierarchy', 'conversion'], 'r-headline': ['hierarchy', 'responsive'], 'p-price-weight': ['hierarchy', 'conversion'],
  'hi-competing': ['hierarchy', 'conversion'], 'hi-cta-missed': ['hierarchy', 'conversion'], 'hi-flat': ['hierarchy', 'composition'], 'hi-decor': ['hierarchy'], 'hi-headline': ['hierarchy', 'typography'], 'hi-density': ['cognitive', 'hierarchy'],
  'l-align': ['composition', 'layout'],
  'co-align': ['composition', 'layout'], 'co-rhythm': ['layout', 'system'], 'co-proximity': ['composition', 'cognitive'], 'co-balance': ['composition'], 'co-density': ['cognitive', 'composition'], 'co-sections': ['composition', 'cognitive'], 'co-floor': ['composition', 'conversion'], 'r-whitespace': ['composition', 'responsive'], 'p-cls': ['interaction', 'composition'],
  'ty-scale': ['typography', 'system'], 't-body': ['typography', 'accessibility'], 't-leading': ['typography'], 't-measure': ['typography', 'cognitive'], 'h-fonts': ['typography', 'system'], 'f-fonts': ['typography', 'system'], 'vis-fonts': ['typography', 'system'], 'r-input-zoom': ['responsive', 'typography'],
  'col-palette': ['colour', 'system'], 'col-semantic': ['colour'], 't-contrast': ['colour', 'accessibility'], 'cta-contrast': ['colour', 'conversion'],
  'l-spacing': ['layout', 'system'], 'f-spacing': ['layout', 'system'], 'r-overflow': ['layout', 'responsive'], 'f-autolayout': ['layout', 'responsive'],
  'comp-buttons': ['components', 'system'], 'comp-radii': ['components', 'system'], 'c-buttons': ['components'], 'f-detached': ['system', 'components'], 'f-names': ['system'],
  'a-headings': ['accessibility', 'hierarchy'], 'kb-focus': ['interaction', 'accessibility'], 'kb-order': ['interaction', 'accessibility'], 'kb-trap': ['interaction', 'accessibility'], 'kb-hidden': ['interaction', 'accessibility'], 'kb-reach': ['interaction', 'accessibility'], 'r-targets': ['responsive', 'accessibility'],
  'ux-choices': ['cognitive'], 'c-reading': ['cognitive'], 'n-items': ['cognitive'], 'cv-value': ['conversion', 'cognitive'], 'b-fineprint': ['conversion', 'cognitive'], 'ux-dialog': ['interaction', 'cognitive'],
  'cta-covered': ['interaction', 'conversion'], 'r-overlay': ['responsive', 'interaction'], 'p-lcp': ['interaction'], 'p-tbt': ['interaction'],
};
const AREA: Record<AuditCategory, QualityId[]> = { visual: ['composition'], typography: ['typography'], colour: ['colour'], layout: ['layout'], components: ['components'], ux: ['cognitive'], navigation: ['interaction'], accessibility: ['accessibility'], responsive: ['responsive'], content: ['cognitive'], conversion: ['conversion'], performance: ['interaction'] };
const mapOf = (rule: string, area: AuditCategory): QualityId[] => QUALITY_MAP[rule] ?? QUALITY_MAP[rule.replace(/-[^-]*$/, '')] ?? (rule.startsWith('a-') ? ['accessibility'] : rule.startsWith('cta-') || rule.startsWith('p-') || rule.startsWith('x-') || rule.startsWith('b-') || rule === 'trust' ? ['conversion'] : rule.startsWith('r-') ? ['responsive'] : rule.startsWith('n-') ? ['interaction'] : AREA[area] ?? []);

export interface QualityScore { id: QualityId; label: string; score: number | null; confidence: Confidence | null; checks: number; measured: number; found: number; passed: number; reason?: string; contributions: Contribution[] }
export interface Quality { scores: QualityScore[]; overall: number | null; evaluated: number; withHierarchy: boolean }

/** The design quality of an audited page; with a hierarchy analysis its findings and passes count too (as predictions). */
export function designQuality(a: PageAudit, h?: Hierarchy | null, c?: Composition | null): Quality {
  const found: CheckInput[] = a.issues.filter((i) => !i.experimental && i.severity !== 'info').map((i) => ({ rule: ruleId(i.id), area: i.category, title: i.title, measured: i.measured, severity: i.severity }));
  const passed: CheckInput[] = a.passes.map((p) => ({ rule: ruleId(p.id), area: p.category, title: p.title, measured: p.measured }));
  const assessed = new Set<AuditCategory>([...a.issues.map((i) => i.category), ...a.passes.map((p) => p.category)]);
  if (h) {
    assessed.add('visual');
    for (const f of h.flags) found.push({ rule: f.id, area: 'visual', title: f.title, measured: false, severity: f.severity });
    for (const id of h.passed) passed.push({ rule: id, area: 'visual', title: CHECK_TITLE[id], measured: false });
  }
  if (c) {
    assessed.add('layout');
    for (const f of c.flags) found.push({ rule: f.id, area: 'layout', title: f.title, measured: f.measured, severity: f.severity });
    for (const id of c.passed) passed.push({ rule: id, area: 'layout', title: COMPOSITION_CHECK[id], measured: id === 'co-align' || id === 'co-rhythm' || id === 'co-proximity' });
  }
  const scores = scoreWith(QUALITY, mapOf, found, passed, assessed) as QualityScore[];
  const ev = scores.filter((s) => s.score !== null);
  return { scores, overall: ev.length ? Math.round(ev.reduce((n, s) => n + s.score!, 0) / ev.length) : null, evaluated: ev.length, withHierarchy: !!h };
}
