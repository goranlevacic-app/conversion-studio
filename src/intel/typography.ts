// Typography, measured on the rendered page: the font families and how much text each sets, the sizes in use
// and the type scale they come closest to, weights, line height and letter spacing, line length, alignment,
// whether heading levels look like their level, and the contrast of the text. It extracts the type system the
// page actually uses and proposes a scale that keeps the body size and the closest standard ratio.
//
// Sizes, lines, line length and contrast are measured. Limits (how many weights is too many, how long a
// line may be) are judged against stated thresholds (TYPE_LIMITS) and each finding says which kind it is.
// The relationship between type and brand personality isn't evaluated: it needs people, not measurements.
import { backdrop, blend, contrastRatio, ownText, parseRgb, type Hierarchy } from './hierarchy';

export interface TextRun {
  el: string; label: string; role: 'heading' | 'text' | 'link'; level: number | null;
  size: number; weight: number; family: string; lineHeight: number | null; tracking: number;
  chars: number; lines: number; perLine: number | null; align: string; upper: boolean; contrast: number | null; aboveFold: boolean;
}
export interface ScaleStep { px: number; step: number; name: string }
export interface SizeUse { px: number; chars: number; share: number; roles: string[]; sample: string; els: string[]; onScale: boolean; proposed: number; level: number | null }
export interface TFlag {
  id: 'tp-scale' | 'tp-families' | 'tp-weights' | 'tp-leading' | 'tp-measure' | 'tp-centred' | 'tp-headings' | 'tp-caps';
  severity: 'major' | 'minor'; measured: boolean;
  title: string; evidence: string; why: string; fix: string; alternatives: string[]; validate: string; els: string[];
}
export interface Typography {
  runs: TextRun[]; totalChars: number; body: { px: number; family: string; lineHeight: number | null; weight: number };
  families: { name: string; chars: number; share: number; roles: string[] }[];
  weights: { weight: number; chars: number; share: number }[];
  sizes: SizeUse[];
  scale: { ratio: number; ratioName: string; fit: number; proposed: ScaleStep[]; consolidates: number };
  headings: { level: number; px: number; count: number }[];
  measure: { median: number | null; paragraphs: number; tooLong: number };
  lowContrast: { chars: number; share: number };
  flags: TFlag[]; passed: TFlag['id'][];
  notEvaluated: string[];
}

export const TYPE_LIMITS = {
  /** A size is on a scale when it is within this share of a step (plus a quarter pixel for rounding). */
  onScale: 0.03,
  /** A page with at least `scaleSizes` sizes, under this share of them on one scale, has no scale. (Well-known pages
   *  explained 50–100%: fluid headings land between steps, so the limit is set below that spread.) */
  scaleFit: 0.6, scaleSizes: 8,
  /** More families than this (each setting at least 2% of the text) is a mixed system. */
  families: 3,
  /** More weights than this (each at least 1% of the text) dilutes contrast between them. */
  weights: 4,
  /** Body line height (multiple of the size) below which multi-line text gets cramped. */
  leading: 1.3,
  /** Characters per line above which reading slows (45–75 is the classic range). */
  measure: 90,
  /** Centred paragraphs this many lines or longer are hard to read. */
  centredLines: 4,
} as const;

// The minor second (×1.067) is left out: steps under ~7% are hard to tell apart, and with so small a step
// almost any set of sizes would look like a scale.
export const RATIOS: [number, string][] = [[1.125, 'major second'], [1.2, 'minor third'], [1.25, 'major third'], [1.333, 'perfect fourth'], [1.414, 'augmented fourth'], [1.5, 'perfect fifth'], [1.618, 'golden ratio']];
const ICON_FONT = /icon|awesome|material symbols|material icons|glyph/i;
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The scale steps (body × ratio^k) that best explain the sizes, and the share they explain. */
/** Tolerance for "on a step" with this ratio: under a quarter of the gap between steps (so small ratios can't fit
 *  everything), at most 3%, plus a quarter pixel for rounding. */
