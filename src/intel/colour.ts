// Colour, measured on the rendered page: every colour used for text, fills and borders, grouped into the
// colours a person would see as one (ΔE < 6), how much of the page each one covers, and the role each plays,
// derived from how it is used (the colour of the main actions is the primary; greys are neutrals). From
// these come a colour distribution map and a token set that keeps the brand's colours and only merges
// near-identical shades.
//
// Usage, area, contrast and hover rules are measured. Roles are derived from usage and say how; semantic
// roles (danger, success, warning) are judged from hue and are marked so. Harmony is described, not scored.
import { backdrop as backdropOf, blend, contrastRatio, fillOf, hsl, ownText, parseRgb, type Hierarchy, type RGB } from './hierarchy';
import { deltaE, parseColor } from '../system/analyze';

export type Role = 'primary' | 'secondary' | 'accent' | 'neutral' | 'danger' | 'success' | 'warning';
export interface ColourGroup {
  id: number; hex: string; rgb: [number, number, number]; members: { hex: string; uses: number }[];
  /** Share of the painted page area (images left out) with this as the visible background. */
  area: number; text: number; border: number; ctaFills: number; links: number;
  role: Role; roleWhy: string; judged: boolean;
}
export interface KFlag {
  id: 'cl-cta' | 'cl-cta-contrast' | 'cl-accent' | 'cl-links' | 'cl-palette' | 'cl-near' | 'cl-states';
  severity: 'major' | 'minor'; measured: boolean;
  title: string; evidence: string; why: string; fix: string; alternatives: string[]; validate: string; els: string[];
}
export interface ColourMap { cols: number; rows: number; cell: number; data: Int16Array | number[] }
export interface Colour {
  groups: ColourGroup[]; map: ColourMap; imageShare: number;
  harmony: { kind: string; hues: number[] } | null;
  states: { ctas: number; hover: number; focus: number; unreadable: number } | null;
  flags: KFlag[]; passed: KFlag['id'][];
  notEvaluated: string[];
}

export const COLOUR_LIMITS = {
  /** Colours closer than this (CIE76 ΔE) read as the same colour. */
  same: 6,
  /** Chroma (max − min channel, 0–1) below which a colour is a neutral: greys, off-whites, beiges, near-blacks. */
  neutral: 0.1,
  /** Saturated colours (outside primary and semantic) above which a palette is busy. */
  palette: 5,
  /** Share of the page (images left out) that saturated colours may cover before they stop standing out. */
  accentArea: 0.3,
  /** Non-interactive elements filled with the main action colour, at least as large as the action, that blur it. */
  ctaLookalikes: 2,
  /** Non-text contrast (WCAG 1.4.11) for a button against what is behind it, and for links against text (1.4.1). */
  nonText: 3,
} as const;

/** How far a colour is from grey: the spread of its channels (0 for greys, 1 for pure red). Unlike HSL saturation,
 *  pale and very dark tints of a hue stay near 0. */
export const chromaOf = (c: RGB | [number, number, number]) => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255;
const hex = (c: RGB | [number, number, number]) => '#' + [c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const asRgb = (c: RGB | [number, number, number]) => ({ r: c[0], g: c[1], b: c[2], a: 1 });
const dE = (a: RGB | [number, number, number], b: RGB | [number, number, number]) => deltaE(asRgb(a), asRgb(b));

/** Does a stylesheet rule with this pseudo-class apply to the element? Rules in cross-origin sheets can't be read. */
export function hasStateRule(doc: Document, el: Element, pseudo: RegExp): boolean {
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList; try { rules = sheet.cssRules; } catch { continue; }
    const walk = (list: CSSRuleList): boolean => {
      for (const r of Array.from(list)) {
        if ('cssRules' in r && (r as CSSGroupingRule).cssRules && !(r as CSSStyleRule).selectorText) { if (walk((r as CSSGroupingRule).cssRules)) return true; continue; }
        const sel = (r as CSSStyleRule).selectorText; if (!sel || !pseudo.test(sel)) continue;
        for (const part of sel.split(',')) {
          if (!pseudo.test(part)) continue;
          const base = part.replace(/:(hover|focus-visible|focus-within|focus|active)\b/g, '').trim() || '*';
          try { if (el.matches(base) || el.closest(base) === el) return true; } catch { /* unsupported selector */ }
        }
      }
      return false;
    };
    if (walk(rules)) return true;
  }
  return false;
}

