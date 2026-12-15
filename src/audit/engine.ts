// Design & UX audit of a captured page: 12 categories, each finding located on the page, with its
// basis, whether it was measured or is a heuristic judgement, severity, effort, impact and an
// estimate label. Scores are computed only for categories that were actually checked.
// Reuses the device audit (live/visual.ts), the paywall/checkout analysis and the capture data
// (structure, styles, performance, keyboard) from the Reader extension.
import { SEVERITY_POINTS } from '../evidence/finding';
import type { Box, PageFacts } from '../live/facts';
import type { Capture, LayerNode, Shot } from '../live/capture';
import { auditDevice, crossDevice, type Finding, type DeviceAudit } from '../live/visual';
import { analyzeFacts, enrichFromFacts } from '../live/analyze';
import { answersToPaywall } from '../paywall/audit';
import { evaluatePaywall } from '../paywall/scoring';
import { sizeLabel } from '../live/capture';

export type AuditCategory = 'visual' | 'typography' | 'colour' | 'layout' | 'components' | 'ux' | 'navigation' | 'accessibility' | 'responsive' | 'content' | 'conversion' | 'performance';
import { scoreDimensions, type DimensionScore } from '../scoring/dimensions';
import { weightedOverall, PRESETS } from '../scoring/weights';
const BALANCED = PRESETS[0].weights;

export const CATEGORIES: { id: AuditCategory; label: string; criteria: string }[] = [
  { id: 'visual', label: 'Visual design', criteria: 'Composition, balance, aesthetics, consistency' },
  { id: 'typography', label: 'Typography', criteria: 'Hierarchy, readability, font sizes, line spacing' },
  { id: 'colour', label: 'Colour', criteria: 'Contrast, accessibility, semantic usage, consistency' },
  { id: 'layout', label: 'Layout', criteria: 'Alignment, spacing, grids, visual density' },
  { id: 'components', label: 'Components', criteria: 'Consistency, states, reusability, interaction patterns' },
  { id: 'ux', label: 'UX', criteria: 'Usability, clarity, cognitive load, discoverability' },
  { id: 'navigation', label: 'Navigation', criteria: 'Information architecture, orientation, findability' },
  { id: 'accessibility', label: 'Accessibility', criteria: 'WCAG criteria, contrast, keyboard navigation, touch targets' },
  { id: 'responsive', label: 'Responsive design', criteria: 'Breakpoints, adaptability, content prioritisation' },
  { id: 'content', label: 'Content', criteria: 'Clarity, relevance, hierarchy, microcopy' },
  { id: 'conversion', label: 'Conversion', criteria: 'CTA effectiveness, trust, friction, motivation' },
  { id: 'performance', label: 'Performance', criteria: 'Loading behaviour, layout shifts, interaction responsiveness' },
];
/** Parts of a category that a capture can't show; stated next to its score. */
export const NOT_ASSESSED: Partial<Record<AuditCategory, string>> = {
  components: 'Hover, focus and pressed states are checked on the main controls at the widest size (Reader 2.9+); disabled and error states can’t be seen in a capture.',
  performance: 'Measured once in your browser on your connection, without throttling: real phones on mobile networks are slower. Interaction responsiveness (INP) needs real interactions; blocking time is shown instead.',
  ux: 'Judged from one page; task flows come with journey analysis.',
  visual: 'Aesthetic quality is partly a matter of taste; these checks cover consistency only.',
};

export type Severity = 'critical' | 'major' | 'minor' | 'info';
export type Level = 'low' | 'medium' | 'high';
export type Basis = 'standard' | 'research' | 'convention' | 'heuristic';
export interface Issue {
  id: string; category: AuditCategory; severity: Severity; title: string;
  /** The rule's labelled precision is below the accuracy bar: listed, but not counted in scores. */
  experimental?: boolean;
  problem: string; recommendation: string; why: string;
  /** Measured: an objective measurement of the rendered page against a fixed threshold. Heuristic: a judgement. */
  measured: boolean; basis: Basis; source?: string;
  where: string; devices: string[]; boxes: Record<string, Box[]>;
  /** page: the same at every size (page code, performance); viewport: found at the listed sizes. */
  scope: 'page' | 'viewport';
  evidence: string[]; effort: Level; impact: Level; estimate: string; module?: string;
}
export interface Pass { id: string; category: AuditCategory; title: string; measured: boolean; devices: string[] }
export interface CategoryScore { id: AuditCategory; label: string; score: number | null; issues: number; measured: number; heuristic: number; passes: number }
export type PageType = 'pricing' | 'checkout' | 'paywall' | 'registration' | 'login' | 'product' | 'article' | 'home' | 'other';
export const PAGE_TYPE_LABEL: Record<PageType, string> = { pricing: 'Pricing page', checkout: 'Checkout', paywall: 'Paywall', registration: 'Registration', login: 'Sign in', product: 'Product page', article: 'Article', home: 'Home / landing page', other: 'Page' };
export interface PageAudit {
  url: string; title: string; pageType: PageType; pageTypeReason: string;
  devices: { id: string; label: string; width: number; height: number; audit: DeviceAudit }[];
  issues: Issue[]; passes: Pass[]; scores: CategoryScore[];
  /** The twelve scoring dimensions (src/scoring/dimensions.ts), unweighted. */
  dimensions: DimensionScore[];
  /** The mean of evaluated dimensions with equal weights; projects can weight them (src/scoring/weights.ts). */
  overall: number | null;
  counts: { critical: number; major: number; minor: number; info: number; measured: number; heuristic: number };
  specialised?: { kind: 'paywall' | 'checkout'; score: number; summary: string };
  viewports: ViewportScore[];
  /** What this audit could not see, in plain words (source, capture gaps, assumptions). */
  limits: string[];
}
export interface ViewportScore { device: string; label: string; width: number; height: number; score: number | null; counts: { critical: number; major: number; minor: number; info: number }; scores: CategoryScore[]; ctaInFirstScreen: boolean | null; overflow: boolean; usedWidth: number | null }

const SEV_ORDER: Record<Severity, number> = { critical: 0, major: 1, minor: 2, info: 3 };
// The same points the backlog uses to weigh findings (evidence/finding.ts).
const PENALTY: Record<Severity, number> = SEVERITY_POINTS;

// Rules whose labelled precision is below the accuracy bar (accuracy/labels.ts): their findings are still
// listed, marked experimental, but don't lower scores.
let excluded = new Set<string>();
export const setExcludedRules = (s: Set<string>) => { excluded = s; };
/** The rule behind an issue id: issue ids can carry a suffix per instance; paywall-scoring issues share one rule. */
export const ruleId = (id: string) => (id.startsWith('pw-') ? 'pw' : mapKey(id) ?? id);
const labelOf = (s: Shot) => sizeLabel(s);

function estimateFor(cat: AuditCategory, impact: Level, basis: Basis): string {
  const effect: Record<AuditCategory, string> = {
    visual: 'a more coherent, trustworthy look', typography: 'easier, faster reading', colour: 'text people can read in more conditions', layout: 'easier scanning',
    components: 'more predictable controls', ux: 'less effort and fewer mistakes', navigation: 'people finding what they need sooner', accessibility: 'more people able to use the page',
    responsive: 'a better experience on that screen size', content: 'clearer understanding', conversion: 'more people taking the main action', performance: 'faster, steadier loading',
  };
  const strength = basis === 'standard' ? 'required by a standard; benefit well established' : basis === 'research' ? 'supported by published research' : basis === 'convention' ? 'based on common practice' : 'a judgement of this tool';
  return `Estimate: ${impact === 'high' ? 'likely' : impact === 'medium' ? 'probably' : 'possibly'} ${effect[cat]} (${strength}). The size of the effect isn’t known until tested.`;
}