const tolerance = (ratio: number, px: number) => Math.min(TYPE_LIMITS.onScale, (ratio - 1) / 4) * px + 0.25;
export const onStep = (px: number, body: number, ratio: number) => { const k = Math.round(Math.log(px / body) / Math.log(ratio)); return Math.abs(px - body * ratio ** k) <= tolerance(ratio, px); };

/** The scale (body × ratio^k) that best explains the sizes in use, and the share it explains. Among ratios that
 *  explain nearly as much (within 10 points), the largest wins: fewer, more distinct steps. */
export function fitScale(body: number, sizes: number[]): { ratio: number; name: string; fit: number } {
  if (!sizes.length) return { ratio: 1.25, name: 'major third', fit: 1 };
  const fits = RATIOS.map(([ratio, name]) => ({ ratio, name, fit: sizes.filter((s) => onStep(s, body, ratio)).length / sizes.length }));
  const best = Math.max(...fits.map((f) => f.fit));
  const pick = fits.filter((f) => f.fit >= best - 0.1 - 1e-9).sort((a, b) => b.ratio - a.ratio)[0];
  return { ratio: pick.ratio, name: pick.name, fit: Math.round(pick.fit * 100) / 100 };
}

/** A proposed scale: the body size kept, steps of the ratio, rounded to whole pixels, covering the sizes in use. */
export function proposeScale(body: number, ratio: number, sizes: number[]): ScaleStep[] {
  const ks = sizes.map((s) => Math.round(Math.log(s / body) / Math.log(ratio)));
  const lo = Math.min(-2, ...ks), hi = Math.max(1, ...ks);
  const out: ScaleStep[] = [];
  for (let k = lo; k <= hi; k++) { const px = Math.max(11, Math.round(body * ratio ** k)); if (out.length && out[out.length - 1].px === px) continue; out.push({ px, step: k, name: k === 0 ? 'Body' : k > 0 ? `+${k}` : `${k}` }); }
  return out;
}
const nearestStep = (px: number, steps: ScaleStep[]) => steps.reduce((a, b) => (Math.abs(Math.log(b.px / px)) < Math.abs(Math.log(a.px / px)) ? b : a)).px;

