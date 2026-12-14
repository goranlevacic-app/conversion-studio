// The design system the page implies, extracted from the analyses: colour tokens (Colour), type styles from the
// proposed scale (Typography), the spacing scale from the measured gaps and paddings (Composition, Components),
// radii consolidated from the components, the column grid, and the component library with each variant's
// tokens and interaction states. Everything starts from what the page uses; edits are the person's own, and
// exports follow the Design Tokens format ($type, $value) that design tools import.
import type { Typography } from './typography';
import { RATIOS } from './typography';
import { colourTokens, type Colour, type ColourToken } from './colour';
import type { Composition } from './composition';
import type { Components, Variant, CType } from './components';
import { deltaE, parseColor } from '../system/analyze';

export interface SystemEdits { colours?: Record<string, string>; radius?: Record<string, number>; spaceBase?: number; ratio?: number; body?: number }
export interface TypeStyle { name: string; px: number; step: number; weight: number; family: string; lineHeight: number }
export interface RadiusToken { name: string; px: number; from: number[]; uses: number }
export interface ComponentStyle { type: CType; name: string; variant: Variant; tokens: Record<string, string>; states: { hover: boolean | null; focus: boolean | null; disabled: boolean } }
export interface DesignSystem {
  colours: ColourToken[];
  type: { body: number; ratio: number; ratioName: string; bodyFamily: string; headingFamily: string; styles: TypeStyle[]; weights: number[] } | null;
  spacing: { base: number; scale: number[] };
  radius: RadiusToken[];
  grid: { columns: number; gutter: number; width: number } | null;
  components: ComponentStyle[];
}

const STEP_NAME = (k: number) => (k === 0 ? 'body' : k === -1 ? 'sm' : k === -2 ? 'xs' : k < -2 ? `${-k - 1}xs` : k === 1 ? 'lg' : k === 2 ? 'xl' : `${k - 1}xl`);
const close = (a: string, b: string, lim = 6) => { const x = parseColor(a), y = parseColor(b); return !!x && !!y && deltaE(x, y) < lim; };

/** Radii consolidated into at most three steps (plus none and pill): close values merge, then the closest groups. */
export function consolidateRadii(radii: { px: number; uses: number }[]): RadiusToken[] {
  const out: RadiusToken[] = [];
  const none = radii.find((r) => r.px === 0), pill = radii.find((r) => r.px === 999);
  const mid = radii.filter((r) => r.px > 0 && r.px !== 999).sort((a, b) => a.px - b.px);
  // Radii within 2px of each other are one intent; then merge the closest groups until there are three.
  let groups: { px: number; uses: number }[][] = [];
  for (const r of mid) { const last = groups[groups.length - 1]; if (last && r.px - last[last.length - 1].px <= 2) last.push(r); else groups.push([r]); }
  while (groups.length > 3) {
    let gi = 0, best = Infinity;
    for (let i = 0; i < groups.length - 1; i++) { const gap = groups[i + 1][0].px - groups[i][groups[i].length - 1].px; if (gap < best) { best = gap; gi = i; } }
    groups = [...groups.slice(0, gi), [...groups[gi], ...groups[gi + 1]], ...groups.slice(gi + 2)];
  }
  const names = groups.length === 1 ? ['md'] : groups.length === 2 ? ['sm', 'lg'] : ['sm', 'md', 'lg'];
  if (none) out.push({ name: 'none', px: 0, from: [0], uses: none.uses });
  groups.forEach((g, i) => { const lead = [...g].sort((a, b) => b.uses - a.uses)[0]; out.push({ name: names[i], px: lead.px, from: g.map((r) => r.px), uses: g.reduce((a, r) => a + r.uses, 0) }); });
  if (pill) out.push({ name: 'pill', px: 9999, from: [999], uses: pill.uses });
  return out;
}