export function analyseColour(doc: Document, win: Window, h: Hierarchy): Colour {
  const sx = win.scrollX, sy = win.scrollY;
  const pageW = Math.max(1, doc.documentElement.scrollWidth), pageH = Math.max(1, doc.documentElement.scrollHeight);
  const cell = Math.max(8, Math.ceil(Math.sqrt((pageW * pageH) / 60000)));
  const cols = Math.ceil(pageW / cell), rows = Math.ceil(pageH / cell);
  // Colours as they are seen: index into `seen`; -1 is an image.
  const seen: [number, number, number][] = []; const uses: { area: number; text: number; border: number; ctaFills: number; links: number }[] = [];
  const idx = (c: RGB) => { const k = [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as [number, number, number]; let i = seen.findIndex((s) => s[0] === k[0] && s[1] === k[1] && s[2] === k[2]); if (i < 0) { i = seen.push(k) - 1; uses.push({ area: 0, text: 0, border: 0, ctaFills: 0, links: 0 }); } return i; };
  const memo = new Map<Element, RGB>();
  const backdrop = (el: Element): RGB => { let v = memo.get(el); if (!v) { v = backdropOf(el, win); memo.set(el, v); } return v; };
  const pageBg = backdrop(doc.body);
  /** What is behind an element: the backdrop of the first ancestor that extends past it (wrappers of the same size
   *  carry the element's own fill, as Figma frames do). */
  const behindOf = (el: Element): RGB => {
    const r = el.getBoundingClientRect(); let a = el.parentElement;
    const own = fillOf(win.getComputedStyle(el));
    while (a && a !== doc.body) {
      const p = a.getBoundingClientRect();
      // Past the element, and not a larger box in the element's own colour (a button nested in a button frame).
      if ((p.left < r.left - 4 || p.right > r.right + 4 || p.top < r.top - 4 || p.bottom > r.bottom + 4) && !(own && own[3] > 0.5 && dE(backdrop(a), own) < 2)) break;
      a = a.parentElement;
    }
    return a ? backdrop(a) : pageBg;
  };
  const grid = new Int16Array(cols * rows).fill(idx(pageBg));
  const paint = (x: number, y: number, w: number, hh: number, v: number) => {
    const c0 = Math.max(0, Math.floor(x / cell)), c1 = Math.min(cols, Math.ceil((x + w) / cell)), r0 = Math.max(0, Math.floor(y / cell)), r1 = Math.min(rows, Math.ceil((y + hh) / cell));
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) grid[r * cols + c] = v;
  };
  const ctaIds = new Set(h.elements.filter((e) => e.kind === 'cta').map((e) => e.el));
  const textEls: { el: Element; c: RGB; chars: number; link: boolean }[] = [];
  // Document order approximates painting order; later (inner) elements paint over their ancestors.
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('*'))) {
    if (el.closest('#cs-intel,script,style,noscript,template')) continue;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const box = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
    if (box.x + box.w <= 0 || box.x >= pageW || box.y + box.h <= 0) continue;
    const tag = el.tagName;
    if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'PICTURE' || (tag.toLowerCase() === 'svg' && box.w * box.h >= 48 * 48) || (/url\(/.test(cs.backgroundImage) && box.w * box.h >= 48 * 48)) { paint(box.x, box.y, box.w, box.h, -1); continue; }
    const fill = fillOf(cs);
    if (fill && fill[3] > 0.5) {
      const under = el.parentElement ? backdrop(el.parentElement) : pageBg;
      const i = idx(blend(fill, under));
      paint(box.x, box.y, box.w, box.h, i);
      const id = el.getAttribute('data-cs-id'); if (id && ctaIds.has(id)) uses[i].ctaFills++;
    }
    const bw = parseFloat(cs.borderTopWidth) || 0;
    if (bw >= 1 && cs.borderTopStyle !== 'none') { const bc = parseRgb(cs.borderTopColor); if (bc && bc[3] > 0.3) { const i = idx(blend(bc, backdrop(el))); uses[i].border += (box.w + box.h) * 2 * bw; } }
    const t = ownText(el);
    if (t) { const c = parseRgb(cs.color); if (c && c[3] > 0.3) textEls.push({ el, c: blend(c, backdrop(el)), chars: t.length, link: !!el.closest('a') }); }
  }
  for (const t of textEls) { const i = idx(t.c); uses[i].text += t.chars; if (t.link) uses[i].links += t.chars; }
  const counts = new Map<number, number>(); let painted = 0, images = 0;
  for (const v of grid) { if (v < 0) { images++; continue; } counts.set(v, (counts.get(v) ?? 0) + 1); painted++; }
  for (const [i, n] of counts) uses[i].area = n / Math.max(1, painted);

  // Group colours people would see as one, most used first.
  const totalText = textEls.reduce((a, t) => a + t.chars, 0) || 1;
  const weight = (i: number) => uses[i].area * 4 + uses[i].text / totalText + uses[i].border / (pageW * 20) + uses[i].ctaFills;
  const order = seen.map((_, i) => i).sort((a, b) => weight(b) - weight(a));
  const groupOf = new Map<number, number>(); const raw: { lead: number; members: number[] }[] = [];
  for (const i of order) {
    if (weight(i) <= 0) continue;
    const g = raw.findIndex((x) => dE(seen[x.lead], seen[i]) < COLOUR_LIMITS.same);
    if (g >= 0) { raw[g].members.push(i); groupOf.set(i, g); } else { groupOf.set(i, raw.length); raw.push({ lead: i, members: [i] }); }
  }
  const groups: ColourGroup[] = raw.map((g, id) => {
    const s = (k: keyof (typeof uses)[number]) => g.members.reduce((a, i) => a + uses[i][k], 0);
    return { id, hex: hex(seen[g.lead]), rgb: seen[g.lead], members: g.members.map((i) => ({ hex: hex(seen[i]), uses: Math.round(weight(i) * 1000) })), area: Math.round(s('area') * 1000) / 1000, text: Math.round(s('text') / totalText * 1000) / 1000, border: s('border'), ctaFills: s('ctaFills'), links: Math.round(s('links') / totalText * 1000) / 1000, role: 'neutral', roleWhy: '', judged: false };
  });

  // Roles, from how each colour is used.
  const sat = (g: ColourGroup) => chromaOf(g.rgb) >= COLOUR_LIMITS.neutral;
  const chroma = groups.filter(sat);
  for (const g of groups) if (!sat(g)) { g.role = 'neutral'; g.roleWhy = 'little colour: a grey, black, white or tint'; }
  const primary = [...chroma].sort((a, b) => b.ctaFills - a.ctaFills || b.links - a.links || b.area - a.area)[0];
  if (primary) { primary.role = 'primary'; primary.roleWhy = primary.ctaFills ? `fills ${primary.ctaFills} of the ${ctaIds.size} buttons` : primary.links ? 'the link colour' : 'the most used saturated colour'; }
  const rest = chroma.filter((g) => g !== primary);
  for (const g of rest) {
    const [hue] = hsl([...g.rgb, 1]); const small = g.area < 0.01 && g.ctaFills === 0;
    const sem: Role | null = !small ? null : hue >= 345 || hue < 15 ? 'danger' : hue >= 90 && hue < 160 ? 'success' : hue >= 35 && hue < 60 ? 'warning' : null;
    if (sem) { g.role = sem; g.judged = true; g.roleWhy = `${sem === 'danger' ? 'red' : sem === 'success' ? 'green' : 'amber'} and used sparingly (judged from hue; check it marks ${sem === 'danger' ? 'errors or destructive actions' : sem === 'success' ? 'success' : 'warnings'})`; }
  }
  const secondary = rest.filter((g) => g.role === 'neutral' && sat(g)).sort((a, b) => b.area + b.text - (a.area + a.text))[0];
  if (secondary) { secondary.role = 'secondary'; secondary.roleWhy = 'the saturated colour covering the most of the page after the primary'; }
  for (const g of rest) if (g.role === 'neutral' && sat(g)) { g.role = 'accent'; g.roleWhy = 'another saturated colour, used less'; }

  // Harmony: how the hues of the brand colours relate (described, not scored).
  const brand = chroma.filter((g) => g.role === 'primary' || g.role === 'secondary' || g.role === 'accent').slice(0, 4);
  let harmony: Colour['harmony'] = null;
  if (brand.length >= 2) {
    const hues = brand.map((g) => Math.round(hsl([...g.rgb, 1])[0]));
    const d = (a: number, b: number) => { const x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; };
    const ds = hues.slice(1).map((x) => d(hues[0], x));
    const kind = ds.every((x) => x <= 40) ? 'analogous (neighbouring hues)' : ds.some((x) => x >= 150) && brand.length === 2 ? 'complementary (opposite hues)' : ds.length >= 2 && ds.every((x) => Math.abs(x - 120) <= 25) ? 'triadic (evenly spaced hues)' : ds.some((x) => x >= 150) ? 'split complementary' : 'mixed';
    harmony = { kind, hues };
  }

  const flags: KFlag[] = [], passed: KFlag['id'][] = [];
  const els = (pred: (el: HTMLElement) => boolean, limit = 30) => Array.from(doc.body.querySelectorAll<HTMLElement>('[data-cs-id]')).filter(pred).slice(0, limit).map((e) => e.getAttribute('data-cs-id')!);
  // Cookie and consent banners are not the page's own actions.
  const CONSENT = /cookie|consent|gdpr|privacy|onetrust|didomi|usercentrics/i;
  const inConsent = (id: string) => { for (let a = doc.querySelector(`[data-cs-id="${id}"]`); a && a !== doc.body; a = a.parentElement) if (CONSENT.test(`${a.id} ${a.getAttribute('class') ?? ''} ${a.getAttribute('aria-label') ?? ''}`)) return true; return false; };
  const ctas = h.elements.filter((e) => e.kind === 'cta' && e.measured.filled && !inConsent(e.el));
  const main = ctas.sort((a, b) => b.prominence - a.prominence)[0];
  // ---- the main action's colour is also used on things that aren't actions
  if (main && primary) {
    // The button's own box: the element if it is filled, else the nearest filled ancestor of about its size
    // (the action can be the label inside a drawn button).
    let mainEl = doc.querySelector<HTMLElement>(`[data-cs-id="${main.el}"]`);
    const area0 = main.box.w * main.box.h;
    while (mainEl && !((fillOf(win.getComputedStyle(mainEl)) ?? [0, 0, 0, 0])[3] > 0.5)) { const p = mainEl.parentElement; if (!p || p === doc.body) { mainEl = null; break; } const r = p.getBoundingClientRect(); if (r.width * r.height > area0 * 4) { mainEl = null; break; } mainEl = p; }
    const mainFill = mainEl ? fillOf(win.getComputedStyle(mainEl)) : null;
    if (mainEl && mainFill && mainFill[3] > 0.5) {
      const saturatedAction = chromaOf(mainFill) >= COLOUR_LIMITS.neutral;
      const target = blend(mainFill, behindOf(mainEl!));
      const ctaEls = [...ctaIds].map((id) => doc.querySelector(`[data-cs-id="${id}"]`)).filter((x): x is Element => !!x);
      const look = !saturatedAction ? [] : els((el) => {
        const f = fillOf(win.getComputedStyle(el)); if (!f || f[3] < 0.5) return false;
        const r = el.getBoundingClientRect(); if (r.width * r.height < area0 * 0.8 || r.width * r.height > win.innerWidth * win.innerHeight * 0.5) return false;
        if (ctaIds.has(el.getAttribute('data-cs-id')!) || el.contains(mainEl!) || mainEl!.contains(el) || ctaEls.some((c) => el.contains(c) || c.contains(el)) || el.closest('a,button,[role=button]') || el.querySelector('a,button,[role=button]')) return false;

        return dE(blend(f, behindOf(el)), target) < COLOUR_LIMITS.same;
      });
      // Only a saturated action colour can be “reserved”: white and black buttons share their colour with every surface.
      if (saturatedAction && look.length >= COLOUR_LIMITS.ctaLookalikes) flags.push({ id: 'cl-cta', severity: look.length >= 5 ? 'major' : 'minor', measured: true, title: 'The main action’s colour is also used on things that aren’t actions', evidence: `“${main.label.slice(0, 30)}” is filled ${hex(target)}; ${look.length} non-interactive blocks at least as large use the same colour.`, why: 'An action stands out when its colour is reserved for actions; shared with banners or cards, it stops signalling “click here”.', fix: `Keep ${hex(target)} for actions; give the other blocks a tint of it or a neutral.`, alternatives: ['Keep the colour on the blocks, but give actions a distinct shape and contrast'], validate: 'Measured: non-interactive blocks in the action colour after the change; then an A/B test of clicks on the main action.', els: look });
      else if (saturatedAction) passed.push('cl-cta');
      // ---- contrast of the main action against what's behind it
      const behind = behindOf(mainEl!), cr = contrastRatio(target, behind);
      if (cr < COLOUR_LIMITS.nonText) flags.push({ id: 'cl-cta-contrast', severity: 'major', measured: true, title: 'The main action barely stands out from its background', evidence: `“${main.label.slice(0, 30)}” (${hex(target)}) on ${hex(behind)}: ${Math.round(cr * 100) / 100}:1; WCAG 1.4.11 asks 3:1 for the boundary of a control.`, why: 'A button that blends into its background is found later, or not at all, and people with low vision may not see it.', fix: 'Darken or lighten the fill (within the brand hue) until it reaches 3:1, or add a contrasting border.', alternatives: ['Change the background behind the button instead'], validate: 'Measured: the contrast ratio after the change.', els: [main.el] });
      else passed.push('cl-cta-contrast');
    }
  }
  // ---- saturated colour everywhere
  const satArea = chroma.reduce((a, g) => a + g.area, 0);
  if (satArea > COLOUR_LIMITS.accentArea) flags.push({ id: 'cl-accent', severity: 'minor', measured: false, title: 'Saturated colour covers much of the page', evidence: `Brand and accent colours fill ${Math.round(satArea * 100)}% of the page (images left out): ${chroma.filter((g) => g.area >= 0.02).map((g) => `${g.hex} ${Math.round(g.area * 100)}%`).join(', ')}. Judged busy above ${COLOUR_LIMITS.accentArea * 100}%.`, why: 'Colour draws attention only by contrast with calmer surroundings; when much of the page is saturated, nothing in particular stands out.', fix: 'Use neutrals for large surfaces and keep saturated colour for actions, key highlights and small accents (roughly 60/30/10).', alternatives: ['Tints of the brand colour for large sections'], validate: 'Measured: the share of saturated colour after the change.', els: [] });
  else if (chroma.length) passed.push('cl-accent');
  // ---- links in running text: told apart by more than colour?
  const inText = Array.from(doc.body.querySelectorAll<HTMLAnchorElement>('p a[href], li a[href]')).filter((a) => { const p = a.parentElement!; return (ownText(p).length > 30) && !a.closest('nav,header,footer'); });
  const weak = inText.filter((a) => { const cs = win.getComputedStyle(a), pcs = win.getComputedStyle(a.parentElement!); if (/underline/.test(cs.textDecorationLine) || parseInt(cs.fontWeight, 10) - parseInt(pcs.fontWeight, 10) >= 300) return false; const lc = parseRgb(cs.color), tc = parseRgb(pcs.color); return !!lc && !!tc && contrastRatio(lc, tc) < COLOUR_LIMITS.nonText; });
  if (weak.length) flags.push({ id: 'cl-links', severity: 'minor', measured: true, title: 'Links in text are told apart by colour alone', evidence: `${weak.length} of ${inText.length} links inside paragraphs have no underline and less than 3:1 contrast with the text around them (for example “${(weak[0].textContent ?? '').trim().slice(0, 30)}”).`, why: 'People who don’t see the colour difference can’t find the links (WCAG 1.4.1).', fix: 'Underline links in running text, or make them at least 3:1 against the text colour and add a non-colour cue on hover and focus.', alternatives: ['A heavier weight for links'], validate: 'Measured: links in text without a non-colour cue after the change.', els: weak.map((a) => a.getAttribute('data-cs-id')).filter((x): x is string => !!x).slice(0, 30) });
  else if (inText.length) passed.push('cl-links');
  // ---- palette size
  const brandish = chroma.filter((g) => g.role !== 'danger' && g.role !== 'success' && g.role !== 'warning' && (g.area >= 0.002 || g.text >= 0.005 || g.ctaFills));
  if (brandish.length > COLOUR_LIMITS.palette) flags.push({ id: 'cl-palette', severity: 'minor', measured: false, title: `${brandish.length} distinct saturated colours`, evidence: brandish.slice(0, 8).map((g) => `${g.hex} (${g.role})`).join(', ') + `. Judged busy above ${COLOUR_LIMITS.palette}.`, why: 'Each extra colour competes for attention and weakens what colour means on the page.', fix: `Keep the primary (${primary?.hex ?? '—'}) and one or two accents; map the rest to tints of those or to neutrals.`, alternatives: ['Keep illustrative colours inside illustrations only'], validate: 'Measured: the number of saturated colours after the change.', els: [] });
  else if (chroma.length) passed.push('cl-palette');
  // ---- near-identical shades
  // Shades that are actually used (each at least 5% as much as the main one), not antialiasing or one-offs.
  const near = groups.filter((g) => g.members.some((m, i) => i > 0 && m.uses >= Math.max(1, g.members[0].uses * 0.05) && dE(seen[raw[g.id].members[i]], g.rgb) >= 1.5));
  if (near.length >= 2) flags.push({ id: 'cl-near', severity: 'minor', measured: true, title: `${near.length} colours appear in several near-identical shades`, evidence: near.slice(0, 5).map((g) => `${g.hex}: ${g.members.filter((m, i) => i === 0 || m.uses >= Math.max(1, g.members[0].uses * 0.05)).map((m) => m.hex).join(', ')}`).join('; ') + '.', why: 'Shades a few steps apart look like mistakes and make the colour system hard to keep consistent.', fix: 'Use one value for each (the most used, kept in the tokens below).', alternatives: ['Define the variants on purpose as tints (100–900) and use only those'], validate: 'Measured: shades per colour after the change.', els: [] });
  else passed.push('cl-near');
  // ---- interactive states: do the actions that look alike all have hover styles?
  let states: Colour['states'] = null;
  // Rules in stylesheets from other sites can't be read, so the check only runs when every sheet could be.
  const unreadable = Array.from(doc.styleSheets).filter((sh) => { try { void sh.cssRules; return false; } catch { return true; } }).length;
  const actionEls = h.elements.filter((e) => e.kind === 'cta' && e.tier <= 2 && e.label.trim().length >= 2 && !inConsent(e.el)).map((e) => doc.querySelector(`[data-cs-id="${e.el}"]`)).filter((e): e is Element => !!e);
  if (actionEls.length >= 2 && !unreadable) {
    const hover = actionEls.filter((e) => hasStateRule(doc, e, /:hover/)), focus = actionEls.filter((e) => hasStateRule(doc, e, /:focus/));
    states = { ctas: actionEls.length, hover: hover.length, focus: focus.length, unreadable };
    if (hover.length > 0 && hover.length < actionEls.length) flags.push({ id: 'cl-states', severity: 'minor', measured: true, title: 'Some actions change on hover and others don’t', evidence: `${hover.length} of ${actionEls.length} prominent buttons have a hover style in the page’s stylesheets; ${actionEls.length - hover.length} have none (for example “${(actionEls.find((e) => !hover.includes(e))?.textContent ?? '').trim().slice(0, 30)}”). Styles set by scripts aren’t seen.`, why: 'Consistent feedback tells people what is clickable; an action that doesn’t respond looks broken or disabled.', fix: 'Give every button the same hover and focus treatment (for example a darker fill and a focus ring).', alternatives: ['Shared button component with built-in states'], validate: 'Measured: buttons with hover and focus styles after the change.', els: actionEls.filter((e) => !hover.includes(e)).map((e) => e.getAttribute('data-cs-id')!).slice(0, 30) });
    else if (hover.length === actionEls.length) passed.push('cl-states');
  } else if (actionEls.length >= 2) states = { ctas: actionEls.length, hover: 0, focus: 0, unreadable };

  // Downsample the map to at most 160 columns for drawing.
  const step = Math.max(1, Math.ceil(cols / 160)); const mc = Math.ceil(cols / step), mr = Math.ceil(rows / step);
  const data: number[] = new Array(mc * mr);
  for (let r = 0; r < mr; r++) for (let c = 0; c < mc; c++) { const v = grid[Math.min(rows - 1, r * step) * cols + Math.min(cols - 1, c * step)]; data[r * mc + c] = v < 0 ? -1 : groupOf.get(v) ?? -2; }
  return {
    groups, map: { cols: mc, rows: mr, cell: cell * step, data }, imageShare: Math.round(images / Math.max(1, images + painted) * 1000) / 1000,
    harmony, states, flags, passed,
    notEvaluated: ['Brand consistency across pages: compare pages in Design System.', 'Colours that change on hover or focus are read from stylesheets only; colours set by scripts aren’t seen.'],
  };
}

