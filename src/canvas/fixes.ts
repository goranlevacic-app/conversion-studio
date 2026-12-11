// One-click fixes for checks measured on the canvas copy. A fix is a set of CSS property changes that
// makes the check pass by its own threshold, chosen to change as little as possible (for colour: the
// same hue, made only as much darker or lighter as needed). Markup problems (labels, alt text) have no
// CSS fix and say so.
import { parseColor } from '../live/analyze';
import type { Check, Measures } from './measure';

const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (a: [number, number, number], b: [number, number, number]) => { const x = lum(...a), y = lum(...b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

function toHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function toRgb(h: number, s: number, l: number): [number, number, number] {
  if (!s) return [l * 255, l * 255, l * 255].map(Math.round) as [number, number, number];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255)) as [number, number, number];
}
const hex = (c: [number, number, number]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** The text colour closest to `fg` (same hue and saturation) that reaches `need`:1 on `bg`; null if none can. */
export function contrastFix(fg: string, bg: string, need: number): string | null {
  const f = parseColor(fg), b = parseColor(bg); if (!f || !b) return null;
  const B: [number, number, number] = [b.r, b.g, b.b];
  const [h, s, l] = toHsl(f.r, f.g, f.b);
  // Move lightness away from the background: darker on light backgrounds, lighter on dark ones.
  const darker = lum(...B) > 0.18;
  const target = need + 0.05;
  let lo = darker ? 0 : l, hi = darker ? l : 1, best: [number, number, number] | null = null;
  const ok = (x: number) => ratio(toRgb(h, s, x), B) >= target;
  if (!ok(darker ? 0 : 1)) return null;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) { best = toRgb(h, s, mid); if (darker) lo = mid; else hi = mid; } else if (darker) hi = mid; else lo = mid;
  }
  return best ? hex(best) : hex(toRgb(h, s, darker ? 0 : 1));
}

/** The nearest value the page already uses (px), from token suggestions. */
export function nearestPx(target: number, tokens: [string, number][] = [], atLeast = false): string {
  const px = tokens.map(([t]) => parseFloat(t)).filter((n) => Number.isFinite(n) && (!atLeast || n >= target));
  if (!px.length) return `${Math.round(target)}px`;
  return `${px.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a))}px`;
}

export interface Fix { label: string; styles: Record<string, string>; note?: string }
/** A CSS fix for a failing check, or a reason there is none. */
export function fixFor(c: Check, m: Measures, ctx: { fontSizes?: [string, number][]; bodySize: number }): Fix | { none: string } {
  switch (c.id) {
    case 'contrast': {
      if (!m.bg) return { none: 'The background is an image or gradient, so a colour can’t be computed.' };
      const v = contrastFix(m.color, m.bg, m.large ? 3 : 4.5);
      return v ? { label: `Text colour ${v}`, styles: { color: v }, note: 'Same hue, only as much darker or lighter as needed.' } : { none: 'No text colour reaches the ratio on this background; change the background.' };
    }
    case 'target-min': case 'target-touch': {
      const n = c.id === 'target-touch' ? 44 : 24;
      return { label: `At least ${n}×${n}px`, styles: { 'min-height': `${n}px`, 'min-width': `${n}px`, ...(/^inline$/.test(m.display) ? { display: 'inline-flex' } : {}), 'align-items': 'center', 'justify-content': 'center' } };
    }
    case 'measure': return m.lines && m.lines.perLine > 75 ? { label: 'Limit lines to about 66 characters', styles: { 'max-width': '66ch' } } : { none: 'Short lines are a layout choice; widen the container instead.' };
    case 'leading': return { label: 'Line height 1.5', styles: { 'line-height': '1.5' } };
    case 'body-size': return { label: 'Body text 16px', styles: { 'font-size': nearestPx(16, ctx.fontSizes, true) } };
    case 'hierarchy': return { label: 'Heading larger than body text', styles: { 'font-size': nearestPx(Math.max(ctx.bodySize * 1.5, m.font.size + 4), ctx.fontSizes, true) } };
    case 'label': return { none: 'Needs a markup change: add a <label> or aria-label.' };
    case 'alt': return { none: 'Needs a markup change: add an alt attribute.' };
    default: return { none: 'No automatic fix for this check.' };
  }
}
