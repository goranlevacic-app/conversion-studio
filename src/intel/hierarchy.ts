// Visual hierarchy, predicted from the rendered page: how prominent each element is, which tier it falls
// in (primary, secondary, tertiary), the likely order of attention, and where the hierarchy works against
// the page (competing actions, a main action that's easy to miss, no clear focal point, decoration that
// outweighs the message, too much competing in the first screen).
//
// Everything here is a PREDICTION from visual properties (size, weight, contrast, colour, isolation,
// position and element kind), not eye tracking. The inputs are measured; the model that combines them is a
// documented weighting (MODEL below), so every number can be traced to its factors.

export type Kind = 'heading' | 'text' | 'cta' | 'link' | 'input' | 'image' | 'media' | 'icon';
export interface Factors { size: number; weight: number; contrast: number; colour: number; isolation: number; position: number; kind: number }
export interface HElement {
  /** data-cs-id of the element in the rendered copy. */
  el: string; kind: Kind; label: string;
  box: { x: number; y: number; w: number; h: number };
  aboveFold: boolean;
  /** Measured inputs. */
  measured: { fontSize?: number; fontWeight?: number; contrast?: number; area: number; gap: number; filled?: boolean; chars?: number };
  /** Each factor 0–1, as the model uses it. */
  factors: Factors;
  /** Predicted prominence, 0–100 relative to the most prominent element on the page. */
  prominence: number;
  tier: 1 | 2 | 3;
  /** Position in the predicted order of attention (1 = first), for the first elements only. */
  order?: number;
}
export interface Flag {
  id: 'hi-competing' | 'hi-cta-missed' | 'hi-flat' | 'hi-decor' | 'hi-headline' | 'hi-density';
  severity: 'major' | 'minor';
  title: string; evidence: string; why: string; fix: string; alternatives: string[];
  els: string[];
}
export interface Hierarchy {
  elements: HElement[];
  /** Data-cs-ids in predicted order of attention. */
  order: string[];
  flags: Flag[];
  /** Checks that ran and found nothing, so they count as passed. */
  passed: Flag['id'][];
  viewport: { w: number; h: number }; page: { w: number; h: number };
  model: typeof MODEL;
}

/** What each hierarchy check looks for, as shown when it passes. */
export const CHECK_TITLE: Record<Flag['id'], string> = { 'hi-competing': 'One action leads in the first screen', 'hi-cta-missed': 'The main action is prominent and early', 'hi-flat': 'One clear focal point in the first screen', 'hi-decor': 'The message, not decoration, leads', 'hi-headline': 'The headline stands out', 'hi-density': 'A manageable number of prominent elements in the first screen' };
/** The weighting of the prediction (sums to 1), and the tier thresholds. Changing these changes every prediction. */
export const MODEL = {
  version: 1,
  weights: { size: 0.4, weight: 0.1, contrast: 0.16, colour: 0.1, isolation: 0.06, position: 0.1, kind: 0.08 },
  /** Share of the top prominence an element needs for each tier. */
  tiers: { primary: 0.78, secondary: 0.55 },
  maxPrimary: 5, maxSecondary: 16,
  /** Attention order: how many elements are numbered, and how many of them can come from the first screen. */
  order: { count: 12, firstScreen: 8 },
} as const;
export const FACTOR_LABEL: Record<keyof Factors, string> = { size: 'Size', weight: 'Type weight', contrast: 'Contrast', colour: 'Colour stands out', isolation: 'Space around it', position: 'Position', kind: 'Element kind' };
const KIND_WEIGHT: Record<Kind, number> = { cta: 1, heading: 0.8, input: 0.6, image: 0.55, media: 0.6, link: 0.35, text: 0.3, icon: 0.2 };