export const COLOUR_CHECK: Record<KFlag['id'], string> = {
  'cl-cta': 'The action colour is reserved for actions', 'cl-cta-contrast': 'The main action stands out from its background', 'cl-accent': 'Saturated colour is used sparingly',
  'cl-links': 'Links in text have a non-colour cue', 'cl-palette': 'A small palette of saturated colours', 'cl-near': 'One value per colour', 'cl-states': 'Actions respond to hover consistently',
};

// ---------------------------------------------------------------- tokens

export interface ColourToken { name: string; role: Role; value: string; original: string; merges: string[]; area: number; text: number }
/** Tokens from the extracted colours: one per group, named by role, keeping the colour as used (the most used shade). */
export function colourTokens(c: Colour): ColourToken[] {
  const out: ColourToken[] = []; const n: Record<string, number> = {};
  const neutrals = c.groups.filter((g) => g.role === 'neutral').sort((a, b) => hsl([...a.rgb, 1])[2] - hsl([...b.rgb, 1])[2]);
  const ordered = [...c.groups.filter((g) => g.role === 'primary'), ...c.groups.filter((g) => g.role === 'secondary'), ...c.groups.filter((g) => g.role === 'accent'), ...c.groups.filter((g) => g.role === 'danger' || g.role === 'success' || g.role === 'warning'), ...neutrals];
  for (const g of ordered) {
    if (g.area < 0.0005 && g.text < 0.001 && g.ctaFills === 0 && g.border === 0) continue;
    const base = g.role === 'neutral' ? `neutral-${Math.round((1 - hsl([...g.rgb, 1])[2]) * 9) * 100 || 50}` : g.role;
    n[base] = (n[base] ?? 0) + 1;
    const name = n[base] > 1 ? `${base}-${n[base]}` : base;
    out.push({ name, role: g.role, value: g.hex, original: g.hex, merges: g.members.slice(1).map((m) => m.hex), area: g.area, text: g.text });
  }
  return out;
}
export const tokensToJson = (t: ColourToken[]) => JSON.stringify({ color: Object.fromEntries(t.map((x) => [x.name, { $type: 'color', $value: x.value, $description: `${x.role}${x.merges.length ? `; replaces ${x.merges.join(', ')}` : ''}` }])) }, null, 2);
export const tokensToCss = (t: ColourToken[]) => `:root {\n${t.map((x) => `  --color-${x.name}: ${x.value};`).join('\n')}\n}\n`;

