// Analysis layers for the canvas copy. Everything here is computed from the copy as it is now, so it
// follows your edits: accessibility checks per element, near-miss alignment and uneven spacing, the
// type hierarchy, and a predicted attention map (a model, not eye tracking).
import { checksFor, measure, roleOf, type Check, type Measures } from './measure';
import type { Box } from '../live/facts';

export type LayerId = 'findings' | 'a11y' | 'spacing' | 'hierarchy' | 'attention';
export const LAYERS: { id: LayerId; label: string; hint: string }[] = [
  { id: 'findings', label: 'Findings', hint: 'The audit’s findings at this width, where they were marked on the captured page' },
  { id: 'a11y', label: 'Accessibility', hint: 'Contrast, target size, labels and alt text, measured on this copy (updates with your edits)' },
  { id: 'spacing', label: 'Spacing', hint: 'Edges that almost line up and gaps that are almost, but not quite, equal' },
  { id: 'hierarchy', label: 'Hierarchy', hint: 'Headings and the largest text, with their sizes' },
  { id: 'attention', label: 'Attention', hint: 'Predicted attention from size, contrast, position and element type. A model, not eye tracking' },
];

const page = (el: Element, win: Window): Box => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + win.scrollX), y: Math.round(r.top + win.scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
const visible = (el: Element, win: Window) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const cs = win.getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
const ownText = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 1);
const all = (doc: Document) => Array.from(doc.body?.querySelectorAll('[data-cs-id]:not([data-cs-dup])') ?? []).slice(0, 4000);

export interface A11yItem { el: string; box: Box; check: Check; m: Measures }
/** Failing accessibility and readability checks per element (contrast, targets, labels, alt, body size, line length). */
export function scanA11y(doc: Document, win: Window, opts: { mobile: boolean; bodySize: number }): A11yItem[] {
  const out: A11yItem[] = [];
  for (const el of all(doc)) {
    const role = roleOf(el);
    const relevant = role === 'button' || role === 'link' || role === 'field' || role === 'image' || role === 'heading' || (role === 'text' && ownText(el));
    if (!relevant || !visible(el, win)) continue;
    const m = measure(el, win);
    for (const c of checksFor(m, opts)) if (c.pass === false) out.push({ el: el.getAttribute('data-cs-id')!, box: page(el, win), check: c, m });
    if (out.length > 400) break;
  }
  return out;
}

export interface SpacingItem { el: string; box: Box; kind: 'align' | 'gap'; text: string }
/** Left edges 1–3px off an edge that three or more elements share, and sibling gaps within 4px of the usual gap. */
export function scanSpacing(doc: Document, win: Window): SpacingItem[] {
  const els = all(doc).filter((e) => { const cs = win.getComputedStyle(e); return /block|flex|grid|list-item|table/.test(cs.display) && visible(e, win); });
  const boxes = els.map((e) => ({ e, b: page(e, win) })).filter((x) => x.b.w >= 24 && x.b.w < (win.innerWidth || 1e9) - 2);
  const edges = new Map<number, number>();
  for (const { b } of boxes) edges.set(b.x, (edges.get(b.x) ?? 0) + 1);
  const out: SpacingItem[] = [];
  for (const { e, b } of boxes) {
    if ((edges.get(b.x) ?? 0) >= 3) continue;
    for (let d = -3; d <= 3; d++) {
      if (!d) continue;
      const n = edges.get(b.x + d) ?? 0;
      if (n >= 3) { out.push({ el: e.getAttribute('data-cs-id')!, box: b, kind: 'align', text: `${Math.abs(d)}px ${d > 0 ? 'left of' : 'right of'} the edge ${n} elements share` }); break; }
    }
  }
  // Uneven gaps between stacked siblings: most gaps equal, one or two a few pixels off.
  for (const parent of new Set(els.map((e) => e.parentElement).filter((p): p is HTMLElement => !!p))) {
    const kids = Array.from(parent.children).filter((k) => k.hasAttribute('data-cs-id') && visible(k, win)).map((k) => ({ k, b: page(k, win) })).sort((a, b) => a.b.y - b.b.y);
    if (kids.length < 3) continue;
    const gaps = kids.slice(1).map((x, i) => x.b.y - (kids[i].b.y + kids[i].b.h));
    if (gaps.some((g) => g < 0)) continue;
    const common = mode(gaps); if (common === null || common < 4) continue;
    gaps.forEach((g, i) => { if (g !== common && Math.abs(g - common) <= 4) out.push({ el: kids[i + 1].k.getAttribute('data-cs-id')!, box: kids[i + 1].b, kind: 'gap', text: `${g}px above it; ${common}px between its other siblings` }); });
    if (out.length > 200) break;
  }
  return out;
}
function mode(xs: number[]): number | null { const c = new Map<number, number>(); xs.forEach((x) => c.set(x, (c.get(x) ?? 0) + 1)); let best: number | null = null, n = 1; for (const [k, v] of c) if (v > n) { best = k; n = v; } return best; }

