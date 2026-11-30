// Import design tokens (W3C DTCG, e.g. from the Conversion Studio Figma plugin, Tokens Studio
// or a design system) into a paywall's style. Names are matched by common conventions.
import type { Paywall } from './types';

export interface FlatToken { path: string; type: string; value: string }

export function flattenTokens(json: unknown, prefix: string[] = []): FlatToken[] {
  if (!json || typeof json !== 'object') return [];
  const o = json as Record<string, unknown>;
  if ('$value' in o) return [{ path: prefix.join('/'), type: String(o.$type ?? ''), value: typeof o.$value === 'string' ? o.$value : JSON.stringify(o.$value) }];
  return Object.entries(o).filter(([k]) => !k.startsWith('$')).flatMap(([k, v]) => flattenTokens(v, [...prefix, k]));
}

const RULES: { field: 'accent' | 'bg' | 'surface' | 'text' | 'radius' | 'font'; type: 'color' | 'dimension' | 'font'; re: RegExp[] }[] = [
  { field: 'accent', type: 'color', re: [/(^|\/)(accent|primary|brand)(\/(default|500|600|base))?$/i, /accent|primary|brand/i] },
  { field: 'bg', type: 'color', re: [/(^|\/)(background|bg|canvas|page)(\/(default|base))?$/i, /background|canvas/i] },
  { field: 'surface', type: 'color', re: [/(^|\/)(surface|card|panel|elevated)(\/(default|base))?$/i, /surface|card/i] },
  { field: 'text', type: 'color', re: [/(^|\/)(text|foreground|fg|on-background|ink)(\/(default|primary|base))?$/i, /text|foreground/i] },
  { field: 'radius', type: 'dimension', re: [/radius\/(card|md|medium|default)$/i, /radius/i] },
  { field: 'font', type: 'font', re: [/font(-?family)?(\/(sans|body|base|default))?$/i, /family/i] },
];

export interface TokenMatch { field: string; path: string; value: string }

export function matchTokens(tokens: FlatToken[]): TokenMatch[] {
  const out: TokenMatch[] = [];
  for (const r of RULES) {
    const cands = tokens.filter((t) => (r.type === 'color' ? (t.type === 'color' || /^#[0-9a-f]{6}/i.test(t.value)) && /^#[0-9a-f]{6}/i.test(t.value) : r.type === 'dimension' ? /^\d+(\.\d+)?(px)?$/.test(t.value) : t.type === 'fontFamily' || /font/i.test(t.path)));
    for (const re of r.re) { const hit = cands.find((t) => re.test(t.path)); if (hit) { out.push({ field: r.field, path: hit.path, value: r.type === 'color' ? hit.value.slice(0, 7).toLowerCase() : hit.value }); break; } }
  }
  return out;
}

export function applyTokens(p: Paywall, m: TokenMatch[]): Paywall {
  const s = { ...p.style };
  for (const x of m) {
    if (x.field === 'accent') s.accent = x.value; if (x.field === 'bg') s.bg = x.value; if (x.field === 'surface') s.surface = x.value; if (x.field === 'text') s.text = x.value;
    if (x.field === 'radius') s.radius = Math.max(0, Math.min(28, parseFloat(x.value)));
    if (x.field === 'font') s.font = `${x.value.replace(/["']/g, '')}, system-ui, sans-serif`;
  }
  return { ...p, style: s };
}