export interface ColourUse { id: string; label: string; uses: ('text' | 'background' | 'border')[] }
/**
 * Every element on the page copy that paints with this colour (or one of the near-identical shades merged
 * into it): its own text, its own background, or its border. Elements get a data-cs-id when they have none,
 * so the page overlay can outline them. Measured from computed styles.
 */
export function elementsUsing(d: Document, w: Window, g: Pick<ColourGroup, 'members' | 'hex'>, limit = 300): { list: ColourUse[]; total: number } {
  const targets = [g.hex, ...g.members.map((m) => m.hex)].map((h) => parseColor(h)).filter((x): x is NonNullable<ReturnType<typeof parseColor>> => !!x);
  const same = (css: string) => { const c = parseRgb(css); if (!c || c[3] < 0.3) return false; const p = { r: c[0], g: c[1], b: c[2], a: 1 }; return targets.some((q) => deltaE(p, q) < COLOUR_LIMITS.same); };
  const out: ColourUse[] = []; let total = 0, n = 0;
  // The page background is often painted on <html> or <body>, so they count too.
  for (const el of [d.documentElement, d.body, ...Array.from(d.body.querySelectorAll<HTMLElement>('*'))]) {
    if (el.closest('#cs-intel') || /^(SCRIPT|STYLE|NOSCRIPT|META|LINK|HEAD|TITLE|BR)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = w.getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const uses: ColourUse['uses'] = [];
    const ownText = Array.from(el.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim());
    if (ownText && same(cs.color)) uses.push('text');
    if (same(cs.backgroundColor)) uses.push('background');
    if (parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== 'none' && same(cs.borderTopColor)) uses.push('border');
    if (!uses.length) continue;
    total++;
    if (out.length >= limit) continue;
    let id = el.getAttribute('data-cs-id'); if (!id) { id = `kc-${n++}`; el.setAttribute('data-cs-id', id); }
    const text = (el.getAttribute('aria-label') || (ownText ? el.textContent : '') || '').replace(/\s+/g, ' ').trim();
    out.push({ id, label: text ? `${el.tagName.toLowerCase()} “${text.slice(0, 40)}${text.length > 40 ? '…' : ''}”` : el.tagName.toLowerCase(), uses });
  }
  return { list: out, total };
}
