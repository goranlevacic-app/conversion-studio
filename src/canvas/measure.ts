// What the component panel says about one element of the canvas copy: its role, measured values
// (computed in the copy, so they follow your edits), the checks those values support, the audit's
// findings that sit on it, and the values the page already uses (token suggestions).
import { textContrast, parseColor } from '../live/analyze';
import type { Issue } from '../audit/engine';
import type { Box } from '../live/facts';

export type Role = 'button' | 'link' | 'heading' | 'field' | 'image' | 'text' | 'list' | 'navigation' | 'section' | 'container';
export const ROLE_LABEL: Record<Role, string> = { button: 'Button', link: 'Link', heading: 'Heading', field: 'Form field', image: 'Image', text: 'Text', list: 'List', navigation: 'Navigation', section: 'Section', container: 'Container' };

const hasOwnText = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
export function roleOf(el: Element): Role {
  const tag = el.tagName.toLowerCase(), r = (el.getAttribute('role') ?? '').toLowerCase();
  if (tag === 'button' || r === 'button' || (tag === 'input' && /^(submit|button|reset)$/i.test(el.getAttribute('type') ?? ''))) return 'button';
  if (tag === 'a' && el.hasAttribute('href') || r === 'link') return 'link';
  if (/^h[1-6]$/.test(tag) || r === 'heading') return 'heading';
  if (/^(input|select|textarea)$/.test(tag) || /^(textbox|combobox|checkbox|radio|switch)$/.test(r)) return 'field';
  if (/^(img|svg|picture|video|canvas)$/.test(tag) || r === 'img') return 'image';
  if (tag === 'nav' || r === 'navigation') return 'navigation';
  if (/^(ul|ol|dl)$/.test(tag) || r === 'list') return 'list';
  if (/^(p|li|span|label|small|strong|em|blockquote|figcaption|dd|dt|td|th)$/.test(tag) || hasOwnText(el)) return 'text';
  if (/^(section|article|header|footer|main|aside|form)$/.test(tag)) return 'section';
  return 'container';
}
export function nameOf(el: Element): string {
  const t = (el.getAttribute('aria-label') || el.getAttribute('alt') || (el as HTMLInputElement).placeholder || el.textContent || '').replace(/\s+/g, ' ').trim();
  return t.slice(0, 80);
}
/** A short label for the layer tree: tag, id or first class, and a little text. */
export function layerLabel(el: Element): string {
  // Figma layers carry their layer name, shown as in Figma's layer list.
  const fig = el.getAttribute('data-name');
  if (fig !== null && el.hasAttribute('data-type')) return fig || (el.getAttribute('data-type') ?? '').toLowerCase();
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const cls = !id && typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : '';
  const text = hasOwnText(el) || /^(a|button|h[1-6]|label)$/.test(tag) ? nameOf(el).slice(0, 32) : '';
  return `${tag}${id}${cls}${text ? ` “${text}”` : ''}`;
}

/** The colour behind an element: the first opaque-ish background up the tree. Unknown when an image or
 *  gradient is on the way (we can't read pixels from the copy). */
export function backgroundOf(el: Element, win: Window): { color: string | null; reason?: string } {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = win.getComputedStyle(e);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return { color: null, reason: 'An image or gradient is behind it, so contrast can’t be computed.' };
    const c = parseColor(cs.backgroundColor);
    if (c && c.a > 0.05) return { color: cs.backgroundColor };
  }
  return { color: 'rgb(255, 255, 255)' };
}

/** Characters per line, from the rendered lines of the element's text (not an estimate from width). */
export function lineStats(el: Element, doc: Document): { lines: number; perLine: number } | null {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < 20) return null;
  const r = doc.createRange(); r.selectNodeContents(el);
  const tops = new Set<number>();
  for (const rect of Array.from(r.getClientRects())) if (rect.width > 1 && rect.height > 1) tops.add(Math.round(rect.top / 4));
  const lines = Math.max(1, tops.size);
  return { lines, perLine: Math.round(text.length / lines) };
}