// ---------------------------------------------------------------- colour helpers
export type RGB = [number, number, number, number];
export function parseRgb(s: string): RGB | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(s);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [+m[1], +m[2], +m[3], a];
}
const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrastRatio = (a: RGB, b: RGB) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const blend = (top: RGB, under: RGB): RGB => [top[0] * top[3] + under[0] * (1 - top[3]), top[1] * top[3] + under[1] * (1 - top[3]), top[2] * top[3] + under[2] * (1 - top[3]), 1];
export function hsl(c: RGB): [number, number, number] {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

// ---------------------------------------------------------------- reading the page
const BLOCK_TEXT = /^(P|H[1-6]|LI|TD|TH|DT|DD|BLOCKQUOTE|FIGCAPTION|LABEL|LEGEND|CAPTION|SUMMARY|SPAN|DIV|A|BUTTON|STRONG|EM|B|SMALL)$/;
const visible = (cs: CSSStyleDeclaration) => cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05;

/** An element's fill: its background colour, or a single-colour gradient (how Figma fills are drawn). */
export function fillOf(cs: CSSStyleDeclaration): RGB | null {
  const c = parseRgb(cs.backgroundColor);
  if (c && c[3] > 0) return c;
  const m = /^linear-gradient\((rgba?\([^)]*\)),\s*(rgba?\([^)]*\))\)/.exec(cs.backgroundImage.trim());
  if (m && m[1].replace(/\s/g, '') === m[2].replace(/\s/g, '')) return parseRgb(m[1]);
  return c;
}
/** The colour behind an element: the first ancestor background that isn't transparent (white if none). */
export function backdrop(el: Element, win: Window): RGB {
  const stack: RGB[] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const c = fillOf(win.getComputedStyle(e));
    if (c && c[3] > 0) { stack.push(c); if (c[3] >= 0.99) break; }
  }
  return stack.reduceRight<RGB>((under, top) => blend(top, under), [255, 255, 255, 1]);
}
export const ownText = (el: Element) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim();
const looksLikeButton = (el: HTMLElement, cs: CSSStyleDeclaration, win: Window) => {
  // Disclosures (menus, accordions, FAQ questions) open content rather than act; long labels are cards or questions.
  if (el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup') || el.closest('summary') || (el.textContent ?? '').trim().length > 40) return false;
  if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || (el.tagName === 'INPUT' && /^(submit|button)$/i.test((el as HTMLInputElement).type))) return true;
  // Buttons drawn without button markup (common on real sites, and every Figma frame): a short label in a filled or
  // outlined box of button proportions, or a Figma layer named as a button.
  if (el.tagName !== 'A') {
    const r = el.getBoundingClientRect(), text = (el.textContent ?? '').trim();
    // Under 28px tall, a filled box with a few words is usually a badge or tag, not an action.
    if (!text || text.length > 40 || r.height < 28 || r.height > 96 || r.width < 40 || r.width > 960 || el.querySelectorAll('img,input,p,h1,h2,h3,li,td').length > 0 || el.querySelectorAll('svg').length > 4 || el.closest('td,th,table')) return false;
    if (/button|\bbtn|\bcta\b/i.test(el.getAttribute('data-name') ?? '')) return true;
    // On a live page an action without button markup still shows a pointer; Figma frames (data-type) have no cursor.
    if (!el.hasAttribute('data-type') && cs.cursor !== 'pointer') return false;
    if (el.querySelectorAll('.cs-t,p,span,div').length > 8) return false;
    // Without button markup or a button name, only a filled box counts: outlined boxes are as often table cells or cards.
    const bg = fillOf(cs), behind = el.parentElement ? backdrop(el.parentElement, win) : [255, 255, 255, 1] as RGB;
    return !!bg && bg[3] > 0.5 && contrastRatio(blend(bg, behind), behind) > 1.6 && (parseFloat(cs.borderTopLeftRadius) > 0 || hsl(bg)[1] > 0.3);
  }
  const bg = fillOf(cs), behind = el.parentElement ? backdrop(el.parentElement, win) : [255, 255, 255, 1] as RGB;
  const filled = !!bg && bg[3] > 0.5 && contrastRatio(blend(bg, behind), behind) > 1.25;
  // Strokes can be a border, an outline (Figma frames) or an inset shadow.
  const bordered = (parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== 'none') || (parseFloat(cs.outlineWidth) >= 1 && cs.outlineStyle !== 'none') || /inset/.test(cs.boxShadow);
  return (filled || bordered) && (el.tagName !== 'A' || parseFloat(cs.paddingLeft) >= 8);
};