export function analyseTypography(doc: Document, win: Window, h: Hierarchy): Typography {
  const runs: TextRun[] = [];
  for (const e of h.elements) {
    if (e.kind !== 'heading' && e.kind !== 'text' && e.kind !== 'link') continue;
    const el = doc.querySelector<HTMLElement>(`[data-cs-id="${e.el}"]`); if (!el) continue;
    const cs = win.getComputedStyle(el);
    const text = (el.classList.contains('cs-t') ? el.querySelector('.cs-tx')?.textContent ?? '' : ownText(el)).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const family = (cs.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim();
    if (ICON_FONT.test(family)) continue;
    const size = parseFloat(cs.fontSize) || 16;
    // Lines from the text's own line boxes (a Range over its direct text), so nested elements don't count.
    const range = doc.createRange(); const tops = new Set<number>(); let left = Infinity, right = -Infinity;
    for (const n of Array.from(el.childNodes)) { if (n.nodeType !== 3 || !n.textContent?.trim()) continue; range.selectNodeContents(n); for (const r of Array.from(range.getClientRects())) { if (r.width < 1) continue; tops.add(Math.round(r.top / Math.max(4, size * 0.5))); left = Math.min(left, r.left); right = Math.max(right, r.right); } }
    const lines = Math.max(1, tops.size);
    const lh = cs.lineHeight === 'normal' ? null : parseFloat(cs.lineHeight) / size;
    const tag = el.tagName; const aria = el.getAttribute('aria-level');
    const level = /^H[1-6]$/.test(tag) ? +tag[1] : el.getAttribute('role') === 'heading' && aria ? +aria : null;
    const fg = parseRgb(cs.color), behind = backdrop(el, win);
    const contrast = fg ? Math.round(contrastRatio(blend(fg, behind), behind) * 100) / 100 : null;
    const letters = text.replace(/[^\p{L}]/gu, '');
    runs.push({ el: e.el, label: text.slice(0, 80), role: e.kind, level, size: r1(size), weight: parseInt(cs.fontWeight, 10) || 400, family, lineHeight: lh === null || !Number.isFinite(lh) ? null : Math.round(lh * 100) / 100, tracking: Math.round((parseFloat(cs.letterSpacing) || 0) / size * 1000) / 1000, chars: text.length, lines, perLine: lines >= 2 ? Math.round(text.length / lines) : null, align: cs.textAlign, upper: cs.textTransform === 'uppercase' || (letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()), contrast, aboveFold: e.aboveFold });
  }
  const total = runs.reduce((a, r) => a + r.chars, 0) || 1;
  const sum = <K>(key: (r: TextRun) => K) => { const m = new Map<K, TextRun[]>(); for (const r of runs) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); } return m; };
  const chars = (rs: TextRun[]) => rs.reduce((a, r) => a + r.chars, 0);

  // Body: the size and family that set the most running text.
  const bySize = sum((r) => r.size);
  const textRuns = runs.filter((r) => r.role === 'text');
  const bodyPx = [...sum((r) => r.size).entries()].filter(([, rs]) => rs.some((r) => r.role === 'text')).sort((a, b) => chars(b[1].filter((r) => r.role === 'text')) - chars(a[1].filter((r) => r.role === 'text')))[0]?.[0] ?? 16;
  const bodyRuns = textRuns.filter((r) => r.size === bodyPx);
  const famMap = sum((r) => r.family);
  const families = [...famMap.entries()].map(([name, rs]) => ({ name, chars: chars(rs), share: Math.round(chars(rs) / total * 1000) / 1000, roles: [...new Set(rs.map((r) => r.role === 'heading' ? 'headings' : r.role === 'link' ? 'links' : 'body'))] })).sort((a, b) => b.chars - a.chars);
  const weights = [...sum((r) => r.weight).entries()].map(([weight, rs]) => ({ weight, chars: chars(rs), share: Math.round(chars(rs) / total * 1000) / 1000 })).sort((a, b) => a.weight - b.weight);
  const body = { px: bodyPx, family: [...sum((r) => r.family).entries()].filter(([, rs]) => rs.some((r) => r.size === bodyPx && r.role === 'text')).sort((a, b) => chars(b[1]) - chars(a[1]))[0]?.[0] ?? families[0]?.name ?? '', lineHeight: median(bodyRuns.filter((r) => r.lineHeight !== null && r.lines >= 2).map((r) => r.lineHeight!)), weight: median(bodyRuns.map((r) => r.weight)) ?? 400 };

  // Sizes in use: those that set at least 1% of the text, or any heading.
  const used = [...bySize.entries()].filter(([, rs]) => chars(rs) / total >= 0.01 || rs.some((r) => r.role === 'heading'));
  const fit = fitScale(bodyPx, used.map(([px]) => px));
  const proposed = proposeScale(bodyPx, fit.ratio, used.map(([px]) => px));
  // A step that a size in use already sits on keeps that size (the most used one), so the brand's sizes survive.
  for (const st of proposed) {
    const on = used.filter(([px]) => onStep(px, bodyPx, fit.ratio) && Math.round(Math.log(px / bodyPx) / Math.log(fit.ratio)) === st.step).sort((a, b) => chars(b[1]) - chars(a[1]))[0];
    if (on) st.px = on[0];
  }
  const onScale = (px: number) => onStep(px, bodyPx, fit.ratio);
  const sizes: SizeUse[] = used.map(([px, rs]) => {
    const levels = rs.map((r) => r.level).filter((l): l is number => l !== null);
    const roles = [...new Set(rs.map((r) => r.level ? `h${r.level}` : r.role === 'heading' ? 'heading (styled)' : r.role === 'link' ? 'link' : px === bodyPx ? 'body' : 'text'))];
    const sample = [...rs].sort((a, b) => b.chars - a.chars)[0];
    return { px, chars: chars(rs), share: Math.round(chars(rs) / total * 1000) / 1000, roles, sample: sample.label.slice(0, 48), els: rs.map((r) => r.el), onScale: onScale(px), proposed: nearestStep(px, proposed), level: levels.length ? Math.min(...levels) : null };
  }).sort((a, b) => b.px - a.px);
  // A size on a step that a more used size also sits on still merges into it, so it isn't counted as on the scale.
  for (const sz of sizes) sz.onScale = sz.onScale && sz.proposed === sz.px;
  fit.fit = sizes.length ? Math.round(sizes.filter((x) => x.onScale).length / sizes.length * 100) / 100 : 1;
  const consolidates = sizes.length - new Set(sizes.map((s) => s.proposed)).size;

  const flags: TFlag[] = [], passed: TFlag['id'][] = [];
  const name = (r: TextRun) => `“${r.label.slice(0, 40)}${r.label.length > 40 ? '…' : ''}”`;
  // ---- scale
  if (sizes.length >= TYPE_LIMITS.scaleSizes && fit.fit < TYPE_LIMITS.scaleFit) {
    const off = sizes.filter((s) => !s.onScale);
    flags.push({ id: 'tp-scale', severity: 'minor', measured: true, title: 'Text sizes don’t follow a scale', evidence: `${sizes.length} sizes set the text; the closest scale (${fit.name}, ×${fit.ratio} from the ${bodyPx}px body) explains ${Math.round(fit.fit * 100)}% of them. Off the scale: ${off.slice(0, 6).map((s) => `${s.px}px`).join(', ')}${off.length > 6 ? '…' : ''}.`, why: 'Sizes from one ratio make the levels of the hierarchy distinct and predictable; sizes a pixel or two apart look like mistakes and blur levels together.', fix: `Use the proposed ${fit.name} scale (${proposed.map((p) => p.px).join(', ')}px); ${consolidates ? `${consolidates} size${consolidates === 1 ? '' : 's'} merge into a neighbour` : 'each size moves to its nearest step'}.`, alternatives: ['A larger ratio (1.333 or more) for marketing pages with few levels', 'Fluid sizes (clamp) between a phone and a desktop scale'], validate: 'Measured: re-run; the share of sizes on the scale should reach 60% or more, with fewer sizes.', els: off.flatMap((s) => s.els).slice(0, 30) });
  } else if (sizes.length >= 2) passed.push('tp-scale');
  // ---- families
  const realFams = families.filter((f) => f.share >= 0.02);
  if (realFams.length > TYPE_LIMITS.families) flags.push({ id: 'tp-families', severity: 'minor', measured: false, title: `${realFams.length} font families set the text`, evidence: realFams.map((f) => `${f.name} ${Math.round(f.share * 100)}% (${f.roles.join(', ')})`).join('; ') + '.', why: 'Each family adds a voice and a download; more than two or three rarely add contrast that size and weight can’t give.', fix: `Keep ${realFams.slice(0, 2).map((f) => f.name).join(' and ')}; set the rest in one of them.`, alternatives: ['One family for headings and one for body, with weights for the rest'], validate: 'Measured: the number of families after the change.', els: runs.filter((r) => realFams.slice(TYPE_LIMITS.families).some((f) => f.name === r.family)).map((r) => r.el).slice(0, 30) });
  else if (families.length) passed.push('tp-families');
  // ---- weights
  const realW = weights.filter((w) => w.share >= 0.01);
  if (realW.length > TYPE_LIMITS.weights) flags.push({ id: 'tp-weights', severity: 'minor', measured: false, title: `${realW.length} font weights in use`, evidence: realW.map((w) => `${w.weight}: ${Math.round(w.share * 100)}%`).join(', ') + '.', why: 'Weight is a strong hierarchy signal only when there are few of them; many close weights read as noise.', fix: 'Use two or three weights: regular for text, one for emphasis and one for headings.', alternatives: ['A variable font with named instances only'], validate: 'Measured: the number of weights after the change.', els: [] });
  else if (realW.length) passed.push('tp-weights');
  // ---- leading
  const multi = textRuns.filter((r) => r.lines >= 2 && r.lineHeight !== null);
  const lhMed = median(multi.map((r) => r.lineHeight!));
  if (multi.length >= 3 && lhMed !== null && lhMed < TYPE_LIMITS.leading) {
    const tight = multi.filter((r) => r.lineHeight! < TYPE_LIMITS.leading);
    flags.push({ id: 'tp-leading', severity: 'minor', measured: false, title: 'Lines of text are set tight', evidence: `The median line height of ${multi.length} multi-line text blocks is ${lhMed}× the size (judged cramped below ${TYPE_LIMITS.leading}×); for example ${tight.slice(0, 3).map((r) => `${name(r)} ${r.size}px on ${r.lineHeight}×`).join(', ')}.`, why: 'Tight lines make the eye lose its place moving to the next line; WCAG 1.4.12 expects text to survive 1.5× without loss.', fix: 'Set running text at 1.4–1.6× its size; headings can stay tighter (1.1–1.3×).', alternatives: ['Shorter lines, if the leading must stay'], validate: 'Measured: the median line height after the change.', els: tight.map((r) => r.el).slice(0, 30) });
  } else if (multi.length >= 3) passed.push('tp-leading');
  // ---- measure (line length)
  const paras = textRuns.filter((r) => r.lines >= 3 && r.perLine !== null);
  const long = paras.filter((r) => r.perLine! > TYPE_LIMITS.measure);
  const measure = { median: median(paras.map((r) => r.perLine!)), paragraphs: paras.length, tooLong: long.length };
  if (paras.length >= 2 && long.length / paras.length >= 0.3) flags.push({ id: 'tp-measure', severity: 'minor', measured: false, title: 'Lines of text are too long to read comfortably', evidence: `${long.length} of ${paras.length} paragraphs run over ${TYPE_LIMITS.measure} characters a line (median ${measure.median}); for example ${long.slice(0, 3).map((r) => `${name(r)} ~${r.perLine} a line`).join(', ')}.`, why: 'Past about 75 characters, finding the start of the next line gets harder and reading slows.', fix: 'Limit the text column to about 60–75 characters (around 65ch, or 600–720px at 16px).', alternatives: ['Two columns for long text on wide screens', 'A larger body size'], validate: 'Measured: characters per line after the change.', els: long.map((r) => r.el).slice(0, 30) });
  else if (paras.length >= 2) passed.push('tp-measure');
  // ---- centred paragraphs
  const centred = textRuns.filter((r) => r.align === 'center' && r.lines >= TYPE_LIMITS.centredLines);
  if (centred.length) flags.push({ id: 'tp-centred', severity: 'minor', measured: false, title: `${centred.length} long paragraph${centred.length === 1 ? ' is' : 's are'} centred`, evidence: centred.slice(0, 4).map((r) => `${name(r)}: ${r.lines} lines`).join('; ') + '.', why: 'Each centred line starts somewhere different, so the eye has to search for it; centring suits short headings and captions.', fix: 'Left-align paragraphs of more than three lines.', alternatives: ['Shorten the text so it fits in two or three lines'], validate: 'Measured: centred paragraphs of four lines or more after the change.', els: centred.map((r) => r.el) });
  else if (textRuns.some((r) => r.lines >= TYPE_LIMITS.centredLines)) passed.push('tp-centred');
  // ---- heading levels: does each level look like its level?
  // Headings in navigation, footers and sidebars are labels for link lists (often small h2–h4 by convention), so
  // only the content's headings are compared.
  const inChrome = (id: string) => !!doc.querySelector(`[data-cs-id="${id}"]`)?.closest('nav,footer,aside,dialog,[role=navigation],[role=contentinfo],[role=complementary],[role=dialog],[aria-modal=true]');
  const content = runs.filter((r) => r.level && !inChrome(r.el));
  const lv = new Map<number, number[]>(); for (const r of content) lv.set(r.level!, [...(lv.get(r.level!) ?? []), r.size]);
  const headings = [...lv.entries()].map(([level, px]) => ({ level, px: median(px)!, count: px.length })).sort((a, b) => a.level - b.level);
  const inverted = headings.filter((x, i) => headings.slice(i + 1).some((y) => y.px > x.px + 2));
  const smallH = content.filter((r) => r.level! <= 3 && r.size < bodyPx);
  if (inverted.length || smallH.length) flags.push({ id: 'tp-headings', severity: 'minor', measured: true, title: 'Heading levels don’t look like their level', evidence: [inverted.length ? `In the content (navigation and footers left out), lower-level headings are larger: ${headings.map((x) => `h${x.level} ${x.px}px`).join(', ')}` : '', smallH.length ? `${smallH.length} h1–h3 set smaller than the ${bodyPx}px body (${smallH.slice(0, 3).map(name).join(', ')})` : ''].filter(Boolean).join('. ') + '.', why: 'When the visual and the document outline disagree, people scanning and people using screen readers get different structures.', fix: 'Make each level at least as large as the next one down, or change the heading level to match how it looks.', alternatives: ['Style eyebrows and labels as text, not headings'], validate: 'Measured: heading sizes by level after the change.', els: [...inverted.flatMap((x) => content.filter((r) => r.level === x.level).map((r) => r.el)), ...smallH.map((r) => r.el)].slice(0, 30) });
  else if (headings.length >= 2) passed.push('tp-headings');
  // ---- small capitals without tracking
  const caps = runs.filter((r) => r.upper && r.size <= 14 && r.tracking <= 0 && r.chars >= 6);
  if (caps.length >= 3) flags.push({ id: 'tp-caps', severity: 'minor', measured: false, title: 'Small capitals are set without letter spacing', evidence: `${caps.length} pieces of text in capitals at 14px or smaller have no added letter spacing (${caps.slice(0, 3).map(name).join(', ')}).`, why: 'Capitals are designed to sit next to lowercase; in small sizes they crowd unless spaced out a little.', fix: 'Add 0.04–0.08em letter spacing to small all-caps text.', alternatives: ['Use sentence case for labels'], validate: 'Measured: letter spacing of small capitals after the change.', els: caps.map((r) => r.el).slice(0, 30) });
  else if (runs.some((r) => r.upper && r.size <= 14)) passed.push('tp-caps');

  const lowC = runs.filter((r) => r.contrast !== null && r.contrast < (r.size >= 24 || (r.size >= 18.66 && r.weight >= 700) ? 3 : 4.5));
  const lowChars = chars(lowC);
  return {
    runs, totalChars: total, body, families, weights, sizes,
    scale: { ratio: fit.ratio, ratioName: fit.name, fit: fit.fit, proposed, consolidates },
    headings, measure, lowContrast: { chars: lowChars, share: Math.round(lowChars / total * 1000) / 1000 },
    flags, passed,
    notEvaluated: ['How the type expresses the brand’s personality: that needs people’s impressions (a five-second or preference test), not measurements.'],
  };
}

export const TYPE_CHECK: Record<TFlag['id'], string> = {
  'tp-scale': 'Text sizes follow a scale', 'tp-families': 'A small set of font families', 'tp-weights': 'A small set of font weights', 'tp-leading': 'Comfortable line height',
  'tp-measure': 'Comfortable line length', 'tp-centred': 'Long text is left-aligned', 'tp-headings': 'Heading levels look like their level', 'tp-caps': 'Small capitals are spaced',
};