// Device-audit findings (live/visual.ts) mapped into the audit model.
const MAP: Record<string, { cat: AuditCategory; measured: boolean; effort: Level; impact: Level; sev?: Severity; where: string }> = {
  'cta-fold': { cat: 'conversion', measured: true, effort: 'medium', impact: 'high', where: 'Main call to action' },
  'cta-size': { cat: 'accessibility', measured: true, effort: 'low', impact: 'medium', where: 'Main call to action' },
  'cta-contrast': { cat: 'colour', measured: true, effort: 'low', impact: 'high', sev: 'major', where: 'Main call to action' },
  'cta-covered': { cat: 'ux', measured: true, effort: 'medium', impact: 'high', sev: 'critical', where: 'Main call to action' },
  'cta-rivals': { cat: 'components', measured: false, effort: 'low', impact: 'medium', where: 'Buttons in the first screen' },
  'cta-none': { cat: 'conversion', measured: false, effort: 'medium', impact: 'high', where: 'Whole page' },
  'h-headline': { cat: 'typography', measured: true, effort: 'low', impact: 'medium', where: 'Headline' },
  'h-late': { cat: 'layout', measured: true, effort: 'low', impact: 'medium', where: 'Top of the page' },
  'h-sizes': { cat: 'typography', measured: false, effort: 'medium', impact: 'low', where: 'First screen' },
  'h-fonts': { cat: 'visual', measured: false, effort: 'medium', impact: 'low', where: 'Whole page' },
  'p-visible': { cat: 'conversion', measured: true, effort: 'medium', impact: 'medium', where: 'Plan cards' },
  'p-recommend': { cat: 'conversion', measured: false, effort: 'low', impact: 'medium', where: 'Plan cards' },
  'p-price-weight': { cat: 'visual', measured: true, effort: 'low', impact: 'medium', where: 'Plan prices' },
  'p-cards': { cat: 'content', measured: false, effort: 'medium', impact: 'low', where: 'Prices' },
  't-body': { cat: 'typography', measured: true, effort: 'low', impact: 'medium', where: 'Body text' },
  't-measure': { cat: 'typography', measured: true, effort: 'low', impact: 'medium', where: 'Paragraphs' },
  't-leading': { cat: 'typography', measured: true, effort: 'low', impact: 'low', where: 'Paragraphs' },
  't-contrast': { cat: 'colour', measured: true, effort: 'low', impact: 'high', where: 'Texts' },
  'fold-summary': { cat: 'content', measured: false, effort: 'medium', impact: 'high', where: 'First screen' },
  'r-overflow': { cat: 'responsive', measured: true, effort: 'medium', impact: 'high', sev: 'major', where: 'Page width' },
  'r-input-zoom': { cat: 'responsive', measured: true, effort: 'low', impact: 'medium', where: 'Form fields' },
  'r-targets': { cat: 'accessibility', measured: true, effort: 'low', impact: 'medium', where: 'Buttons and links' },
  'r-overlay': { cat: 'ux', measured: true, effort: 'medium', impact: 'high', where: 'Fixed banner or layer' },
  'trust': { cat: 'conversion', measured: false, effort: 'low', impact: 'medium', where: 'Whole page' },
  'b-prechecked': { cat: 'conversion', measured: true, effort: 'low', impact: 'high', sev: 'critical', where: 'Checkboxes' },
  'b-timer': { cat: 'conversion', measured: true, effort: 'low', impact: 'medium', where: 'Countdown' },
  'b-fineprint': { cat: 'content', measured: true, effort: 'low', impact: 'high', sev: 'major', where: 'Price terms' },
  'x-plans': { cat: 'responsive', measured: true, effort: 'medium', impact: 'medium', where: 'Plan cards' },
  'x-cta-label': { cat: 'responsive', measured: true, effort: 'low', impact: 'low', where: 'Main call to action' },
  'x-cta-fold': { cat: 'responsive', measured: true, effort: 'medium', impact: 'medium', where: 'Main call to action' },
  'x-prices': { cat: 'responsive', measured: true, effort: 'low', impact: 'medium', where: 'Prices' },
};
const mapKey = (id: string) => Object.keys(MAP).find((k) => id === k || id.startsWith(`${k}-`)) ?? null;
const toSeverity = (f: Finding, fixed?: Severity): Severity => fixed ?? (f.tone === 'bad' ? 'major' : f.tone === 'warn' ? 'minor' : 'info');

export function detectPageType(f: PageFacts, url: string): { type: PageType; reason: string } {
  const all = [...f.texts.map((t) => t.t), ...f.buttons.map((b) => b.label)].join(' \n ').toLowerCase();
  const pw = f.inputs.some((i) => i.type === 'password');
  const card = f.inputs.some((i) => /card|cvc|cvv|expir/i.test(`${i.type} ${i.label}`)) || /card number|cvc|expiry/.test(all);
  const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ''; } })();
  if (card || /order summary|place order|complete (purchase|order)|pay now|billing address/.test(all)) return { type: 'checkout', reason: card ? 'payment card fields' : 'order and payment wording' };
  if (f.cards.length >= 2) return { type: 'pricing', reason: `${f.cards.length} plan cards with prices` };
  if (/unlock|go premium|subscribe to (read|continue)|become a (member|subscriber)|upgrade to/.test(all) && /[€$£]\s?\d/.test(all)) return { type: 'paywall', reason: 'subscription offer wording with a price' };
  if (pw && /sign up|create (an |your )?account|register|get started/.test(all)) return { type: 'registration', reason: 'password field and sign-up wording' };
  if (pw) return { type: 'login', reason: 'password field' };
  if (/pricing|plans/.test(path)) return { type: 'pricing', reason: 'address mentions pricing' };
  if (/add to (cart|bag|basket)|buy now|in stock/.test(all)) return { type: 'product', reason: 'add-to-cart wording' };
  const long = f.texts.filter((t) => t.t.length > 140).length;
  if (long >= 6) return { type: 'article', reason: `${long} long paragraphs` };
  if (/^\/(index\.html?)?$/.test(path) || !path) return { type: 'home', reason: 'site’s front page' };
  return { type: 'other', reason: 'no specific pattern' };
}