export function buildDesignSystem(a: { t?: Typography | null; k?: Colour | null; c?: Composition | null; p?: Components | null }, e: SystemEdits = {}): DesignSystem {
  const colours = a.k ? colourTokens(a.k).map((x) => ({ ...x, value: e.colours?.[x.name] ?? x.value })) : [];
  // ---- type styles from the proposed scale (body and ratio editable)
  let type: DesignSystem['type'] = null;
  if (a.t) {
    const ratio = e.ratio ?? a.t.scale.ratio, body = e.body ?? a.t.body.px;
    const steps = [...new Set(a.t.sizes.map((s) => Math.round(Math.log(s.proposed / a.t!.body.px) / Math.log(a.t!.scale.ratio))))].sort((x, y) => y - x);
    const heading = a.t.runs.filter((r) => r.role === 'heading').reduce((m, r) => m.set(r.family, (m.get(r.family) ?? 0) + r.chars), new Map<string, number>());
    const headingFamily = [...heading].sort((x, y) => y[1] - x[1])[0]?.[0] ?? a.t.body.family;
    const weightAt = (k: number) => { const near = a.t!.sizes.filter((s) => Math.round(Math.log(s.proposed / a.t!.body.px) / Math.log(a.t!.scale.ratio)) === k).flatMap((s) => a.t!.runs.filter((r) => r.size === s.px)); const w = new Map<number, number>(); for (const r of near) w.set(r.weight, (w.get(r.weight) ?? 0) + r.chars); return [...w].sort((x, y) => y[1] - x[1])[0]?.[0] ?? (k > 0 ? 700 : 400); };
    const styles = steps.map((k) => {
      const px = k === 0 ? body : (e.ratio === undefined && e.body === undefined ? a.t!.sizes.find((s) => Math.round(Math.log(s.proposed / a.t!.body.px) / Math.log(a.t!.scale.ratio)) === k)?.proposed ?? Math.round(body * ratio ** k) : Math.round(body * ratio ** k));
      return { name: STEP_NAME(k), px, step: k, weight: weightAt(k), family: k >= 2 ? headingFamily : a.t!.body.family, lineHeight: k >= 2 ? 1.2 : Math.max(1.4, a.t!.body.lineHeight ?? 1.5) };
    });
    type = { body, ratio, ratioName: RATIOS.find(([r]) => r === ratio)?.[1] ?? `×${ratio}`, bodyFamily: a.t.body.family, headingFamily, styles, weights: a.t.weights.filter((w) => w.share >= 0.01).map((w) => w.weight) };
  }
  // ---- spacing: the base unit and the multiples of it in use (gaps and component padding)
  const base = e.spaceBase ?? a.c?.rhythm.base ?? 4;
  const used = new Map<number, number>();
  for (const v of a.c?.rhythm.values ?? []) if (v.px > 0 && v.px % base === 0) used.set(v.px, (used.get(v.px) ?? 0) + v.count);
  for (const v of a.p?.variants ?? []) for (const px of [v.sig.padX, v.sig.padY]) if (px > 0 && px % base === 0) used.set(px, (used.get(px) ?? 0) + v.count);
  let scale = [...used].filter(([, n]) => n >= 2).map(([px]) => px).sort((x, y) => x - y).slice(0, 12);
  if (!scale.length) scale = [1, 2, 3, 4, 6, 8, 12, 16].map((m) => m * base);
  // ---- radii
  const radius = consolidateRadii(a.p?.radii ?? []).map((r) => ({ ...r, px: e.radius?.[r.name] ?? r.px }));
  // ---- component library: one style per variant that isn't a near-duplicate
  const colourRef = (hex: string | null) => { if (!hex) return 'transparent'; const t = colours.find((x) => [x.original, ...x.merges].some((m) => close(m, hex))); return t ? `{color.${t.name}}` : hex; };
  const radiusRef = (px: number) => { const r = radius.find((x) => x.from.includes(px)) ?? radius.find((x) => x.px !== 9999 && Math.abs(x.px - px) <= 3); return r ? `{radius.${r.name}}` : `${px}px`; };
  const spaceRef = (px: number) => (scale.includes(px) ? `{space.${px / base}}` : `${px}px`);
  const primary = colours.find((x) => x.role === 'primary');
  const components: ComponentStyle[] = [];
  const kept = (a.p?.variants ?? []).filter((v) => !v.mergeInto);
  for (const t of [...new Set(kept.map((v) => v.type))]) {
    const vs = kept.filter((v) => v.type === t).sort((x, y) => y.count - x.count);
    const seen = new Map<string, number>();
    for (const v of vs) {
      let n = t === 'button' ? (v.sig.bg && primary && close(v.sig.bg, primary.original) ? 'primary' : v.sig.bg ? 'secondary' : v.sig.border ? 'outline' : 'text') : t;
      const c = (seen.get(n) ?? 0) + 1; seen.set(n, c); if (c > 1) n = `${n}-${c}`;
      components.push({ type: t, name: n, variant: v, states: { hover: v.hover, focus: v.focus, disabled: v.disabled }, tokens: {
        background: colourRef(v.sig.bg), text: colourRef(v.sig.fg), ...(v.sig.border ? { border: `${v.sig.border.split(' ')[0]} solid ${colourRef(v.sig.border.split(' ')[1])}` } : {}),
        radius: v.sig.radius === 999 ? '{radius.pill}' : radiusRef(v.sig.radius), paddingX: spaceRef(v.sig.padX), paddingY: spaceRef(v.sig.padY), height: `${v.sig.height}px`, fontSize: `${v.sig.fontSize}px`, fontWeight: String(v.sig.weight),
      } });
    }
  }
  return { colours, type, spacing: { base, scale }, radius, grid: a.c?.grid ? { columns: a.c.grid.columns, gutter: a.c.grid.gutter, width: Math.round(a.c.grid.width) } : null, components };
}