/** Not hidden by an ancestor (opacity, visibility), not clipped to nothing (visually-hidden text, skip links),
 *  and mostly inside any ancestor that clips its content (closed drawers and carousels off to the side). */
export function reallyVisible(el: HTMLElement, r: DOMRect, win: Window): boolean {
  const cv = (el as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
  if (cv && !cv.call(el, { opacityProperty: true, visibilityProperty: true })) return false;
  for (let a: HTMLElement | null = el; a && a.tagName !== 'BODY'; a = a.parentElement) {
    const cs = win.getComputedStyle(a);
    if (/rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(cs.clip) || /inset\(50%/.test(cs.clipPath)) return false;
    // Only clipping containers: a scrolling one (auto, scroll) shows its content when scrolled.
    if (a !== el && /hidden|clip/.test(cs.overflow)) {
      const p = a.getBoundingClientRect();
      const iw = Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left)), ih = Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top));
      if (iw * ih < 0.3 * r.width * r.height) return false;
    }
  }
  return true;
}

/** The elements that carry the page, measured. */
export function collect(doc: Document, win: Window): Omit<HElement, 'factors' | 'prominence' | 'tier'>[] {
  const fold = win.innerHeight, sx = win.scrollX, sy = win.scrollY;
  const out: Omit<HElement, 'factors' | 'prominence' | 'tier'>[] = [];
  const taken = new Set<Element>();
  const bodySize = parseFloat(win.getComputedStyle(doc.body).fontSize) || 16;
  const all = Array.from(doc.body.querySelectorAll<HTMLElement>('[data-cs-id]'));
  const pageW = doc.documentElement.scrollWidth;
  for (const el of all) {
    if ([...taken].some((t) => t.contains(el))) continue;
    const cs = win.getComputedStyle(el);
    if (!visible(cs)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const box = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
    if (box.x + box.w <= 0 || box.x >= pageW || box.y + box.h <= 0) continue;
    const tag = el.tagName;
    let kind: Kind | null = null, label = '';
    if (looksLikeButton(el, cs, win)) { kind = 'cta'; label = (el.innerText || el.getAttribute('aria-label') || (el as HTMLInputElement).value || '').trim(); }
    else if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) { kind = 'input'; label = (el as HTMLInputElement).placeholder || el.getAttribute('aria-label') || el.getAttribute('name') || tag.toLowerCase(); }
    else if (tag === 'IMG' || tag === 'PICTURE' || (tag.toLowerCase() === 'svg' && r.width * r.height >= 48 * 48)) { kind = r.width * r.height < 48 * 48 ? 'icon' : 'image'; label = el.getAttribute('alt') || el.getAttribute('aria-label') || (tag === 'IMG' ? 'Image' : 'Graphic'); }
    else if (tag === 'VIDEO' || tag === 'IFRAME' || tag === 'CANVAS') { kind = 'media'; label = tag === 'VIDEO' ? 'Video' : tag === 'IFRAME' ? 'Embedded content' : 'Canvas'; }
    else if (tag.toLowerCase() === 'svg') { kind = 'icon'; label = el.getAttribute('aria-label') || 'Icon'; }
    else if (/url\(/.test(cs.backgroundImage) && r.width * r.height >= 160 * 120 && !ownText(el)) { kind = 'image'; label = el.getAttribute('aria-label') || el.getAttribute('data-name') || 'Background image'; }
    else if (BLOCK_TEXT.test(tag) || el.classList.contains('cs-t')) {
      const t = el.classList.contains('cs-t') ? (el.querySelector('.cs-tx')?.textContent ?? '').trim() : ownText(el);
      if (!t) continue;
      const fs = parseFloat(cs.fontSize) || bodySize, fw = parseInt(cs.fontWeight, 10) || 400;
      kind = /^H[1-6]$/.test(tag) || (fs >= bodySize * 1.35 && fw >= 600) || fs >= bodySize * 1.8 ? 'heading' : tag === 'A' ? 'link' : 'text';
      label = t.replace(/\s+/g, ' ');
    }
    if (!kind) continue;
    if (!reallyVisible(el, r, win)) continue;
    if (kind === 'cta' || kind === 'input' || kind === 'image' || kind === 'media' || kind === 'icon' || el.classList.contains('cs-t')) taken.add(el);
    const fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight, 10);
    // Contrast: text against what's behind it; a filled button against what's behind the button; images get none.
    let contrast: number | undefined;
    let filled: boolean | undefined;
    if (kind === 'cta') { const bg = fillOf(cs); const behind = el.parentElement ? backdrop(el.parentElement, win) : [255, 255, 255, 1] as RGB; filled = !!bg && bg[3] > 0.5 && contrastRatio(blend(bg, behind), behind) > 1.25; contrast = filled ? contrastRatio(blend(bg!, behind), behind) : contrastRatio(parseRgb(cs.color) ?? [0, 0, 0, 1], behind); }
    else if (kind !== 'image' && kind !== 'media') { const c = parseRgb(cs.color); if (c) contrast = contrastRatio(blend(c, backdrop(el, win)), backdrop(el, win)); }
    out.push({ el: el.getAttribute('data-cs-id')!, kind, label: label.slice(0, 80) || kind, box, aboveFold: box.y < fold, measured: { ...(kind !== 'image' && kind !== 'media' && Number.isFinite(fs) ? { fontSize: fs, fontWeight: fw } : {}), ...(contrast ? { contrast: Math.round(contrast * 100) / 100 } : {}), ...(filled !== undefined ? { filled } : {}), ...(kind === 'heading' || kind === 'text' || kind === 'link' ? { chars: label.length } : {}), area: Math.round(box.w * box.h), gap: 0 } });
  }
  // Space around each element: distance to the nearest other element (edge to edge).
  for (const a of out) {
    let best = 400;
    for (const b of out) {
      if (a === b) continue;
      const dx = Math.max(0, b.box.x - (a.box.x + a.box.w), a.box.x - (b.box.x + b.box.w)), dy = Math.max(0, b.box.y - (a.box.y + a.box.h), a.box.y - (b.box.y + b.box.h));
      const inside = dx === 0 && dy === 0; if (inside) continue;
      best = Math.min(best, Math.hypot(dx, dy));
    }
    a.measured.gap = Math.round(best);
  }
  return out;
}