/** Flesch reading ease (English only); higher is easier. */
function fleschEase(text: string): number | null {
  const words = text.match(/[A-Za-z’']+/g) ?? [];
  if (words.length < 60) return null;
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  const syll = words.reduce((n, w) => n + Math.max(1, (w.toLowerCase().replace(/e\b/, '').match(/[aeiouy]+/g) ?? []).length), 0);
  return Math.round(206.835 - 1.015 * (words.length / sentences) - 84.6 * (syll / words.length));
}
const rgb = (c: string) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return m ? [+m[1], +m[2], +m[3]] : null; };

export function auditPage(cap: Capture): PageAudit {
  const shots = cap.shots;
  const devices = shots.map((s) => ({ id: s.device, label: labelOf(s), width: s.width, height: s.height, audit: auditDevice(s.facts, { id: s.device, width: s.width, height: s.height, mobile: s.mobile }) }));
  const widest = [...shots].sort((a, b) => b.width - a.width)[0];
  const F = widest.facts, S = F.structure, ST = F.style;
  const issues = new Map<string, Issue>();
  const passes: Pass[] = [];
  const assessed = new Set<AuditCategory>();

  const allDevices = shots.map((x) => x.device);
  // Without a device the issue is page-wide (page code, performance): it counts at every size; its boxes come from the widest capture.
  const add = (i: Omit<Issue, 'devices' | 'boxes' | 'estimate' | 'why' | 'scope'> & { device?: string; boxes?: Box[]; why?: string; estimate?: string }) => {
    assessed.add(i.category);
    const dev = i.device ?? widest.device;
    const prev = issues.get(i.id);
    if (prev) { if (!prev.devices.includes(dev)) prev.devices.push(dev); prev.boxes[dev] = i.boxes ?? []; if (SEV_ORDER[i.severity] < SEV_ORDER[prev.severity]) prev.severity = i.severity; for (const e of i.evidence) if (e && !prev.evidence.includes(e) && prev.evidence.length < 9) prev.evidence.push(e); return; }
    const { device: _d, boxes, ...rest } = i; void _d;
    issues.set(i.id, { why: '', ...rest, scope: i.device ? 'viewport' : 'page', devices: i.device ? [dev] : [...allDevices], boxes: { [dev]: boxes ?? [] }, estimate: i.estimate ?? estimateFor(i.category, i.impact, i.basis) });
  };
  const pass = (id: string, category: AuditCategory, title: string, measured: boolean, device = widest.device) => {
    assessed.add(category);
    const p = passes.find((x) => x.id === id);
    if (p) { if (!p.devices.includes(device)) p.devices.push(device); } else passes.push({ id, category, title, measured, devices: [device] });
  };

  // ---- device audits (each size on its own)
  for (const d of devices) {
    for (const f of d.audit.findings) {
      const k = mapKey(f.id); if (!k) continue;
      const m = MAP[k];
      if (f.tone === 'good') { pass(f.id, m.cat, f.title, m.measured, d.id); continue; }
      if (f.tone === 'info' && !f.recommendation) { assessed.add(m.cat); continue; }
      add({ id: f.id, category: m.cat, severity: toSeverity(f, f.tone === 'bad' ? m.sev : undefined), title: f.title, problem: f.detail, recommendation: f.recommendation ?? '', measured: m.measured, basis: f.basis, source: f.source, where: m.where, evidence: [`${d.label}: ${f.detail}`], effort: m.effort, impact: m.impact, device: d.id, boxes: f.boxes });
    }
  }
  for (const f of crossDevice(devices.map((d) => ({ device: d.id, label: d.label, facts: shots.find((s) => s.device === d.id)!.facts, audit: d.audit })))) {
    const m = MAP[mapKey(f.id) ?? ''] ?? MAP['x-plans'];
    add({ id: f.id, category: m.cat, severity: toSeverity(f), title: f.title, problem: f.detail, recommendation: f.recommendation ?? 'Check the layout at that size.', measured: m.measured, basis: f.basis, where: m.where, evidence: [f.detail], effort: m.effort, impact: m.impact, boxes: [] });
  }

  // ---- accessibility (page code and keyboard)
  if (S) {
    if (!F.lang) add({ id: 'a-lang', category: 'accessibility', severity: 'minor', title: 'Page language isn’t set', problem: 'The <html> element has no lang attribute, so screen readers may read the page with the wrong pronunciation.', recommendation: 'Add lang="en" (or the page’s language) to <html>.', measured: true, basis: 'standard', source: 'WCAG 2.2 3.1.1', where: 'Page code', evidence: ['<html> without lang'], effort: 'low', impact: 'medium' });
    else pass('a-lang', 'accessibility', `Page language is set (${F.lang})`, true);
    if (S.images.missingAlt.length) add({ id: 'a-alt', category: 'accessibility', severity: 'major', title: `${S.images.missingAlt.length} image${S.images.missingAlt.length === 1 ? '' : 's'} without alt text`, problem: 'Screen readers announce these images by file name or skip them, so their meaning is lost.', recommendation: 'Give meaningful images a short alt text; give decorative ones alt="".', measured: true, basis: 'standard', source: 'WCAG 2.2 1.1.1', where: 'Images', evidence: S.images.missingAlt.slice(0, 4).map((i) => i.src || 'image'), effort: 'low', impact: 'medium', boxes: S.images.missingAlt.map((i) => i.box).filter(Boolean) as Box[] });
    else if (S.images.total) pass('a-alt', 'accessibility', 'All images have alt text', true);
    const un = S.unnamed;
    if (un.length) add({ id: 'a-unnamed', category: 'accessibility', severity: un.some((u) => u.kind !== 'link') ? 'critical' : 'major', title: `${un.length} control${un.length === 1 ? '' : 's'} without a name`, problem: 'Screen readers announce these as just “button” or “link”, so people can’t tell what they do. Icon-only buttons are the usual cause.', recommendation: 'Add visible text or an aria-label that says what the control does.', measured: true, basis: 'standard', source: 'WCAG 2.2 4.1.2', where: 'Buttons, links and fields', evidence: un.slice(0, 3).map((u) => `${u.kind}: ${u.html}`), effort: 'low', impact: 'high', boxes: un.map((u) => u.box).filter(Boolean) as Box[] });
    else pass('a-unnamed', 'accessibility', 'Every button, link and field has a name', true);
    const unlabeled = S.forms.reduce((n, f) => n + (f.fields - f.labelled), 0);
    if (unlabeled > 0) add({ id: 'a-labels', category: 'accessibility', severity: 'major', title: `${unlabeled} form field${unlabeled === 1 ? '' : 's'} without a label`, problem: S.forms.some((f) => f.placeholderOnly) ? 'Placeholder text stands in for the label; it disappears while typing and is often low contrast.' : 'Fields have no label tied to them.', recommendation: 'Give every field a visible <label>.', measured: true, basis: 'standard', source: 'WCAG 2.2 1.3.1, 3.3.2', where: 'Forms', evidence: S.forms.map((f) => `${f.fields} field(s), ${f.labelled} labelled`), effort: 'low', impact: 'high', boxes: S.forms.map((f) => f.box).filter(Boolean) as Box[] });
    else if (S.forms.length) pass('a-labels', 'accessibility', 'Form fields have labels', true);
    const h = S.headings;
    const h1s = h.filter((x) => x.level === 1).length;
    const skips = h.filter((x, i) => i > 0 && x.level > h[i - 1].level + 1);
    if (!h1s || skips.length) add({ id: 'a-headings', category: 'accessibility', severity: 'minor', title: !h1s ? 'No main heading (h1)' : `Heading levels skip (${skips.map((x) => `h${h[h.indexOf(x) - 1].level}→h${x.level}`).slice(0, 2).join(', ')})`, problem: 'Screen-reader users navigate by headings; gaps or a missing h1 make the outline confusing.', recommendation: 'Use one h1, then h2, h3 in order. Style sizes with CSS, not heading levels.', measured: true, basis: 'standard', source: 'WCAG 2.2 1.3.1 (best practice)', where: 'Headings', evidence: [`Order: ${h.slice(0, 12).map((x) => `h${x.level}`).join(' ')}`], effort: 'low', impact: 'low', boxes: skips.map((x) => x.box).filter(Boolean) as Box[] });
    else if (h.length) pass('a-headings', 'accessibility', 'Headings in a logical order', true);
    if (!S.landmarks.main) add({ id: 'a-main', category: 'accessibility', severity: 'minor', title: 'No main landmark', problem: 'Screen-reader users can’t jump straight to the content.', recommendation: 'Wrap the main content in <main>.', measured: true, basis: 'standard', source: 'WCAG 2.2 1.3.1, 2.4.1', where: 'Page code', evidence: ['No <main>'], effort: 'low', impact: 'low' });
    const navLinks = S.navs.reduce((n, x) => n + x.items.length, 0);
    if (navLinks > 5 && !S.skipLink) add({ id: 'a-skip', category: 'accessibility', severity: 'info', title: 'No “skip to content” link', problem: `Keyboard users tab through ${navLinks} navigation links on every page before reaching the content.`, recommendation: 'Add a skip link as the first focusable element.', measured: true, basis: 'standard', source: 'WCAG 2.2 2.4.1', where: 'Top of the page', evidence: [`${navLinks} links in navigation`], effort: 'low', impact: 'low' });
    for (const dlg of S.dialogs.filter((x) => x.open && !x.named)) add({ id: 'a-dialog-name', category: 'accessibility', severity: 'minor', title: 'Open dialog without a name', problem: 'Screen readers announce the dialog without saying what it is.', recommendation: 'Add aria-labelledby pointing at its heading.', measured: true, basis: 'standard', source: 'WCAG 2.2 4.1.2', where: 'Dialog', evidence: [dlg.label], effort: 'low', impact: 'low', boxes: dlg.box ? [dlg.box] : [] });
  }
  const kbShot = shots.find((s) => s.keyboard);
  const KB = kbShot?.keyboard;
  if (KB && kbShot) {
    const invisible = KB.steps.filter((x) => x.size && !x.visible);
    if (invisible.length) add({ id: 'kb-focus', category: 'accessibility', severity: invisible.length > KB.steps.length / 3 ? 'critical' : 'major', title: `${invisible.length} of ${KB.steps.length} focus stops show no focus indicator`, problem: 'Keyboard users can’t see where they are on these elements (no outline, shadow or colour change when focused).', recommendation: 'Never remove the outline without a replacement; use :focus-visible with a clear 2px outline.', measured: true, basis: 'standard', source: 'WCAG 2.2 2.4.7', where: 'Keyboard focus', evidence: invisible.slice(0, 5).map((x) => `${x.tag} “${x.name || '(no name)'}”`), effort: 'low', impact: 'high', device: kbShot.device, boxes: invisible.map((x) => x.box) });
    else if (KB.steps.length) pass('kb-focus', 'accessibility', `Focus is visible on all ${KB.steps.length} stops`, true, kbShot.device);
    if (KB.positive) add({ id: 'kb-order', category: 'accessibility', severity: 'major', title: `${KB.positive} element${KB.positive === 1 ? '' : 's'} jump the tab order`, problem: `A positive tabindex makes focus start at “${KB.steps[0]?.name || KB.steps[0]?.tag}” instead of following the page.`, recommendation: 'Remove positive tabindex values; order focus by the source order.', measured: true, basis: 'standard', source: 'WCAG 2.2 2.4.3', where: 'Keyboard focus', evidence: [`First focus: ${KB.steps[0]?.tag} “${KB.steps[0]?.name}”`], effort: 'low', impact: 'medium', device: kbShot.device, boxes: KB.steps.filter((x) => x.tabindex > 0).map((x) => x.box) });
    if (KB.trapped) add({ id: 'kb-trap', category: 'accessibility', severity: 'critical', title: 'Keyboard focus gets stuck', problem: 'Pressing Tab stops moving at one element.', recommendation: 'Make sure focus can always move on (and Escape closes overlays).', measured: true, basis: 'standard', source: 'WCAG 2.2 2.1.2', where: 'Keyboard focus', evidence: [KB.steps[KB.steps.length - 1]?.name ?? ''], effort: 'medium', impact: 'high', device: kbShot.device, boxes: KB.steps.slice(-1).map((x) => x.box) });
    else if (KB.cycled) pass('kb-reach', 'accessibility', `Tab reaches ${KB.steps.length} of ${KB.focusable} focusable elements and cycles back`, true, kbShot.device);
    const hidden = KB.steps.filter((x) => !x.size);
    if (hidden.length) add({ id: 'kb-hidden', category: 'accessibility', severity: 'minor', title: `${hidden.length} invisible element${hidden.length === 1 ? '' : 's'} take focus`, problem: 'Tab stops on things that can’t be seen, which disorients keyboard users.', recommendation: 'Hide off-screen content with display:none or inert, or make it visible on focus.', measured: true, basis: 'standard', source: 'WCAG 2.2 2.4.3', where: 'Keyboard focus', evidence: hidden.slice(0, 4).map((x) => x.name || x.tag), effort: 'medium', impact: 'medium', device: kbShot.device });
  }

  // ---- element states (Reader 2.9+: :hover, :focus-visible and :active forced at the widest size)
  const stShot = shots.find((s) => s.states?.elements.length);
  if (stShot?.states && !stShot.mobile) {
    const ctl = stShot.states.elements.filter((e) => (e.kind === 'button' || e.kind === 'link-button') && e.states.hover);
    const flat = ctl.filter((e) => !e.states.hover!.changed.length);
    if (flat.length) add({ id: 'st-hover', category: 'components', severity: 'minor', title: `${flat.length} of ${ctl.length} main buttons don’t change on hover`, problem: 'With a mouse, nothing shows that these buttons respond until they are clicked.', recommendation: 'Give buttons a hover state: a darker or lighter fill, a border, a shadow or an underline.', measured: true, basis: 'convention', source: 'Nielsen’s heuristic 1, visibility of system status', where: 'Element states', evidence: flat.slice(0, 4).map((e) => `${e.tag} “${e.name}”: no style change on hover`), effort: 'low', impact: 'low', device: stShot.device, boxes: flat.map((e) => e.box) });
    else if (ctl.length) pass('st-hover', 'components', `All ${ctl.length} main buttons change on hover`, true, stShot.device);
    const opens = stShot.states.open.filter((o) => !o.navigated);
    const dead = opens.filter((o) => !o.opened && (o.box.h <= 0 || !o.image));
    if (dead.length) add({ id: 'st-open', category: 'components', severity: 'minor', title: `${dead.length} control${dead.length === 1 ? '' : 's'} marked as collapsed didn’t open`, problem: 'They say they expand (aria-expanded="false"), but clicking them showed nothing new and the state didn’t change, so screen readers announce a menu that doesn’t open.', recommendation: 'Update aria-expanded when the content opens, or remove it if the control doesn’t expand anything.', measured: true, basis: 'standard', source: 'WAI-ARIA 1.2, aria-expanded', where: 'Element states', evidence: dead.slice(0, 4).map((o) => `${o.tag} “${o.name || '(no name)'}”`), effort: 'low', impact: 'medium', device: stShot.device, boxes: dead.map((o) => o.box) });
  }

  // ---- navigation
  if (S) {
    const wideNav = S.navs.reduce((n, x) => n + x.items.length, 0);
    if (!S.navs.length && S.links.filter((l) => l.internal).length < 3) add({ id: 'n-none', category: 'navigation', severity: 'major', title: 'No navigation found', problem: 'There is no navigation landmark and few links to other pages, so people have no sense of where else to go.', recommendation: 'Add a primary navigation (<nav>) with the main sections.', measured: true, basis: 'convention', where: 'Header', evidence: [`${S.links.length} links`], effort: 'medium', impact: 'medium' });
    // Every size narrower than the widest must still offer the navigation (visible links or a menu button).
    for (const sh of shots.filter((x) => x !== widest && wideNav)) {
      const st = sh.facts.structure;
      const menuBtn = sh.facts.buttons.some((b) => /menu|navigation|☰|≡/i.test(b.label)) || (st?.unnamed ?? []).some((u) => /aria-expanded|menu|hamburger|burger|nav-toggle/i.test(u.html));
      if (st && !st.navs.reduce((n, x) => n + x.items.length, 0) && !menuBtn) add({ id: 'n-mobile', category: 'navigation', severity: 'critical', title: 'Navigation disappears on smaller sizes with no menu button', problem: `The ${wideNav} navigation links are hidden and nothing replaces them, so people on these sizes can’t reach other sections.`, recommendation: 'Provide a menu button that opens the navigation on small screens.', measured: true, basis: 'convention', where: 'Header', evidence: [`${labelOf(widest)}: ${wideNav} links; ${labelOf(sh)}: none, no menu button`], effort: 'medium', impact: 'high', device: sh.device, boxes: [] });
      else pass('n-mobile', 'navigation', 'Navigation is available at every size', true, sh.device);
    }
    if (wideNav > 7) add({ id: 'n-items', category: 'navigation', severity: 'minor', title: `${wideNav} items in the main navigation`, problem: 'Many top-level choices slow down scanning and decisions (Hick’s law).', recommendation: 'Group into 5 to 7 top-level items; move the rest to the footer or sub-menus.', measured: false, basis: 'research', source: 'Hick–Hyman law; NN/g navigation guidance', where: 'Header navigation', evidence: S.navs.flatMap((x) => x.items.map((i) => i.text)).slice(0, 10), effort: 'medium', impact: 'medium', boxes: S.navs.map((x) => x.box).filter(Boolean) as Box[] });
    if (wideNav && !S.navs.some((x) => x.items.some((i) => i.current))) add({ id: 'n-current', category: 'navigation', severity: 'minor', title: 'The current page isn’t marked in the navigation', problem: 'Nothing shows which section people are in (no aria-current or active style).', recommendation: 'Highlight the current item and add aria-current="page".', measured: true, basis: 'convention', source: 'NN/g: “You are here” indicators', where: 'Header navigation', evidence: ['No aria-current or active item'], effort: 'low', impact: 'low', boxes: S.navs.map((x) => x.box).filter(Boolean) as Box[] });
    else if (wideNav) pass('n-current', 'navigation', 'Current page marked in the navigation', true);
    if (S.links.filter((l) => l.internal).length > 40 && !S.search) add({ id: 'n-search', category: 'navigation', severity: 'info', title: 'Many pages but no search', problem: `${S.links.filter((l) => l.internal).length} internal links on this page and no search field.`, recommendation: 'Add search if the site has a lot of content.', measured: false, basis: 'convention', where: 'Header', evidence: [], effort: 'high', impact: 'low' });
    if (!S.landmarks.footer) add({ id: 'n-footer', category: 'navigation', severity: 'info', title: 'No footer', problem: 'People often look in the footer for contact, legal and secondary links.', recommendation: 'Add a footer with secondary navigation.', measured: true, basis: 'convention', where: 'Bottom of the page', evidence: [], effort: 'low', impact: 'low' });
    const pricingLink = S.links.some((l) => /pric|plans/i.test(l.href + ' ' + l.text));
    if (pricingLink) pass('n-pricing', 'navigation', 'Pricing is linked from this page', true);
  }

  // ---- content
  if (S) {
    const vague = S.links.filter((l) => /^(read more|learn more|more|click here|here|details|link|this)$/i.test(l.text.trim()));
    if (vague.length) add({ id: 'c-links', category: 'content', severity: 'minor', title: `${vague.length} link${vague.length === 1 ? '' : 's'} say only “${vague[0].text}”`, problem: 'Out of context (screen-reader link lists, scanning) they don’t say where they go.', recommendation: 'Name the destination: “Read about linked notes”.', measured: true, basis: 'standard', source: 'WCAG 2.2 2.4.4', where: 'Links', evidence: [...new Set(vague.map((l) => l.text))].slice(0, 4), effort: 'low', impact: 'medium', boxes: vague.map((l) => l.box).filter(Boolean) as Box[] });
  }
  const vagueBtn = F.buttons.filter((b) => /^(submit|ok|click here|go|send|continue)$/i.test(b.label.trim()));
  if (vagueBtn.length) add({ id: 'c-buttons', category: 'content', severity: 'minor', title: `Button${vagueBtn.length === 1 ? '' : 's'} labelled “${vagueBtn[0].label}”`, problem: 'Generic labels don’t say what happens next.', recommendation: 'Use a verb and the outcome: “Create account”, “Get the report”.', measured: false, basis: 'research', source: 'NN/g: button labels', where: 'Buttons', evidence: vagueBtn.map((b) => b.label).slice(0, 4), effort: 'low', impact: 'medium' });
  if (!F.lang || /^en/i.test(F.lang)) {
    const body = F.texts.filter((t) => t.t.length > 60).map((t) => t.t).join(' ');
    const ease = fleschEase(body);
    if (ease !== null) {
      if (ease < 40) add({ id: 'c-reading', category: 'content', severity: 'minor', title: `Hard-to-read body text (Flesch reading ease ${ease})`, problem: 'Long sentences and long words make the text slow to understand (Flesch reading ease under 40).', recommendation: 'Shorten sentences to under 20 words and prefer common words.', measured: true, basis: 'research', source: 'Flesch reading ease', where: 'Body text', evidence: [`Reading ease ${ease} (60+ is plain English)`], effort: 'medium', impact: 'medium' });
      else pass('c-reading', 'content', `Body text is readable (reading ease ${ease})`, true);
    }
  }

  // ---- visual design: consistency of type families (the device audit flags more than 3)
  const fams = new Set(F.texts.map((t) => t.font).filter(Boolean));
  if (fams.size && fams.size <= 3 && !issues.has('h-fonts')) pass('vis-fonts', 'visual', `${fams.size} font famil${fams.size === 1 ? 'y' : 'ies'}: ${[...fams].join(', ')}`, true);
  // ---- colour, components, layout, visual (style inventory of the widest size)
  if (ST) {
    const colours = ST.textColors.length;
    if (colours > 8) add({ id: 'col-palette', category: 'colour', severity: 'minor', title: `${colours} different text colours`, problem: 'Many near-identical greys and colours look accidental and weaken meaning.', recommendation: 'Define a small set of text colours (primary, secondary, accent, error) as tokens.', measured: false, basis: 'convention', where: 'Whole page', evidence: ST.textColors.slice(0, 8).map(([c, n]) => `${c} ×${n}`), effort: 'medium', impact: 'low' });
    else pass('col-palette', 'colour', `${colours} text colours: a contained palette`, false);
    const red = ST.buttons.filter((b) => { const c = rgb(b.sig.split('|')[0]); return c && c[0] > 180 && c[1] < 100 && c[2] < 100 && !/delete|remove|cancel|stop|unsubscribe|close/i.test(b.sample); });
    if (red.length) add({ id: 'col-semantic', category: 'colour', severity: 'minor', title: `Red used for a non-destructive button (“${red[0].sample}”)`, problem: 'Red usually signals danger or errors; on a normal action it can make people hesitate.', recommendation: 'Keep red for destructive actions and errors; use the brand or accent colour for actions.', measured: false, basis: 'convention', source: 'Material Design / Apple HIG colour semantics', where: 'Buttons', evidence: red.map((b) => b.sample), effort: 'low', impact: 'low', boxes: red.map((b) => b.box).filter(Boolean) as Box[] });
    const styles = ST.buttons.filter((b) => b.count >= 1);
    if (styles.length > 4) add({ id: 'comp-buttons', category: 'components', severity: 'minor', title: `${styles.length} different button styles`, problem: 'Buttons differ in colour, corner radius, height or text size, so people can’t learn what is primary and what is secondary.', recommendation: 'Use one primary, one secondary and one text style from a shared component.', measured: false, basis: 'convention', where: 'Buttons', evidence: styles.slice(0, 6).map((b) => `“${b.sample}” ×${b.count}`), effort: 'medium', impact: 'medium', boxes: styles.map((b) => b.box).filter(Boolean) as Box[] });
    else pass('comp-buttons', 'components', `${styles.length} button style${styles.length === 1 ? '' : 's'}: consistent`, false);
    if (ST.radii.length > 3) add({ id: 'comp-radii', category: 'components', severity: 'minor', title: `${ST.radii.length} different corner radii`, problem: `Controls use ${ST.radii.join(', ')}px corners, which reads as unplanned.`, recommendation: 'Pick 2 or 3 radius tokens (e.g. 4, 8, full).', measured: false, basis: 'convention', where: 'Buttons and fields', evidence: ST.radii.map((r) => `${r}px`), effort: 'low', impact: 'low' });
  }
  // ---- per viewport: type scale, alignment, spacing rhythm, whitespace, headline wrapping
  for (const sh of shots) {
    const st = sh.facts.style; if (!st) continue;
    const dv = sh.device, vw = sh.facts.viewport?.w ?? sh.width, vh = sh.facts.viewport?.h ?? sh.height;
    const sizes = st.fontSizes.length;
    if (sizes > 10) add({ id: 'ty-scale', category: 'typography', severity: 'minor', title: 'Too many text sizes', problem: 'Without a type scale, hierarchy is hard to read.', recommendation: 'Use a scale of about 6 sizes.', measured: false, basis: 'convention', where: 'Whole page', evidence: [`${labelOf(sh)}: ${sizes} sizes (${st.fontSizes.slice(0, 8).map(([x]) => `${x}px`).join(', ')})`], effort: 'medium', impact: 'low', device: dv });
    else pass('ty-scale', 'typography', 'A clear type scale', false, dv);
    const edges = st.leftEdges.length;
    if (edges > 6) add({ id: 'l-align', category: 'layout', severity: 'minor', title: 'Text starts at many different positions in the first screen', problem: 'Many alignment lines make the layout feel unsettled and slow scanning.', recommendation: 'Align blocks to a grid with a few shared left edges.', measured: false, basis: 'convention', source: 'Gestalt: alignment', where: 'First screen', evidence: [`${labelOf(sh)}: ${edges} left edges (${st.leftEdges.slice(0, 6).map(([x]) => `${x}px`).join(', ')})`], effort: 'medium', impact: 'low', device: dv });
    else pass('l-align', 'layout', 'Text aligns to a few shared edges', false, dv);
    const onGrid = st.gaps.reduce((n, [g, c]) => n + (Number(g) % 4 === 0 ? c : 0), 0), total = st.gaps.reduce((n, [, c]) => n + c, 0);
    if (total >= 8 && onGrid / total < 0.5) add({ id: 'l-spacing', category: 'layout', severity: 'info', title: 'Spacing doesn’t follow a scale', problem: 'Vertical gaps between text blocks are mostly not multiples of 4px.', recommendation: 'Use spacing tokens (4, 8, 16, 24, 32…) so rhythm is consistent.', measured: false, basis: 'convention', where: 'Whole page', evidence: [`${labelOf(sh)}: ${Math.round((onGrid / total) * 100)}% on the 4px scale`], effort: 'medium', impact: 'low', device: dv });
    else if (total >= 8) pass('l-spacing', 'layout', 'Spacing mostly follows a 4px scale', false, dv);
    // Whitespace on wide screens: how much of the width the first screen’s content spans.
    const first = [...sh.facts.texts, ...sh.facts.buttons].filter((t) => t.x !== undefined && t.w && t.y !== undefined && t.y < vh && t.w < vw);
    if (!sh.mobile && vw >= 1280 && first.length >= 4) {
      const minX = Math.min(...first.map((t) => t.x!)), maxX = Math.max(...first.map((t) => t.x! + t.w!));
      const used = (maxX - minX) / vw;
      if (used < 0.5) add({ id: 'r-whitespace', category: 'responsive', severity: 'minor', title: 'Wide screens leave most of the width empty', problem: 'The content keeps a narrow column while the margins grow, so the first screen shows less than it could.', recommendation: 'Let the layout use more width on large screens (wider container, two columns, larger media) while keeping text columns at a readable 60–80 characters.', measured: true, basis: 'heuristic', where: 'First screen', evidence: [`${labelOf(sh)}: content spans ${Math.round(maxX - minX)}px of ${vw}px (${Math.round(used * 100)}%)`], effort: 'medium', impact: 'low', device: dv, boxes: [{ x: 0, y: 0, w: minX, h: vh }, { x: maxX, y: 0, w: vw - maxX, h: vh }] });
      else pass('r-whitespace', 'responsive', 'Content uses the width well on large screens', true, dv);
    }
    // Headline wrapping on narrow screens.
    const h1 = sh.facts.texts.find((t) => t.heading === 1 && t.h && t.size);
    if (h1 && sh.mobile && sh.width < 700) {
      const lines = Math.round(h1.h! / ((h1.lh ?? h1.size! * 1.2)));
      if (lines >= 4) add({ id: 'r-headline', category: 'responsive', severity: 'minor', title: 'Headline wraps onto many lines on phones', problem: 'A long or oversized headline fills the first screen and pushes the offer down.', recommendation: 'Shorten the headline or reduce its size on small screens (e.g. clamp()).', measured: true, basis: 'heuristic', where: 'Headline', evidence: [`${labelOf(sh)}: ${lines} lines at ${h1.size}px`], effort: 'low', impact: 'medium', device: dv, boxes: h1.x !== undefined && h1.y !== undefined && h1.w ? [{ x: h1.x, y: h1.y, w: h1.w, h: h1.h! }] : [] });
      else pass('r-headline', 'responsive', 'Headline fits on phones', true, dv);
    }
  }
  // Content shown at the widest size but missing, or in a different order, at smaller sizes.
  // Visual order (top to bottom), not source order: CSS can reorder sections per breakpoint.
  const headsOf = (sh: Shot) => [...(sh.facts.structure?.headings ?? [])].sort((a, b) => (a.y ?? 0) - (b.y ?? 0)).map((x) => x.text).filter((t) => t.length > 1);
  const wideHeads = headsOf(widest);
  for (const sh of shots.filter((x) => x !== widest && wideHeads.length >= 2)) {
    const mine = headsOf(sh);
    const gone = wideHeads.filter((t) => !mine.includes(t));
    if (gone.length) add({ id: 'r-hidden', category: 'responsive', severity: gone.length > 2 ? 'minor' : 'info', title: 'Some sections are hidden on smaller sizes', problem: 'Headings shown on the widest size are missing here. Hiding content can be deliberate prioritisation, but people on these sizes can’t reach it.', recommendation: 'Check that nothing people need (pricing, terms, key benefits) is hidden; collapse instead of removing.', measured: true, basis: 'heuristic', where: 'Page sections', evidence: [`${labelOf(sh)}: ${gone.slice(0, 4).map((t) => `“${t.slice(0, 30)}”`).join(', ')}`], effort: 'medium', impact: 'medium', device: sh.device });
    const common = wideHeads.filter((t) => mine.includes(t));
    const order = mine.filter((t) => common.includes(t));
    if (common.length >= 3 && order.join('|') !== common.join('|')) add({ id: 'r-order', category: 'responsive', severity: 'info', title: 'Sections appear in a different order on smaller sizes', problem: 'Reordering can be good prioritisation, but check the story still makes sense.', recommendation: 'Make sure the reordered sequence still leads to the main action.', measured: true, basis: 'heuristic', where: 'Page sections', evidence: [`${labelOf(sh)}: ${order.slice(0, 4).join(' → ')}`], effort: 'low', impact: 'low', device: sh.device });
  }

  if (S) {
    if (S.interactive > 25) add({ id: 'ux-choices', category: 'ux', severity: 'minor', title: `${S.interactive} clickable things in the first screen`, problem: 'A crowded first screen splits attention and raises cognitive load.', recommendation: 'Reduce competing links and buttons above the fold; keep one clear primary action.', measured: false, basis: 'research', source: 'Hick–Hyman law; cognitive load', where: 'First screen', evidence: [`${S.interactive} links, buttons and fields`], effort: 'medium', impact: 'medium' });
    else pass('ux-choices', 'ux', `${S.interactive} clickable things in the first screen`, false);
    for (const dlg of S.dialogs.filter((x) => x.open)) add({ id: 'ux-dialog', category: 'ux', severity: 'major', title: 'A dialog is open as soon as the page loads', problem: `“${dlg.label.slice(0, 50)}” appears before people have seen what the page offers.`, recommendation: 'Show it later (after engagement) or as an inline block instead.', measured: true, basis: 'research', source: 'NN/g: popups and modals', where: 'Dialog', evidence: [dlg.label], effort: 'low', impact: 'high', boxes: dlg.box ? [dlg.box] : [] });
    const filledFirst = (ST?.buttons ?? []).filter((b) => !b.sig.startsWith('outline') && b.box && b.box.y < (F.viewport?.h ?? 900));
    const colours = new Set(filledFirst.map((b) => b.sig.split('|')[0]));
    if (colours.size >= 3) add({ id: 'ux-primary', category: 'ux', severity: 'minor', title: `${colours.size} differently coloured filled buttons compete in the first screen`, problem: 'No single action reads as the main one.', recommendation: 'Make one action primary; turn the others into secondary or text buttons.', measured: false, basis: 'convention', where: 'First screen', evidence: filledFirst.map((b) => b.sample).slice(0, 5), effort: 'low', impact: 'medium', boxes: filledFirst.map((b) => b.box!).filter(Boolean) });
  }

  // ---- performance (lab, cold load first)
  const perfShot = shots.find((s) => s.perf?.cold) ?? shots.find((s) => s.perf);
  const P = perfShot?.perf;
  if (P && perfShot) {
    const dv = perfShot.device;
    const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`);
    if (P.lcp > 4000) add({ id: 'p-lcp', category: 'performance', severity: 'major', title: `Main content appears after ${ms(P.lcp)}`, problem: 'Largest Contentful Paint over 4s (even before throttling) means a long blank or half-built page.', recommendation: 'Optimise the largest element (usually the hero image), server response and render-blocking resources.', measured: true, basis: 'standard', source: 'Core Web Vitals (LCP)', where: 'Page load', evidence: [`LCP ${ms(P.lcp)}${P.lcpEl ? ` (${P.lcpEl.tag})` : ''}`], effort: 'medium', impact: 'high', device: dv, boxes: P.lcpEl ? [P.lcpEl] : [] });
    else if (P.lcp > 2500) add({ id: 'p-lcp', category: 'performance', severity: 'minor', title: `Main content appears after ${ms(P.lcp)}`, problem: 'Largest Contentful Paint between 2.5 and 4s needs improvement.', recommendation: 'Optimise the largest element and server response.', measured: true, basis: 'standard', source: 'Core Web Vitals (LCP)', where: 'Page load', evidence: [`LCP ${ms(P.lcp)}`], effort: 'medium', impact: 'medium', device: dv, boxes: P.lcpEl ? [P.lcpEl] : [] });
    else if (P.lcp > 0) pass('p-lcp', 'performance', `Main content appears in ${ms(P.lcp)} (LCP)`, true, dv);
    const shiftBoxes = P.shifts.flatMap((x) => x.rects);
    if (P.cls > 0.25) add({ id: 'p-cls', category: 'performance', severity: 'major', title: `Layout shifts a lot while loading (CLS ${P.cls.toFixed(2)})`, problem: 'Content jumps as things load in, causing mis-taps and lost place.', recommendation: 'Reserve space for images, ads and late banners (width/height, aspect-ratio, min-height).', measured: true, basis: 'standard', source: 'Core Web Vitals (CLS)', where: 'Page load', evidence: P.shifts.map((x) => `shift ${x.v} at ${x.t}ms`), effort: 'medium', impact: 'high', device: dv, boxes: shiftBoxes });
    else if (P.cls > 0.1) add({ id: 'p-cls', category: 'performance', severity: 'minor', title: `Layout shifts while loading (CLS ${P.cls.toFixed(2)})`, problem: 'Some content moves after it first appears.', recommendation: 'Reserve space for late content.', measured: true, basis: 'standard', source: 'Core Web Vitals (CLS)', where: 'Page load', evidence: P.shifts.map((x) => `shift ${x.v} at ${x.t}ms`), effort: 'low', impact: 'medium', device: dv, boxes: shiftBoxes });
    else pass('p-cls', 'performance', `Layout is stable while loading (CLS ${P.cls.toFixed(2)}${P.shifts.length ? `, ${P.shifts.length} small shift${P.shifts.length === 1 ? '' : 's'}` : ''})`, true, dv);
    if (P.tbt > 600) add({ id: 'p-tbt', category: 'performance', severity: 'major', title: `Page is unresponsive for ${ms(P.tbt)} while loading`, problem: `${P.longTasks} long script task${P.longTasks === 1 ? '' : 's'} block taps and clicks (total blocking time).`, recommendation: 'Split long scripts, defer non-essential JavaScript, and remove unused code.', measured: true, basis: 'standard', source: 'Lighthouse: Total Blocking Time', where: 'Page load', evidence: [`TBT ${ms(P.tbt)}, ${P.longTasks} long tasks`], effort: 'high', impact: 'high', device: dv });
    else if (P.tbt > 200) add({ id: 'p-tbt', category: 'performance', severity: 'minor', title: `Scripts block the page for ${ms(P.tbt)} while loading`, problem: `${P.longTasks} long task${P.longTasks === 1 ? '' : 's'}; taps during that time feel ignored. On a phone this is several times longer.`, recommendation: 'Defer or split heavy scripts.', measured: true, basis: 'standard', source: 'Lighthouse: Total Blocking Time', where: 'Page load', evidence: [`TBT ${ms(P.tbt)}, ${P.longTasks} long tasks`], effort: 'medium', impact: 'medium', device: dv });
    else pass('p-tbt', 'performance', `Little blocking while loading (${ms(P.tbt)})`, true, dv);
    const mb = P.bytes / 1048576;
    const size = mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(P.bytes / 1024))} KB`;
    if (mb > 5) add({ id: 'p-weight', category: 'performance', severity: 'major', title: `Page downloads ${mb.toFixed(1)} MB`, problem: 'Heavy pages load slowly on mobile networks and cost people data.', recommendation: 'Compress and resize images (WebP/AVIF, srcset), lazy-load below the fold, drop unused scripts.', measured: true, basis: 'research', source: 'HTTP Archive / web.dev page-weight guidance', where: 'Page load', evidence: [`${mb.toFixed(1)} MB in ${P.requests} requests (sizes from other domains may be missing)`], effort: 'medium', impact: 'high', device: dv });
    else if (mb > 2.5) add({ id: 'p-weight', category: 'performance', severity: 'minor', title: `Page downloads ${mb.toFixed(1)} MB`, problem: 'Heavier than most pages need.', recommendation: 'Compress and resize images; lazy-load below the fold.', measured: true, basis: 'research', source: 'web.dev page-weight guidance', where: 'Page load', evidence: [`${mb.toFixed(1)} MB in ${P.requests} requests`], effort: 'medium', impact: 'medium', device: dv });
    else pass('p-weight', 'performance', `Page weight ${size}`, true, dv);
    if (S && S.images.noSize > 0) add({ id: 'p-img-size', category: 'performance', severity: 'minor', title: `${S.images.noSize} image${S.images.noSize === 1 ? '' : 's'} without width and height`, problem: 'The browser can’t reserve space, so content jumps when they load.', recommendation: 'Set width and height (or aspect-ratio) on images.', measured: true, basis: 'standard', source: 'web.dev: optimise CLS', where: 'Images', evidence: [], effort: 'low', impact: 'medium', device: dv });
  }

  // ---- Figma designs: what the layer data shows (fonts, Auto Layout, components, naming, spacing)
  if (cap.mode === 'figma') figmaChecks(cap, add, pass);

  // ---- page type and specialised analysis (paywall / pricing / checkout)
  const pt = detectPageType(F, cap.url);
  let specialised: PageAudit['specialised'];
  if (pt.type === 'pricing' || pt.type === 'paywall' || pt.type === 'checkout') {
    const { answers } = analyzeFacts(F);
    const design = enrichFromFacts(answersToPaywall(answers), F);
    const ev = evaluatePaywall(design);
    const kind = pt.type === 'checkout' ? 'checkout' : 'paywall';
    specialised = { kind, score: ev.overall, summary: `${ev.overall}/100 from the ${kind === 'checkout' ? 'checkout' : 'paywall & pricing'} module (heuristic, rebuilt from the page)` };
    // Skip what the page audit already measured directly (contrast, pre-ticked boxes, timers, small print).
    const dup = /contrast|pre-?selected|pre-?ticked|countdown|timer|small print|fine print/i;
    for (const d of [...ev.ethics, ...ev.decisions.filter((x) => x.polarity === 'negative' && !x.ethics && x.confidence !== 'low')].filter((x) => !dup.test(x.title)).slice(0, 8)) {
      add({ id: `pw-${d.title.slice(0, 40)}`, category: 'conversion', severity: d.ethics ? 'major' : 'minor', title: d.title, problem: d.why, recommendation: d.improvement, measured: false, basis: d.evidence === 'standard' ? 'standard' : d.evidence === 'research' ? 'research' : d.evidence === 'convention' ? 'convention' : 'heuristic', source: d.sources.join(', '), where: kind === 'checkout' ? 'Checkout' : 'Pricing and plans', evidence: [d.tradeoffs ? `Trade-off: ${d.tradeoffs}` : ''].filter(Boolean), effort: 'low', impact: d.ethics ? 'high' : 'medium', module: kind === 'checkout' ? 'Checkout Studio' : 'Paywall Studio' });
    }
    // Value before price: does the page explain why before it asks for money?
    const firstPrice = Math.min(...F.texts.filter((t) => /[€$£¥₹]\s?\d/.test(t.t) && t.y !== undefined).map((t) => t.y!), Infinity);
    const valueAbove = F.texts.filter((t) => t.y !== undefined && t.y < firstPrice && t.t.length > 30).length;
    if (isFinite(firstPrice) && valueAbove === 0) add({ id: 'cv-value', category: 'conversion', severity: 'minor', title: 'Prices come before any explanation of value', problem: 'Nothing above the first price says what people get or why it is worth it.', recommendation: 'Lead with the outcome people get (one line and 2–3 benefits) before the plans.', measured: false, basis: 'research', source: 'Value framing before price (pricing psychology)', where: 'Above the plans', evidence: ['No sentence-length text above the first price'], effort: 'low', impact: 'medium' });
    else if (isFinite(firstPrice)) pass('cv-value', 'conversion', `${valueAbove} value statement${valueAbove === 1 ? '' : 's'} before the first price`, false);
  }

  // ---- scores
  for (const i of issues.values()) if (excluded.has(ruleId(i.id))) i.experimental = true;
  const list = [...issues.values()].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || (a.impact === b.impact ? 0 : a.impact === 'high' ? -1 : b.impact === 'high' ? 1 : a.impact === 'medium' ? -1 : 1));
  const scores: CategoryScore[] = CATEGORIES.map((c) => {
    const mine = list.filter((i) => i.category === c.id && !i.experimental), ps = passes.filter((p) => p.category === c.id);
    const ok = assessed.has(c.id);
    return { id: c.id, label: c.label, score: ok ? Math.max(0, 100 - mine.reduce((n, i) => n + PENALTY[i.severity], 0)) : null, issues: mine.length, measured: mine.filter((i) => i.measured).length + ps.filter((p) => p.measured).length, heuristic: mine.filter((i) => !i.measured).length + ps.filter((p) => !p.measured).length, passes: ps.length };
  });
  const dimensions = scoreDimensions(
    list.filter((i) => !i.experimental && i.severity !== 'info').map((i) => ({ rule: ruleId(i.id), area: i.category, title: i.title, measured: i.measured, severity: i.severity })),
    passes.map((p) => ({ rule: ruleId(p.id), area: p.category, title: p.title, measured: p.measured })), assessed);
  const overall = weightedOverall(dimensions, BALANCED);
  const counts = { critical: 0, major: 0, minor: 0, info: 0, measured: 0, heuristic: 0 };
  for (const i of list) { if (i.experimental) continue; counts[i.severity]++; if (i.measured) counts.measured++; else counts.heuristic++; }
  const viewports: ViewportScore[] = shots.map((sh) => {
    const mine = list.filter((i) => i.devices.includes(sh.device) && !i.experimental);
    const vScores: CategoryScore[] = CATEGORIES.map((c) => {
      const iss = mine.filter((i) => i.category === c.id), ps = passes.filter((p) => p.category === c.id && (p.devices.includes(sh.device) || p.devices.includes(widest.device)));
      return { id: c.id, label: c.label, score: assessed.has(c.id) ? Math.max(0, 100 - iss.reduce((n, i) => n + PENALTY[i.severity], 0)) : null, issues: iss.length, measured: iss.filter((i) => i.measured).length, heuristic: iss.filter((i) => !i.measured).length, passes: ps.length };
    });
    const sc = vScores.filter((x) => x.score !== null);
    const da = devices.find((d) => d.id === sh.device)!.audit;
    const cta = da.elements.find((e) => e.kind === 'cta');
    const first = [...sh.facts.texts, ...sh.facts.buttons].filter((t) => t.x !== undefined && t.w && t.y !== undefined && t.y < da.fold);
    const vw = sh.facts.viewport?.w ?? sh.width;
    const used = first.length >= 4 ? (Math.max(...first.map((t) => t.x! + t.w!)) - Math.min(...first.map((t) => t.x!))) / vw : null;
    const c4 = { critical: 0, major: 0, minor: 0, info: 0 }; for (const i of mine) c4[i.severity]++;
    return { device: sh.device, label: labelOf(sh), width: sh.width, height: sh.height, score: sc.length ? Math.round(sc.reduce((n, x) => n + x.score!, 0) / sc.length) : null, counts: c4, scores: vScores, ctaInFirstScreen: cta ? cta.box.y + cta.box.h <= da.fold : null, overflow: (sh.facts.page?.w ?? vw) > sh.width + 2, usedWidth: used === null ? null : Math.round(Math.min(1, used) * 100) };
  });
  return { url: cap.url, title: cap.title, pageType: pt.type, pageTypeReason: pt.reason, devices, issues: list, passes, scores, dimensions, overall, counts, specialised, viewports, limits: limitsOf(cap) };
}

