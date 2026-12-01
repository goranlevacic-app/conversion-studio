// Design system analysis across audited pages and Figma frames: which colours, text sizes, fonts,
// spacing, corner radii and button styles are actually in use, where near-duplicates creep in, and a
// proposed token set built from what is used. Counts are measured; the proposal is a suggestion.
import type { Capture } from '../live/capture';

export interface Rgb { r: number; g: number; b: number; a: number }
export const parseColor = (c: string): Rgb | null => {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(c);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] ? (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]) : 1 };
  const h = /^#([0-9a-f]{6})$/i.exec(c.trim()); if (h) { const n = parseInt(h[1], 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }; }
  return null;
};
export const hex = (c: Rgb) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
/** CIE76 colour difference in Lab (D65). Below ~2.3 is hard to tell apart; below 5 reads as "the same colour". */
export function deltaE(a: Rgb, b: Rgb) {
  const lab = (c: Rgb) => {
    const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [R, G, B] = [f(c.r), f(c.g), f(c.b)];
    const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const g = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * g(y) - 16, 500 * (g(x) - g(y)), 200 * (g(y) - g(z))];
  };
  const [l1, a1, b1] = lab(a), [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

export interface Tally { value: string; count: number; pages: number }
export interface ColourGroup { keep: string; members: { value: string; count: number }[]; maxDelta: number }
export interface ButtonStyle { bg: string; radius: number; height: number; size: number; weight: string; count: number; pages: string[]; sample: string; outline: boolean }
export interface SystemReport {
  pages: { id: string; title: string; source: 'web' | 'figma' }[];
  text: Tally[]; bg: Tally[]; colourGroups: ColourGroup[];
  sizes: Tally[]; sizeMerges: { from: number; to: number }[]; families: Tally[];
  gaps: Tally[]; onGrid: number | null; radii: Tally[];
  buttons: ButtonStyle[]; labelConflicts: { label: string; styles: number }[];
  components: { name: string; instances: number }[]; detached: number;
  tokens: Record<string, Record<string, { $type: string; $value: string; $description?: string }>>;
  notes: string[];
}

const add = (m: Map<string, { count: number; pages: Set<string> }>, k: string | undefined, n: number, page: string) => { if (!k) return; const v = m.get(k) ?? { count: 0, pages: new Set<string>() }; v.count += n; v.pages.add(page); m.set(k, v); };
const tallies = (m: Map<string, { count: number; pages: Set<string> }>) => [...m.entries()].map(([value, v]) => ({ value, count: v.count, pages: v.pages.size })).sort((a, b) => b.count - a.count);

/** Groups near-identical colours (ΔE < 5); the most used member is the one to keep. */
export function groupColours(list: { value: string; count: number }[], limit = 5): ColourGroup[] {
  const parsed = list.map((x) => ({ ...x, c: parseColor(x.value) })).filter((x) => x.c && x.c.a > 0.5) as { value: string; count: number; c: Rgb }[];
  const used = new Set<string>(), out: ColourGroup[] = [];
  for (const p of parsed) {
    if (used.has(p.value)) continue;
    const near = parsed.filter((q) => !used.has(q.value) && q.value !== p.value && deltaE(p.c, q.c) < limit);
    if (!near.length) continue;
    used.add(p.value); near.forEach((q) => used.add(q.value));
    out.push({ keep: p.value, members: near.map((q) => ({ value: q.value, count: q.count })), maxDelta: Math.round(Math.max(...near.map((q) => deltaE(p.c, q.c))) * 10) / 10 });
  }
  return out;
}

export function analyzeSystem(caps: Capture[]): SystemReport {
  const text = new Map<string, { count: number; pages: Set<string> }>(), bg = new Map<string, { count: number; pages: Set<string> }>(), sizes = new Map<string, { count: number; pages: Set<string> }>(), fams = new Map<string, { count: number; pages: Set<string> }>(), gaps = new Map<string, { count: number; pages: Set<string> }>(), radii = new Map<string, { count: number; pages: Set<string> }>();
  const btn = new Map<string, ButtonStyle>(), labels = new Map<string, Set<string>>(), comps = new Map<string, number>();
  let detached = 0;
  const notes: string[] = [];
  for (const c of caps) {
    const s = [...c.shots].sort((a, b) => b.width - a.width)[0];
    const st = s.facts.style; const page = c.id;
    if (!st) { notes.push(`${c.title}: no style data (captured with an older Reader extension).`); continue; }
    st.textColors.forEach(([k, n]) => add(text, k, n, page));
    st.bgColors.forEach(([k, n]) => add(bg, k, n, page));
    st.fontSizes.forEach(([k, n]) => add(sizes, String(Math.round(Number(k))), n, page));
    st.gaps.forEach(([k, n]) => add(gaps, k, n, page));
    st.radii.forEach((r) => add(radii, String(r), 1, page));
    for (const t of s.facts.texts) if (t.font) add(fams, t.font.split(',')[0].replace(/["']/g, '').trim(), 1, page);
    for (const b of st.buttons) {
      const [bgc, r, h, size, weight] = b.sig.split('|');
      const cur = btn.get(b.sig) ?? { bg: bgc, radius: Number(r) || 0, height: Number(h) || 0, size: Number(size) || 0, weight: weight || '', count: 0, pages: [], sample: b.sample, outline: bgc === 'outline' };
      cur.count += b.count; if (!cur.pages.includes(c.title)) cur.pages.push(c.title); btn.set(b.sig, cur);
      const l = b.sample.trim().toLowerCase(); if (l) { const set = labels.get(l) ?? new Set(); set.add(b.sig); labels.set(l, set); }
    }
    if (c.mode === 'figma') for (const sh of c.shots) {
      const walk = (n: NonNullable<typeof sh.layers>) => { if (n.type === 'INSTANCE' && n.component) comps.set(n.component.set ? `${n.component.set} / ${n.component.name}` : n.component.name, (comps.get(n.component.set ? `${n.component.set} / ${n.component.name}` : n.component.name) ?? 0) + 1); else if (/\b(button|btn|cta)\b/i.test(n.name) && (n.type === 'FRAME' || n.type === 'GROUP')) detached++; n.children?.forEach(walk); };
      if (sh.layers) walk(sh.layers);
    }
  }
  const textT = tallies(text), bgT = tallies(bg), sizeT = tallies(sizes).sort((a, b) => Number(a.value) - Number(b.value)), gapT = tallies(gaps), radT = tallies(radii).sort((a, b) => Number(a.value) - Number(b.value));
  const colourGroups = groupColours([...textT, ...bgT.filter((b) => !textT.some((t) => t.value === b.value))]);
  // Text sizes 1px apart are almost always the same intent.
  const sizeMerges: { from: number; to: number }[] = [];
  for (let i = 1; i < sizeT.length; i++) { const a = sizeT[i - 1], b = sizeT[i]; if (Number(b.value) - Number(a.value) <= 1) sizeMerges.push(a.count >= b.count ? { from: Number(b.value), to: Number(a.value) } : { from: Number(a.value), to: Number(b.value) }); }
  const gapTotal = gapT.reduce((n, g) => n + g.count, 0);
  const onGrid = gapTotal ? Math.round((gapT.filter((g) => Number(g.value) % 4 === 0).reduce((n, g) => n + g.count, 0) / gapTotal) * 100) : null;
  const buttons = [...btn.values()].sort((a, b) => b.count - a.count);
  const labelConflicts = [...labels.entries()].filter(([, v]) => v.size > 1).map(([label, v]) => ({ label, styles: v.size })).slice(0, 12);

  // Proposed tokens from what is used most (merged duplicates collapse onto the kept value).
  const merged = new Map<string, string>(); for (const g of colourGroups) for (const m of g.members) merged.set(m.value, g.keep);
  const pick = (list: Tally[], n: number) => { const out: string[] = []; for (const t of list) { const v = merged.get(t.value) ?? t.value; const c = parseColor(v); if (c && c.a > 0.5 && !out.includes(hex(c))) out.push(hex(c)); if (out.length >= n) break; } return out; };
  const tc = pick(textT, 3), bc = pick(bgT, 3);
  const filled = buttons.filter((b) => !b.outline);
  const accent = filled[0] ? parseColor(filled[0].bg) : null;
  const color: SystemReport['tokens'][string] = {};
  ['primary', 'secondary', 'tertiary'].forEach((k, i) => { if (tc[i]) color[`text-${k}`] = { $type: 'color', $value: tc[i], $description: `Text colour #${i + 1} by use` }; });
  ['page', 'surface', 'muted'].forEach((k, i) => { if (bc[i]) color[`bg-${k}`] = { $type: 'color', $value: bc[i], $description: `Background #${i + 1} by use` }; });
  if (accent) color.accent = { $type: 'color', $value: hex(accent), $description: 'Most used filled button colour' };
  const keptSizes = sizeT.filter((t) => !sizeMerges.some((m) => m.from === Number(t.value)) && t.count >= 2).map((t) => Number(t.value)).slice(0, 10);
  const size: SystemReport['tokens'][string] = {}; keptSizes.forEach((v, i) => { size[`${i + 1}`] = { $type: 'dimension', $value: `${v}px` }; });
  const spaceVals = [...new Set(gapT.map((g) => Math.max(4, Math.round(Number(g.value) / 4) * 4)))].sort((a, b) => a - b).slice(0, 10);
  const space: SystemReport['tokens'][string] = {}; spaceVals.forEach((v) => { space[`${v}`] = { $type: 'dimension', $value: `${v}px` }; });
  const radVals: number[] = []; for (const r of radT.map((t) => Number(t.value)).filter((v) => v > 0)) if (!radVals.some((x) => Math.abs(x - r) <= 2)) radVals.push(r);
  const radius: SystemReport['tokens'][string] = {}; radVals.slice(0, 4).forEach((v, i) => { radius[['sm', 'md', 'lg', 'xl'][i]] = { $type: 'dimension', $value: `${v >= 999 ? 9999 : v}px` }; });
  const tokens: SystemReport['tokens'] = { color, 'font-size': size, space, radius };
  return { pages: caps.map((c) => ({ id: c.id, title: c.title, source: c.mode === 'figma' ? 'figma' : 'web' })), text: textT, bg: bgT, colourGroups, sizes: sizeT, sizeMerges, families: tallies(fams), gaps: gapT, onGrid, radii: radT, buttons, labelConflicts, components: [...comps.entries()].map(([name, instances]) => ({ name, instances })).sort((a, b) => b.instances - a.instances), detached, tokens, notes };
}

/** W3C design tokens (the format the Figma plugin's Tokens tab imports). */
export const tokensJson = (r: SystemReport) => JSON.stringify(r.tokens, null, 2);
