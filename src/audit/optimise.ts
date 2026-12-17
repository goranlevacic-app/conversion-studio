// Optimised preview of a live page: fixes applied by the Reader extension (2.5) in the user's browser,
// then the page is captured and audited again, so the comparison is measured, not predicted.
// The fixes are style changes for a preview; they show what the changes would do, not production code.
import type { Capture } from '../live/capture';
import type { PageAudit, Issue } from './engine';

export interface Patch { id: string; label: string; detail: string; issues: string[] }
export const PATCHES: Patch[] = [
  { id: 'contrast', label: 'Raise text contrast', detail: 'Darkens (or lightens) text that misses WCAG contrast, keeping its hue.', issues: ['t-contrast', 'cta-contrast', 'b-fineprint'] },
  { id: 'text', label: 'Minimum text sizes', detail: '12px minimum everywhere; on phones 16px body text and form fields (stops zoom on focus).', issues: ['t-body', 'b-fineprint', 'r-input-zoom'] },
  { id: 'targets', label: 'Bigger tap targets', detail: 'On phone and tablet sizes, buttons and standalone links get at least 44px height.', issues: ['r-targets', 'cta-size'] },
  { id: 'focus', label: 'Visible keyboard focus', detail: 'Adds a clear focus outline for keyboard users.', issues: ['kb-focus'] },
  { id: 'measure', label: 'Comfortable line length', detail: 'Paragraphs and list items limited to about 70 characters per line.', issues: ['t-measure'] },
  { id: 'prechecked', label: 'Untick paid extras', detail: 'Unticks pre-selected add-ons (insurance, donations, newsletters…).', issues: ['b-prechecked'] },
  { id: 'overlay', label: 'Hide covering banners', detail: 'Hides fixed cookie, newsletter or promo layers that cover the first screen.', issues: ['cta-covered'] },
  { id: 'lang', label: 'Set page language', detail: 'Adds lang="en" when the page has none (change it to the page’s language).', issues: ['a-lang'] },
];
export const patchesFor = (a: PageAudit) => PATCHES.filter((p) => a.issues.some((i) => p.issues.includes(i.id)));
/** Which of the page's findings (notes aside) an automatic preview can address, and which need a fix by hand. */
export function coverage(a: PageAudit): { covered: Issue[]; uncovered: Issue[] } {
  const ids = new Set(PATCHES.flatMap((p) => p.issues));
  const open = a.issues.filter((i) => i.severity !== 'info');
  return { covered: open.filter((i) => ids.has(i.id)), uncovered: open.filter((i) => !ids.has(i.id)) };
}

export interface Comparison { overall: [number | null, number | null]; categories: { id: string; label: string; before: number | null; after: number | null }[]; resolved: Issue[]; remaining: Issue[]; added: Issue[]; viewports: { device: string; label: string; before: number | null; after: number | null }[] }
export function compareAudits(before: PageAudit, after: PageAudit): Comparison {
  const ids = new Set(after.issues.map((i) => i.id)), was = new Set(before.issues.map((i) => i.id));
  return {
    overall: [before.overall, after.overall],
    categories: before.scores.map((s) => ({ id: s.id, label: s.label, before: s.score, after: after.scores.find((x) => x.id === s.id)?.score ?? null })),
    resolved: before.issues.filter((i) => !ids.has(i.id)),
    remaining: after.issues.filter((i) => was.has(i.id)),
    added: after.issues.filter((i) => !was.has(i.id)),
    viewports: before.viewports.map((v) => ({ device: v.device, label: v.label, before: v.score, after: after.viewports.find((x) => x.device === v.device)?.score ?? null })),
  };
}
export const isVariant = (c: Capture) => !!c.variant;