export function limitsOf(cap: Capture): string[] {
  const L: string[] = [];
  const label = (s: Shot) => labelOf(s);
  if (cap.mode === 'figma') {
    const m = cap.figma;
    const sc = cap.shots.filter((s) => s.scene && s.fidelity);
    if (m?.via === 'paste' && sc.length) {
      const missing = sc.reduce((n, s) => n + (s.fidelity!.images.missing), 0);
      const refs = sc.map((s) => s.fidelity!.reference).filter((r): r is { from: 'plugin' | 'api'; match: number; width: number; height: number } => !!r && 'match' in r);
      L.push(`Pasted from Figma: the layers were read from the clipboard and rendered here from Figma's own geometry (text from Figma's glyph outlines); the pictures the pixel checks use are that rendering${refs.length ? `, which matched Figma's own rendering on ${Math.min(...refs.map((r) => r.match))}% or more of pixels` : ', not compared with Figma\'s own rendering (that needs a Figma token or the plugin)'}.${missing ? ` ${missing} image fill(s) weren't in the copy and show as hatched areas, so checks on those areas can be wrong.` : ''} Code-level checks (alt text, form labels, landmarks, heading markup, keyboard focus) and loading performance need the built page.`);
    } else if (m?.via === 'paste') L.push('Pasted from Figma: the layers were read from the clipboard (structured data), and the pictures were drawn by Conversion Studio from those layers. Image fills, effects and vector shapes are placeholders in the pictures; findings that read pixels use the drawing. Code-level checks (alt text, form labels, landmarks, heading markup, keyboard focus) and loading performance need the built page.');
    else L.push('Figma design: frames rendered by Figma and read from the layer data. Code-level checks (alt text, form labels, landmarks, heading markup, keyboard focus) and loading performance need the built page.');
    if (m?.foldAssumed) L.push(`The “end of first screen” line assumes a typical screen height for each width (${cap.shots.map((s) => `${s.width}×${s.height}`).join(', ')}).`);
    if (m?.missingFonts.length) L.push(m.via === 'paste' ? `Fonts not installed on this computer, so the drawing uses a substitute: ${m.missingFonts.join(', ')}. Sizes and weights in the findings come from the layers, not the drawing.` : `Fonts missing in Figma, so a substitute was rendered: ${m.missingFonts.join(', ')}.`);
    if (m?.nodeLimitHit) L.push('Very large frames: some deep layers were left out of the layer data (the images are complete).');
    for (const x of m?.skipped ?? []) L.push(`Not imported: ${x}`);
    if (cap.shots.length === 1) L.push('One width only: responsive behaviour can’t be compared. Send the same screen at other widths to compare them.');
    L.push('Hover, pressed, disabled and error states are only seen if they are drawn as their own frames.');
    return L;
  }
  if (cap.mode === 'tab') L.push('Captured from an open tab without reloading: performance wasn’t measured and load-time layouts may differ.');
  else L.push('Performance measured once on this machine and connection, without throttling.');
  for (const s of cap.shots) if (s.truncated) L.push(`${label(s)}: page is ${s.page.h}px long; the first ${s.imageH}px were captured.`);
  if (!cap.shots.some((s) => s.keyboard)) L.push('No keyboard pass (needs Reader extension 2.2).');
  for (const x of cap.failed) L.push(`${x.width}×${x.height} couldn’t be captured: ${x.error}`);
  const consent = cap.shots.map((s) => s.consent).find(Boolean);
  if (consent?.action === 'rejected') L.push(`A cookie banner was closed before capturing by choosing “${consent.label ?? 'reject'}”${consent.cmp ? ` (${consent.cmp})` : ''}, so the page is shown as a visitor who declined optional cookies sees it.`);
  else if (consent) L.push(consent.action === 'clicked' ? `A cookie banner stayed on screen after choosing “${consent.label ?? 'reject'}”: it covers part of the page in the screenshots and may affect some findings.` : 'A cookie banner covers part of the page in the screenshots: no “reject” or “necessary only” button was found, and the capture never accepts cookies for you.');
  const st = cap.shots.find((s) => s.states);
  L.push(st ? `Hover, focus and pressed states were checked on ${st.states!.elements.length} main controls at ${label(st)}; disabled and error states, and states of other elements, aren’t visible in a capture.` : 'Hover, pressed, disabled and error states aren’t visible in a capture (Reader 2.9 checks them on the main controls).');
  return L;
}

type AddFn = (i: Omit<Issue, 'devices' | 'boxes' | 'estimate' | 'why' | 'scope'> & { device?: string; boxes?: Box[]; why?: string; estimate?: string }) => void;
type PassFn = (id: string, category: AuditCategory, title: string, measured: boolean, device?: string) => void;
const box = (n: LayerNode): Box => ({ x: n.absoluteBoundingBox.x, y: n.absoluteBoundingBox.y, w: n.absoluteBoundingBox.width, h: n.absoluteBoundingBox.height });
const DEFAULT_NAME = /^(Frame|Group|Rectangle|Ellipse|Vector|Line|Text|Polygon|Star|Union|Subtract|Intersect|Exclude|Image|Component|Instance)\s?\d+$/;

/** Checks only a design file can answer: everything here is counted from the layers (measured), judged against conventions. */
function figmaChecks(cap: Capture, add: AddFn, pass: PassFn) {
  const m = cap.figma;
  if (m?.missingFonts.length) add({ id: 'f-fonts', category: 'typography', severity: 'major', title: `${m.missingFonts.length} font${m.missingFonts.length === 1 ? ' is' : 's are'} missing in Figma`, problem: 'Figma rendered a substitute, so line lengths, wrapping and sizes in this audit (and in handoff) may not match the real typeface.', recommendation: 'Install or sync the fonts (or replace them with available ones) and send the frames again.', measured: true, basis: 'convention', where: 'Text layers', evidence: m.missingFonts.slice(0, 6), effort: 'low', impact: 'medium' });
  for (const sh of cap.shots) {
    const root = sh.layers; if (!root) continue;
    const all: LayerNode[] = []; const walk = (n: LayerNode) => { if (n.visible === false) return; all.push(n); n.children?.forEach(walk); }; walk(root);
    const dv = sh.device, at = labelOf(sh);
    // Auto Layout on containers that hold several layers: without it, nothing reflows when content or width changes.
    const containers = all.filter((n) => ['FRAME', 'COMPONENT', 'INSTANCE'].includes(n.type) && (n.children?.length ?? 0) >= 2);
    const auto = containers.filter((n) => n.layout && n.layout.mode !== 'NONE');
    if (containers.length >= 4) {
      const share = auto.length / containers.length;
      if (share < 0.3) add({ id: 'f-autolayout', category: 'responsive', severity: 'minor', title: `Little Auto Layout (${Math.round(share * 100)}% of containers)`, problem: 'Layers are placed by hand, so the design won’t reflow when text, content or the width changes, and developers have to guess the intended behaviour.', recommendation: 'Use Auto Layout for stacks, rows, cards and buttons, with fill/hug sizing that says how they should stretch.', measured: true, basis: 'convention', where: 'Frames and groups', evidence: [`${at}: ${auto.length} of ${containers.length} containers use Auto Layout`], effort: 'medium', impact: 'medium', device: dv, boxes: containers.filter((n) => !n.layout).slice(0, 6).map(box) });
      else pass('f-autolayout', 'responsive', `${Math.round(share * 100)}% of containers use Auto Layout`, true, dv);
      // Spacing values off the 4px grid.
      const vals = auto.flatMap((n) => [n.layout!.gap ?? 0, ...(n.layout!.padding ?? [])]).filter((v) => v > 0);
      const off = [...new Set(vals.filter((v) => Math.round(v) % 4 !== 0).map((v) => Math.round(v * 10) / 10))];
      if (vals.length >= 6 && off.length) add({ id: 'f-spacing', category: 'layout', severity: off.length > 3 ? 'minor' : 'info', title: `${off.length} Auto Layout spacing value${off.length === 1 ? '' : 's'} off the 4px scale`, problem: 'Gaps and paddings outside the spacing scale create uneven rhythm and one-off values in code.', recommendation: 'Snap gaps and paddings to spacing tokens (4, 8, 12, 16, 24, 32…).', measured: true, basis: 'convention', where: 'Auto Layout gaps and paddings', evidence: [`${at}: ${off.slice(0, 8).join(', ')}px`], effort: 'low', impact: 'low', device: dv });
      else if (vals.length >= 6) pass('f-spacing', 'layout', 'Auto Layout spacing follows the 4px scale', true, dv);
    }
    // Buttons drawn by hand instead of component instances.
    const btns = all.filter((n) => /\b(button|btn|cta)\b/i.test(`${n.name} ${n.component?.name ?? ''} ${n.component?.set ?? ''}`) && ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'].includes(n.type) && !/group|list|bar\b/i.test(n.name));
    const loose = btns.filter((n) => n.type !== 'INSTANCE' && n.type !== 'COMPONENT');
    if (btns.length >= 2 && loose.length) add({ id: 'f-detached', category: 'components', severity: 'minor', title: `${loose.length} of ${btns.length} buttons aren’t component instances`, problem: 'Hand-drawn or detached buttons drift from the design system and don’t carry states (hover, disabled, loading).', recommendation: 'Use the button component (with variants for size and state) everywhere.', measured: true, basis: 'convention', where: 'Buttons', evidence: loose.slice(0, 5).map((n) => `${at}: “${n.name}”`), effort: 'low', impact: 'medium', device: dv, boxes: loose.slice(0, 8).map(box) });
    else if (btns.length >= 2) pass('f-detached', 'components', `All ${btns.length} buttons are component instances`, true, dv);
    // Default layer names make handoff and Dev Mode hard to read.
    const named = all.filter((n) => n !== root && n.type !== 'TEXT');
    const unnamed = named.filter((n) => DEFAULT_NAME.test(n.name));
    if (named.length >= 10 && unnamed.length / named.length > 0.4) add({ id: 'f-names', category: 'components', severity: 'info', title: `${Math.round((unnamed.length / named.length) * 100)}% of layers have default names`, problem: '“Frame 12” and “Rectangle 4” say nothing in Dev Mode or handoff, and make the structure hard to follow.', recommendation: 'Name the main containers and controls by what they are (Header, Plan card, Primary button).', measured: true, basis: 'convention', where: 'Layers panel', evidence: [`${at}: ${unnamed.length} of ${named.length} layers`], effort: 'low', impact: 'low', device: dv });
  }
}