export interface Measures {
  role: Role; name: string; tag: string;
  box: Box;
  font: { size: number; weight: number; lineHeight: number | null; family: string };
  color: string; bg: string | null; bgNote?: string; contrast: number | null; large: boolean;
  padding: string; margin: string; radius: string; shadow: string; display: string; gap: string;
  lines: { lines: number; perLine: number } | null;
  alt?: string | null; label?: boolean;
}
export function measure(el: Element, win: Window): Measures {
  const cs = win.getComputedStyle(el), r = el.getBoundingClientRect();
  const size = parseFloat(cs.fontSize) || 16, weight = parseInt(cs.fontWeight, 10) || 400;
  const lh = cs.lineHeight === 'normal' ? null : parseFloat(cs.lineHeight) / size;
  const bg = backgroundOf(el, win);
  const role = roleOf(el);
  const textLike = role !== 'image' && role !== 'container' && role !== 'section' && role !== 'list' && role !== 'navigation';
  const sx = win.scrollX || 0, sy = win.scrollY || 0;
  let label: boolean | undefined;
  if (role === 'field') { const id = el.id; label = !!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (id && el.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`))); }
  return {
    role, name: nameOf(el), tag: el.tagName.toLowerCase(),
    box: { x: Math.round(r.left + sx), y: Math.round(r.top + sy), w: Math.round(r.width), h: Math.round(r.height) },
    font: { size: Math.round(size * 10) / 10, weight, lineHeight: lh === null ? null : Math.round(lh * 100) / 100, family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() },
    color: cs.color, bg: bg.color, ...(bg.reason ? { bgNote: bg.reason } : {}),
    contrast: textLike && bg.color ? round2(textContrast(cs.color, bg.color)) : null,
    large: size >= 24 || (size >= 18.66 && weight >= 700),
    padding: cs.padding, margin: cs.margin, radius: cs.borderRadius, shadow: cs.boxShadow, display: cs.display, gap: cs.gap,
    lines: role === 'text' || role === 'heading' ? lineStats(el, el.ownerDocument) : null,
    ...(role === 'image' && el.tagName === 'IMG' ? { alt: el.getAttribute('alt') } : {}),
    ...(label !== undefined ? { label } : {}),
  };
}
const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

/** A check on the measured values. `kind` says whether it is a standard's threshold or a guideline. */
export interface Check { id: string; label: string; value: string; pass: boolean | null; kind: 'standard' | 'guideline'; basis: string }
export function checksFor(m: Measures, opts: { mobile: boolean; bodySize: number }): Check[] {
  const out: Check[] = [];
  const interactive = m.role === 'button' || m.role === 'link' || m.role === 'field';
  if (m.contrast !== null && (m.name || m.role === 'text' || m.role === 'heading')) {
    const need = m.large ? 3 : 4.5;
    out.push({ id: 'contrast', label: 'Text contrast', value: `${m.contrast}:1 (needs ${need}:1${m.large ? ', large text' : ''})`, pass: m.contrast >= need, kind: 'standard', basis: 'WCAG 2.2 1.4.3 Contrast (Minimum), AA' });
  } else if (m.bgNote && (m.role === 'text' || m.role === 'heading' || interactive)) out.push({ id: 'contrast', label: 'Text contrast', value: 'Not measurable', pass: null, kind: 'standard', basis: m.bgNote });
  if (interactive) {
    const s = Math.min(m.box.w, m.box.h);
    out.push({ id: 'target-min', label: 'Target size', value: `${m.box.w}×${m.box.h}px (needs 24×24)`, pass: s >= 24, kind: 'standard', basis: 'WCAG 2.2 2.5.8 Target Size (Minimum), AA. Inline links in a sentence are exempt.' });
    if (opts.mobile) out.push({ id: 'target-touch', label: 'Comfortable touch target', value: `${m.box.w}×${m.box.h}px (44×44 recommended)`, pass: s >= 44, kind: 'guideline', basis: 'WCAG 2.5.5 (AAA) and Apple’s Human Interface Guidelines use 44pt' });
  }
  if (m.role === 'field' && m.label !== undefined) out.push({ id: 'label', label: 'Has a label', value: m.label ? 'Yes' : 'No (a placeholder alone disappears while typing)', pass: m.label, kind: 'standard', basis: 'WCAG 2.2 1.3.1 and 3.3.2, A' });
  if (m.role === 'image' && m.alt !== undefined) out.push({ id: 'alt', label: 'Text alternative', value: m.alt === null ? 'No alt attribute' : m.alt === '' ? 'Marked decorative (alt="")' : `“${m.alt.slice(0, 40)}”`, pass: m.alt !== null, kind: 'standard', basis: 'WCAG 2.2 1.1.1 Non-text Content, A' });
  if (m.role === 'text' && m.lines && m.lines.lines > 1) out.push({ id: 'measure', label: 'Line length', value: `${m.lines.perLine} characters per line over ${m.lines.lines} lines (45–75 is comfortable)`, pass: m.lines.perLine >= 45 && m.lines.perLine <= 75 ? true : m.lines.perLine > 90 || m.lines.perLine < 30 ? false : null, kind: 'guideline', basis: 'Typographic convention (Bringhurst); long lines make it harder to find the next one' });
  if (m.role === 'text' && m.lines && m.lines.lines > 1 && m.font.lineHeight !== null) out.push({ id: 'leading', label: 'Line height', value: `${m.font.lineHeight}× the font size (1.4–1.6 is usual for body text)`, pass: m.font.lineHeight >= 1.35 ? true : m.font.lineHeight < 1.2 ? false : null, kind: 'guideline', basis: 'WCAG 1.4.12 asks that pages survive 1.5; it is a common body-text default' });
  if (m.role === 'text' && opts.mobile && m.lines && m.lines.lines > 1) out.push({ id: 'body-size', label: 'Body text size on phones', value: `${m.font.size}px (16px avoids zoom on focus in iOS and reads comfortably)`, pass: m.font.size >= 16 ? true : m.font.size < 14 ? false : null, kind: 'guideline', basis: 'Common mobile guideline; not a WCAG requirement' });
  if (m.role === 'heading') out.push({ id: 'hierarchy', label: 'Larger than body text', value: `${m.font.size}px vs ${opts.bodySize}px body`, pass: m.font.size > opts.bodySize || m.font.weight >= 600 ? true : false, kind: 'guideline', basis: 'Visual hierarchy: a heading should stand out from the text it introduces' });
  return out;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Box, b: Box, slack = 4) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.w <= b.x + b.w + slack && a.y + a.h <= b.y + b.h + slack;
/** Findings whose marked area is on this element. Boxes come from the capture at the same width; a finding
 *  marked on a small part of a large element (or the other way round) still counts if they overlap well. */
export function findingsOn(box: Box, issues: Issue[], device: string): Issue[] {
  return issues.filter((i) => (i.boxes[device] ?? []).some((b) => inside(b, box) || inside(box, b) || (overlaps(b, box) && overlapRatio(b, box) > 0.5)));
}
function overlapRatio(a: Box, b: Box) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / Math.max(1, Math.min(a.w * a.h, b.w * b.h));
}

/** The values the page already uses, most used first: offered as suggestions so edits stay consistent. */
export interface Tokens { fontSize: [string, number][]; color: [string, number][]; background: [string, number][]; spacing: [string, number][]; radius: [string, number][]; bodySize: number }
export function tokensOf(doc: Document, win: Window, limit = 2500): Tokens {
  const c = { fontSize: new Map<string, number>(), color: new Map<string, number>(), background: new Map<string, number>(), spacing: new Map<string, number>(), radius: new Map<string, number>() };
  const add = (m: Map<string, number>, v: string) => { if (v) m.set(v, (m.get(v) ?? 0) + 1); };
  const bodyChars = new Map<string, number>();
  let n = 0;
  for (const el of Array.from(doc.body?.querySelectorAll('*') ?? [])) {
    if (n++ > limit) break;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none') continue;
    if (hasOwnText(el)) { add(c.fontSize, cs.fontSize); add(c.color, cs.color); const len = Array.from(el.childNodes).reduce((s, x) => s + (x.nodeType === 3 ? (x.textContent ?? '').trim().length : 0), 0); bodyChars.set(cs.fontSize, (bodyChars.get(cs.fontSize) ?? 0) + len); }
    const bg = parseColor(cs.backgroundColor); if (bg && bg.a > 0.05) add(c.background, cs.backgroundColor);
    for (const p of [cs.paddingTop, cs.paddingLeft, cs.marginTop, cs.marginBottom, cs.rowGap]) if (p && p !== '0px' && p !== 'normal' && !p.startsWith('-')) add(c.spacing, p);
    if (cs.borderTopLeftRadius && cs.borderTopLeftRadius !== '0px') add(c.radius, cs.borderTopLeftRadius);
  }
  const top = (m: Map<string, number>, k = 8) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  const body = [...bodyChars.entries()].sort((a, b) => b[1] - a[1])[0];
  return { fontSize: top(c.fontSize), color: top(c.color), background: top(c.background), spacing: top(c.spacing, 10), radius: top(c.radius, 6), bodySize: body ? parseFloat(body[0]) : 16 };
}

/** rgb()/rgba() to #rrggbb for colour inputs; null when it can't be shown in one. */
export function toHex(c: string): string | null {
  const p = parseColor(c); if (!p) return null;
  const h = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${h(p.r)}${h(p.g)}${h(p.b)}`;
}