/** Design Tokens (DTCG) JSON: color, font, space, radius, grid and component tokens referencing them. */
export function systemTokensJson(ds: DesignSystem): string {
  const tok = (type: string, value: unknown, description?: string) => ({ $type: type, $value: value, ...(description ? { $description: description } : {}) });
  const out: Record<string, unknown> = {
    color: Object.fromEntries(ds.colours.map((x) => [x.name, tok('color', x.value, `${x.role}${x.merges.length ? `; replaces ${x.merges.join(', ')}` : ''}`)])),
    space: Object.fromEntries(ds.spacing.scale.map((px) => [String(px / ds.spacing.base), tok('dimension', `${px}px`)])),
    radius: Object.fromEntries(ds.radius.map((r) => [r.name, tok('dimension', `${r.px}px`, r.from.length > 1 ? `replaces ${r.from.filter((x) => x !== r.px).map((x) => (x === 999 ? 'pill' : `${x}px`)).join(', ')}` : undefined)])),
  };
  if (ds.type) out.font = {
    family: { body: tok('fontFamily', ds.type.bodyFamily), heading: tok('fontFamily', ds.type.headingFamily) },
    size: Object.fromEntries(ds.type.styles.map((s) => [s.name, tok('dimension', `${s.px}px`)])),
    weight: Object.fromEntries(ds.type.weights.map((w) => [String(w), tok('fontWeight', w)])),
    style: Object.fromEntries(ds.type.styles.map((s) => [s.name, tok('typography', { fontFamily: `{font.family.${s.step >= 2 ? 'heading' : 'body'}}`, fontSize: `{font.size.${s.name}}`, fontWeight: s.weight, lineHeight: s.lineHeight })])),
  };
  if (ds.grid) out.grid = { columns: tok('number', ds.grid.columns), gutter: tok('dimension', `${ds.grid.gutter}px`), width: tok('dimension', `${ds.grid.width}px`) };
  const comp: Record<string, Record<string, unknown>> = {};
  for (const c of ds.components) {
    comp[c.type] ??= {};
    comp[c.type][c.name] = Object.fromEntries(Object.entries(c.tokens).map(([k, v]) => [k, tok(k === 'background' || k === 'text' ? 'color' : k === 'fontWeight' ? 'fontWeight' : k === 'border' ? 'border' : 'dimension', v)]));
  }
  if (Object.keys(comp).length) out.component = comp;
  return JSON.stringify(out, null, 2);
}

/** CSS custom properties for the same tokens (references resolved). */
export function systemCss(ds: DesignSystem): string {
  const lines: string[] = [];
  for (const x of ds.colours) lines.push(`  --color-${x.name}: ${x.value};`);
  for (const px of ds.spacing.scale) lines.push(`  --space-${px / ds.spacing.base}: ${px}px;`);
  for (const r of ds.radius) lines.push(`  --radius-${r.name}: ${r.px}px;`);
  if (ds.type) { lines.push(`  --font-body: "${ds.type.bodyFamily}", system-ui, sans-serif;`, `  --font-heading: "${ds.type.headingFamily}", system-ui, sans-serif;`); for (const s of ds.type.styles) lines.push(`  --font-size-${s.name}: ${s.px}px;`); }
  const css = (v: string) => v.replace(/\{(\w+)\.([\w-]+)\}/g, (_m, g, n) => `var(--${g === 'color' ? 'color' : g}-${n})`);
  const blocks = ds.components.map((c) => `.${c.type}-${c.name} {\n${Object.entries(c.tokens).map(([k, v]) => `  ${({ background: 'background', text: 'color', border: 'border', radius: 'border-radius', paddingX: 'padding-inline', paddingY: 'padding-block', height: 'min-height', fontSize: 'font-size', fontWeight: 'font-weight' } as Record<string, string>)[k]}: ${css(v)};`).join('\n')}\n}`);
  return `:root {\n${lines.join('\n')}\n}\n\n${blocks.join('\n\n')}\n`;
}