/** Colours that stand out: saturated, and with a hue that the page's text and buttons rarely use. */
function colourScores(items: ReturnType<typeof collect>, doc: Document, win: Window): Map<string, number> {
  const colourOf = (id: string, kind: Kind) => { const el = doc.querySelector(`[data-cs-id="${id}"]`); if (!el) return null; const cs = win.getComputedStyle(el); return kind === 'cta' ? fillOf(cs) : parseRgb(cs.color); };
  const hues = new Map<number, number>(); let total = 0;
  const cols = new Map<string, RGB | null>();
  for (const it of items) { const c = colourOf(it.el, it.kind); cols.set(it.el, c); if (!c || c[3] < 0.5) continue; const [h, s] = hsl(c); if (s < 0.25) continue; const bucket = Math.round(h / 30) % 12; const w = it.box.w * it.box.h; hues.set(bucket, (hues.get(bucket) ?? 0) + w); total += w; }
  const out = new Map<string, number>();
  for (const it of items) {
    const c = cols.get(it.el); if (!c || c[3] < 0.5) { out.set(it.el, 0); continue; }
    const [h, s, l] = hsl(c); if (s < 0.25 || l < 0.12 || l > 0.92) { out.set(it.el, 0); continue; }
    const share = total ? (hues.get(Math.round(h / 30) % 12) ?? 0) / total : 1;
    out.set(it.el, Math.min(1, s * (1 - 0.6 * Math.min(1, share)) * 1.4));
  }
  return out;
}