export interface TypeItem { el: string; box: Box; level: string; size: number; weight: number }
/** Headings (with their level) and the text in the largest sizes, for reading the type hierarchy. */
export function scanHierarchy(doc: Document, win: Window): TypeItem[] {
  const out: TypeItem[] = [];
  for (const el of all(doc)) {
    const tag = el.tagName.toLowerCase(), heading = /^h[1-6]$/.test(tag) || el.getAttribute('role') === 'heading';
    if (!heading && !ownText(el)) continue;
    if (!visible(el, win)) continue;
    const cs = win.getComputedStyle(el), size = parseFloat(cs.fontSize) || 16;
    if (!heading && size < 20) continue;
    out.push({ el: el.getAttribute('data-cs-id')!, box: page(el, win), level: heading ? (/^h[1-6]$/.test(tag) ? tag.toUpperCase() : `H${el.getAttribute('aria-level') ?? '?'}`) : 'Text', size: Math.round(size), weight: parseInt(cs.fontWeight, 10) || 400 });
    if (out.length > 120) break;
  }
  return out;
}

export interface Hotspot { el: string; label: string; x: number; y: number; r: number; w: number }
/** Predicted attention: each element's weight from its size, contrast, kind and position (top and left draw
 *  the eye first). A transparent model for comparing versions, not a measurement of where people look. */
export function predictAttention(doc: Document, win: Window): Hotspot[] {
  const vh = win.innerHeight || 900, vw = win.innerWidth || 1440;
  const pts: Hotspot[] = [];
  for (const el of all(doc)) {
    const role = roleOf(el);
    const kind = role === 'button' ? 1.6 : role === 'heading' ? 1.4 : role === 'image' ? 1.2 : role === 'link' ? 0.9 : role === 'text' && ownText(el) ? 0.7 : 0;
    if (!kind || !visible(el, win)) continue;
    const b = page(el, win); if (b.w * b.h < 80) continue;
    const m = role === 'image' ? null : measure(el, win);
    const contrast = m?.contrast ? Math.min(1, Math.sqrt(m.contrast / 21) * 1.4) : 0.8;
    const pos = Math.exp(-b.y / (1.6 * vh)) * (1 - 0.25 * Math.min(1, b.x / vw));
    const w = Math.sqrt(Math.min(b.w * b.h, vw * vh * 0.4)) * contrast * kind * pos;
    pts.push({ el: el.getAttribute('data-cs-id')!, label: `${role === 'text' ? 'Text' : role[0].toUpperCase() + role.slice(1)}${m?.name ? ` “${m.name.slice(0, 40)}”` : ''}`, x: b.x + b.w / 2, y: b.y + Math.min(b.h, 200) / 2, r: Math.max(24, Math.min(220, Math.sqrt(b.w * b.h) / 1.6)), w });
  }
  const max = Math.max(1e-6, ...pts.map((p) => p.w));
  return pts.map((p) => ({ ...p, w: p.w / max })).filter((p) => p.w > 0.08).sort((a, b) => b.w - a.w).slice(0, 60);
}