/** The prediction: factors, prominence, tiers, attention order, and flags. Needs the rendered page. */
export function analyseHierarchy(doc: Document, win: Window, opts: { intended?: string[] } = {}): Hierarchy {
  const items = collect(doc, win);
  const vw = win.innerWidth, vh = win.innerHeight, pw = doc.documentElement.scrollWidth, ph = doc.documentElement.scrollHeight;
  const bodySize = parseFloat(win.getComputedStyle(doc.body).fontSize) || 16;
  const colour = colourScores(items, doc, win);
  // Size: text by font size, everything else by the side of an equal-area square, on one log scale.
  const sizeOf = (it: (typeof items)[number]) => (it.measured.fontSize && (it.kind === 'heading' || it.kind === 'text' || it.kind === 'link') ? it.measured.fontSize * 1.6 * (1 + 0.15 * Math.log10(Math.max(1, it.measured.chars ?? 1))) : Math.sqrt(it.measured.area) * (it.kind === 'image' || it.kind === 'media' ? 0.32 : 0.55));
  const sizes = items.map((it) => Math.log(Math.max(1, sizeOf(it))));
  const sMin = Math.min(...sizes, Math.log(bodySize)), sMax = Math.max(...sizes, Math.log(bodySize) + 0.1);
  const W = MODEL.weights;
  const scored = items.map((it, i) => {
    const f: Factors = {
      // A power above 1 spreads the top of the range, where the differences that decide the hierarchy are.
      size: ((sizes[i] - sMin) / (sMax - sMin || 1)) ** 1.6,
      weight: it.measured.filled ? 0.75 : it.measured.fontWeight ? Math.min(1, Math.max(0, (it.measured.fontWeight - 300) / 500)) : it.kind === 'cta' ? 0.7 : 0.4,
      // Contrast on a log scale (1:1 → 0, 21:1 → 1); an outlined button shows its contrast only in a thin line and its label.
      contrast: (it.measured.contrast ? Math.log(it.measured.contrast) / Math.log(21) : it.kind === 'image' || it.kind === 'media' ? 0.55 : 0.3) * (it.kind === 'cta' && !it.measured.filled ? 0.6 : 1),
      colour: colour.get(it.el) ?? 0,
      isolation: Math.min(1, it.measured.gap / Math.max(32, Math.sqrt(it.measured.area) * 2)),
      position: Math.max(0, 1 - it.box.y / Math.max(vh * 3, 1)) * (it.box.y < vh ? 1 : 0.7),
      kind: KIND_WEIGHT[it.kind],
    };
    // Space around an element and a colour that stands out draw the eye in proportion to what is there to see:
    // they scale with size, so a small isolated word doesn't outrank a large heading.
    const amp = 0.35 + 0.65 * f.size;
    const p = (Object.keys(W) as (keyof Factors)[]).reduce((n, k) => n + W[k] * f[k] * (k === 'isolation' || k === 'colour' ? amp : 1), 0);
    return { ...it, factors: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Math.round(v * 100) / 100])) as unknown as Factors, raw: p };
  });
  const top = Math.max(...scored.map((s) => s.raw), 1e-6);
  const ranked = scored.map((s) => ({ ...s, prominence: Math.round((s.raw / top) * 100) })).sort((a, b) => b.raw - a.raw);
  let nPrimary = 0, nSecondary = 0;
  const elements: HElement[] = ranked.map(({ raw, ...s }) => {
    const share = raw / top;
    let tier: 1 | 2 | 3 = 3;
    if (share >= MODEL.tiers.primary && nPrimary < MODEL.maxPrimary) { tier = 1; nPrimary++; }
    else if (share >= MODEL.tiers.secondary && nSecondary < MODEL.maxSecondary) { tier = 2; nSecondary++; }
    return { ...s, tier };
  });

  // Order of attention: in the first screen, by prominence (within 5 points counts as a tie, broken top-left
  // first); then, further down, the first- and second-tier elements from top to bottom.
  const pool = elements.filter((e) => e.kind !== 'icon');
  const band = (e: HElement) => Math.round(e.prominence / 5);
  const firstScreen = pool.filter((e) => e.aboveFold).sort((a, b) => band(b) - band(a) || a.box.y - b.box.y || a.box.x - b.box.x).slice(0, MODEL.order.firstScreen);
  const below = pool.filter((e) => !e.aboveFold && e.tier <= 2).sort((a, b) => a.box.y - b.box.y || b.prominence - a.prominence);
  const order: string[] = [...firstScreen, ...below].slice(0, MODEL.order.count).map((e) => e.el);
  order.forEach((id, i) => { const e = elements.find((x) => x.el === id); if (e) e.order = i + 1; });

  // Where the hierarchy works against the page.
  const flags: Flag[] = []; const passed: Flag['id'][] = [];
  const first = elements.filter((e) => e.aboveFold);
  const ctas = first.filter((e) => e.kind === 'cta');
  const mainCta = elements.filter((e) => e.kind === 'cta').sort((a, b) => b.prominence - a.prominence)[0];
  const headline = elements.filter((e) => e.kind === 'heading').sort((a, b) => b.prominence - a.prominence)[0];
  const name = (e: HElement) => `“${e.label}”`;
  // Competing primary actions: two or more different actions in the first screen at almost the same prominence.
  const rivals = ctas.filter((c) => mainCta && c.prominence >= (ctas[0]?.prominence ?? 0) * 0.88 && c.tier <= 2);
  const distinct = [...new Map(rivals.map((r) => [r.label.toLowerCase(), r])).values()];
  if (distinct.length >= 2) flags.push({ id: 'hi-competing', severity: distinct.length >= 3 ? 'major' : 'minor', title: `${distinct.length} actions compete for first place`, evidence: `${distinct.slice(0, 4).map((r) => `${name(r)} (prominence ${r.prominence})`).join(', ')} are within 12% of each other in the first screen.`, why: 'When actions look equally important, people hesitate or pick the one you wanted less.', fix: 'Keep one action filled and prominent; make the others secondary (outlined or text) or move them later.', alternatives: ['Merge the actions into one with a choice on the next step', 'Show the second action only to returning visitors'], els: distinct.map((r) => r.el) });
  else if (ctas.length) passed.push('hi-competing');
  // The main action is easy to miss.
  if (mainCta) {
    const rank = order.indexOf(mainCta.el);
    if (!mainCta.aboveFold || mainCta.tier === 3 || rank === -1) flags.push({ id: 'hi-cta-missed', severity: mainCta.aboveFold ? 'minor' : 'major', title: 'The main action is easy to miss', evidence: `${name(mainCta)} has prominence ${mainCta.prominence} (tier ${mainCta.tier})${mainCta.aboveFold ? '' : ', below the first screen'}${rank >= 0 ? `, ${rank + 1}${['st', 'nd', 'rd'][rank] ?? 'th'} in the predicted order` : ', not in the first 12 of the predicted order'}.`, why: 'An action that isn’t seen early is clicked less, whatever its label says.', fix: 'Raise its contrast or size, give it more space, or move it higher; keep it the only filled button nearby.', alternatives: ['Repeat the action after the first section', 'A sticky action bar on phones'], els: [mainCta.el] });
    else passed.push('hi-cta-missed');
  }
  // No clear focal point.
  const firstTop = first.slice(0, 3);
  if (firstTop.length >= 3 && firstTop[2].prominence >= 92) flags.push({ id: 'hi-flat', severity: 'minor', title: 'No single focal point in the first screen', evidence: `The three most prominent elements score ${firstTop.map((e) => e.prominence).join(', ')}: ${firstTop.map(name).join(', ')}.`, why: 'Without one element clearly first, the eye has nowhere to start and scanning takes longer.', fix: 'Make one element (usually the headline or the main action) clearly larger or stronger than the rest.', alternatives: ['Reduce the size or contrast of the competing elements'], els: firstTop.map((e) => e.el) });
  else if (firstTop.length) passed.push('hi-flat');
  // Decoration outweighs the message.
  const lead = first[0];
  if (lead && (lead.kind === 'image' || lead.kind === 'icon' || lead.kind === 'text') && headline && mainCta && lead.prominence - Math.max(headline.prominence, mainCta.prominence) > 15) flags.push({ id: 'hi-decor', severity: 'minor', title: 'Something other than the message leads', evidence: `${lead.kind === 'text' ? 'Body text' : 'An image'} ${name(lead)} (${lead.prominence}) outranks the headline (${headline.prominence}) and the main action (${mainCta.prominence}).`, why: 'The first thing people see should say what the page offers or what to do.', fix: 'Reduce the leading element’s weight, or strengthen the headline so it leads.', alternatives: ['Put the headline over or beside the image'], els: [lead.el, headline.el] });
  else if (lead) passed.push('hi-decor');
  // The headline doesn't lead.
  if (headline && headline.tier === 3) flags.push({ id: 'hi-headline', severity: 'minor', title: 'The headline doesn’t stand out', evidence: `The most prominent heading, ${name(headline)}, is in the third tier (prominence ${headline.prominence}).`, why: 'The headline is how people decide in a few seconds whether the page is for them.', fix: 'Increase its size or weight, or the contrast with its background.', alternatives: ['Shorten it so it can be set larger'], els: [headline.el] });
  else if (headline) passed.push('hi-headline');
  // Too much competing in the first screen.
  const busy = first.filter((e) => e.tier <= 2);
  if (busy.length > 12) flags.push({ id: 'hi-density', severity: 'minor', title: 'Many elements compete in the first screen', evidence: `${busy.length} elements in the first screen are in the first or second tier.`, why: 'The more things look important at once, the more effort it takes to find the one that is.', fix: 'Demote supporting content (smaller, lighter, less contrast) or move it below the first screen.', alternatives: ['Group related items into one block with one heading'], els: busy.map((e) => e.el).slice(0, 20) });
  else if (first.length) passed.push('hi-density');

  if (opts.intended) void opts.intended;
  return { elements, order, flags, passed, viewport: { w: vw, h: vh }, page: { w: pw, h: ph }, model: MODEL };
}

/** How far the intended order (element ids, most important first) is from the predicted prominence. */
export function compareIntended(h: Hierarchy, intended: string[]): { rho: number | null; rows: { el: string; label: string; intended: number; predicted: number; diff: number }[] } {
  const byId = new Map(h.elements.map((e) => [e.el, e]));
  const ids = intended.filter((id) => byId.has(id));
  // Predicted rank among the chosen elements, by prominence.
  const pred = [...ids].sort((a, b) => byId.get(b)!.prominence - byId.get(a)!.prominence);
  const rows = ids.map((id, i) => ({ el: id, label: byId.get(id)!.label, intended: i + 1, predicted: pred.indexOf(id) + 1, diff: pred.indexOf(id) - i }));
  const n = rows.length;
  const rho = n >= 3 ? Math.round((1 - (6 * rows.reduce((s, r) => s + r.diff * r.diff, 0)) / (n * (n * n - 1))) * 100) / 100 : null;
  return { rho, rows };
}
