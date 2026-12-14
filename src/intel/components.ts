// Components, found on the rendered page: buttons, inputs, selects, checkboxes, navigation, tabs, accordions,
// modals, tables, badges, cards, tooltips and notifications. Each instance's visible style is measured
// (fill, text colour, border, corner radius, padding, height, type, shadow) and instances with the same style
// form a variant. From the variants come the findings (near-duplicate variants, too many variants, scattered
// radii, uneven padding, no visible focus, missing names, small targets, needless complexity) and the component
// library of the extracted design system.
//
// Styles, focus changes, names and sizes are measured; focus is tested by focusing each control and comparing
// its computed style before and after. How many variants or radii are too many is judged (COMPONENT_LIMITS).
// Components that only appear after interaction (closed modals, tooltips, menus) aren't seen.
import { backdrop, blend, fillOf, ownText, parseRgb, reallyVisible, type Hierarchy, type RGB } from './hierarchy';
import { hasStateRule } from './colour';
import { deltaE } from '../system/analyze';

export type CType = 'button' | 'input' | 'select' | 'checkbox' | 'navigation' | 'tabs' | 'accordion' | 'modal' | 'table' | 'badge' | 'card' | 'tooltip' | 'notification';
export const TYPE_LABEL: Record<CType, string> = { button: 'Buttons', input: 'Text inputs', select: 'Selects', checkbox: 'Checkboxes, radios and switches', navigation: 'Navigation', tabs: 'Tabs', accordion: 'Accordions', modal: 'Modals and dialogs', table: 'Tables', badge: 'Badges and tags', card: 'Cards', tooltip: 'Tooltips', notification: 'Notifications and alerts' };
/** Types whose instances are styled controls, compared variant by variant. */
const STYLED: CType[] = ['button', 'input', 'select', 'badge', 'card', 'tabs'];
const FOCUSABLE: CType[] = ['button', 'input', 'select', 'checkbox', 'accordion'];

export interface Sig { bg: string | null; fg: string; border: string | null; radius: number; padX: number; padY: number; height: number; fontSize: number; weight: number; shadow: boolean }
export interface Instance {
  el: string; type: CType; label: string; box: { x: number; y: number; w: number; h: number }; sig: Sig;
  nodes: number; depth: number; name: string | null; nameFrom: string; focus: boolean | null; disabled: boolean; small: boolean;
  /** A button drawn as plain text (no fill or border): menu items, toggles, “Read more”. */
  textOnly: boolean; consent: boolean;
}
export interface Variant { id: string; type: CType; sig: Sig; count: number; els: string[]; sample: string; mergeInto: string | null; diff: string | null; hover: boolean | null; focus: boolean | null; disabled: boolean }
export interface PFlag {
  id: 'cp-duplicates' | 'cp-variants' | 'cp-radius' | 'cp-padding' | 'cp-focus' | 'cp-names' | 'cp-targets' | 'cp-complexity';
  severity: 'major' | 'minor'; measured: boolean;
  title: string; evidence: string; why: string; fix: string; alternatives: string[]; validate: string; els: string[];
}
export interface Components {
  instances: Instance[]; variants: Variant[]; counts: Partial<Record<CType, number>>;
  radii: { px: number; uses: number }[]; sheetsReadable: boolean;
  flags: PFlag[]; passed: PFlag['id'][]; notEvaluated: string[];
}

export const COMPONENT_LIMITS = {
  /** Variants (after merging near-duplicates) above which a type has more styles than roles. */
  variants: { button: 6, input: 3, select: 3, badge: 5, card: 6, tabs: 2 } as Partial<Record<CType, number>>,
  /** Distinct corner radii across buttons, inputs, badges and cards (pill and square included). */
  radii: 4,
  /** Two variants are near-duplicates when they differ by no more than these. */
  near: { colour: 6, radius: 3, height: 4, padX: 4, fontSize: 1 },
  /** Same type, height and text size, horizontal padding apart by more than this. */
  padding: 4,
  /** Smallest target for a control (WCAG 2.5.8, AA). */
  target: 24,
  /** Elements inside one button, badge or input above which its markup is needlessly complex. */
  nodes: 25,
} as const;

const hex = (c: RGB) => '#' + [c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const dEhex = (a: string, b: string) => { const p = parseRgb(a), q = parseRgb(b); if (!p || !q) return 99; return deltaE({ r: p[0], g: p[1], b: p[2], a: 1 }, { r: q[0], g: q[1], b: q[2], a: 1 }); };
const fromHex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1];
// parseRgb understands rgb()/rgba(); give it hex by converting.
const hexToRgbCss = (h: string) => { const c = fromHex(h); return `rgb(${c[0]}, ${c[1]}, ${c[2]})`; };
const dE = (a: string, b: string) => dEhex(hexToRgbCss(a), hexToRgbCss(b));

/** The accessible name, roughly as browsers compute it, and where it came from. */
function nameOf(doc: Document, el: HTMLElement): { name: string | null; from: string } {
  const aria = el.getAttribute('aria-label')?.trim(); if (aria) return { name: aria, from: 'aria-label' };
  const by = el.getAttribute('aria-labelledby'); if (by) { const t = by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ').trim(); if (t) return { name: t, from: 'aria-labelledby' }; }
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
    const id = el.id; const lab = (id ? doc.querySelector(`label[for="${CSS.escape(id)}"]`) : null) ?? el.closest('label');
    const t = lab?.textContent?.trim(); if (t) return { name: t, from: 'label' };
    const v = (el as HTMLInputElement).type; if (/submit|button|reset/.test(v)) { const val = (el as HTMLInputElement).value?.trim(); if (val) return { name: val, from: 'value' }; }
    const title = el.getAttribute('title')?.trim(); if (title) return { name: title, from: 'title' };
    const ph = el.getAttribute('placeholder')?.trim(); if (ph) return { name: ph, from: 'placeholder' };
    return { name: null, from: '' };
  }
  const text = (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim(); if (text) return { name: text, from: 'text' };
  const alt = Array.from(el.querySelectorAll('img[alt]')).map((i) => i.getAttribute('alt')!.trim()).filter(Boolean).join(' '); if (alt) return { name: alt, from: 'image alt' };
  const svgT = el.querySelector('svg title')?.textContent?.trim(); if (svgT) return { name: svgT, from: 'svg title' };
  const title = el.getAttribute('title')?.trim(); if (title) return { name: title, from: 'title' };
  return { name: null, from: '' };
}

/** A stroke drawn as an inset shadow (Figma strokes, many CSS kits): its width and colour. */
function insetStroke(cs: CSSStyleDeclaration): { w: number; c: RGB } | null {
  const m = /(rgba?\([^)]*\))\s+0px\s+0px\s+0px\s+([\d.]+)px\s+inset|inset\s+0px\s+0px\s+0px\s+([\d.]+)px\s+(rgba?\([^)]*\))/.exec(cs.boxShadow);
  if (!m) return null; const c = parseRgb(m[1] ?? m[4]); const w = parseFloat(m[2] ?? m[3]);
  return c && c[3] > 0.2 && w >= 1 ? { w, c } : null;
}

const sigBounded = (cs: CSSStyleDeclaration) => { const f = fillOf(cs); return (!!f && f[3] > 0.3) || ((parseFloat(cs.borderTopWidth) || 0) >= 1 && cs.borderTopStyle !== 'none') || insetStroke(cs) !== null; };

/** The style that shows focus; compared before and after focusing. */
const focusStyle = (cs: CSSStyleDeclaration) => [cs.outlineStyle === 'none' ? 'none' : `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, cs.boxShadow, cs.borderTopColor, cs.borderBottomColor, cs.borderTopWidth, cs.backgroundColor, cs.backgroundImage, cs.color, cs.textDecorationLine].join('|');

/** opts.focus: false skips the focus test (it moves keyboard focus), for re-analysing a copy someone is editing. */
export function analyseComponents(doc: Document, win: Window, h: Hierarchy, opts: { focus?: boolean } = {}): Components {
  const sx = win.scrollX, sy = win.scrollY, vw = win.innerWidth;
  const memo = new Map<Element, RGB>(); const bd = (el: Element) => { let v = memo.get(el); if (!v) { v = backdrop(el, win); memo.set(el, v); } return v; };
  const ctaIds = new Set(h.elements.filter((e) => e.kind === 'cta').map((e) => e.el));
  const typed = new Map<HTMLElement, CType>();
  const all = Array.from(doc.body.querySelectorAll<HTMLElement>('*')).filter((el) => !el.closest('#cs-intel,script,style,noscript,template,head'));
  const visible = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 && reallyVisible(el, r, win); };
  const looksBounded = (el: HTMLElement) => { const cs = win.getComputedStyle(el); const f = fillOf(cs); return (!!f && f[3] > 0.3) || ((parseFloat(cs.borderTopWidth) || 0) >= 1 && cs.borderTopStyle !== 'none') || insetStroke(cs) !== null || (cs.outlineStyle !== 'none' && (parseFloat(cs.outlineWidth) || 0) >= 1); };
  // Cookie and consent banners come from a third party; they're listed but not judged as the page's components.
  const CONSENT = /cookie|consent|gdpr|onetrust|didomi|usercentrics|truste/i;
  const inConsent = (el: Element) => { for (let a: Element | null = el; a && a !== doc.body; a = a.parentElement) if (CONSENT.test(`${a.id} ${a.getAttribute('class') ?? ''} ${a.getAttribute('aria-label') ?? ''}`)) return true; return false; };
  // A Figma frame is a picture of a design: it has no names, focus or real hit areas to test.
  const design = !!doc.querySelector('[data-type]');
  const interactive = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=radio],[role=menuitem],[tabindex]:not([tabindex="-1"])';

  // ---- classify, most specific first; an element gets one type
  for (const el of all) {
    const role = el.getAttribute('role'); const tag = el.tagName;
    let t: CType | null = null;
    if (tag === 'DIALOG' || role === 'dialog' || role === 'alertdialog' || el.getAttribute('aria-modal') === 'true') t = 'modal';
    else if (role === 'tooltip') t = 'tooltip';
    else if (role === 'alert' || role === 'status' || (el.getAttribute('aria-live') && ownText(el).length > 3)) t = 'notification';
    else if (role === 'tablist') t = 'tabs';
    else if (tag === 'NAV' || role === 'navigation') t = 'navigation';
    else if ((tag === 'TABLE' && role !== 'presentation' && el.querySelectorAll('tr').length >= 2) || role === 'table' || role === 'grid') t = 'table';
    else if (tag === 'DETAILS' || (tag === 'SUMMARY' && !el.closest('details')) || ((tag === 'BUTTON' || role === 'button') && el.hasAttribute('aria-expanded') && el.hasAttribute('aria-controls') && !el.closest('nav,header,[role=navigation]'))) t = 'accordion';
    else if (tag === 'SELECT' || role === 'combobox' || role === 'listbox') t = 'select';
    else if ((tag === 'INPUT' && /^(checkbox|radio)$/.test((el as HTMLInputElement).type)) || role === 'checkbox' || role === 'switch' || role === 'radio') t = 'checkbox';
    else if ((tag === 'INPUT' && !/^(hidden|submit|button|reset|image|checkbox|radio|range|color|file)$/.test((el as HTMLInputElement).type)) || tag === 'TEXTAREA' || role === 'textbox' || role === 'searchbox') t = 'input';
    else if (tag === 'BUTTON' || role === 'button' || (tag === 'INPUT' && /^(submit|button|reset)$/.test((el as HTMLInputElement).type)) || (ctaIds.has(el.getAttribute('data-cs-id') ?? '') && !el.closest('button,[role=button]') && looksBounded(el))) t = 'button';
    if (t && !visible(el)) continue;
    if (t) typed.set(el, t);
  }
  // Inner parts of a typed control (a span in a button) aren't components of their own.
  for (const [el, t] of [...typed]) if (t === 'button' || t === 'checkbox' || t === 'input') { const outer = el.parentElement?.closest<HTMLElement>('button,[role=button]'); if (outer && typed.has(outer) && outer !== el) typed.delete(el); }

  // ---- badges: small, non-interactive, bounded, a word or two
  for (const el of all) {
    if (typed.has(el) || el.matches(interactive) || el.closest(interactive) || el.querySelector(interactive)) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim(); if (text.length < 1 || text.length > 24 || el.children.length > 2) continue;
    const r = el.getBoundingClientRect(); if (r.height < 14 || r.height > 32 || r.width > 200 || r.width < 12) continue;
    const cs = win.getComputedStyle(el); if (!/inline-block|inline-flex|flex|block|grid/.test(cs.display)) continue;
    const f = fillOf(cs), under = el.parentElement ? bd(el.parentElement) : [255, 255, 255, 1] as RGB;
    const filled = !!f && f[3] > 0.3 && dEhex(`rgb(${blend(f, under).slice(0, 3).join(',')})`, `rgb(${under.slice(0, 3).join(',')})`) > 3;
    const bordered = (parseFloat(cs.borderTopWidth) || 0) >= 1 && cs.borderTopStyle !== 'none';
    if (!(filled || bordered) || (parseFloat(cs.borderTopLeftRadius) || 0) < 2 || !visible(el)) continue;
    // Not a full-width bar, and wider than the text only by padding.
    if (r.width > (text.length * (parseFloat(cs.fontSize) || 14) * 0.75) + 48) continue;
    typed.set(el, 'badge');
  }
  // ---- cards: bounded boxes holding a few pieces of content, usually repeated side by side
  const cardC: HTMLElement[] = [];
  for (const el of all) {
    if (typed.has(el) || /^(A|BUTTON|LABEL|IMG|svg|PICTURE|VIDEO|UL|OL|TABLE|TR|TD|TH|FORM|HEADER|FOOTER|NAV|MAIN|BODY)$/i.test(el.tagName)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 140 || r.height < 100 || r.width > Math.max(vw, 1) * 0.7) continue;
    const cs = win.getComputedStyle(el);
    const f = fillOf(cs), under = el.parentElement ? bd(el.parentElement) : [255, 255, 255, 1] as RGB;
    const filled = !!f && f[3] > 0.5 && dEhex(`rgb(${blend(f, under).slice(0, 3).join(',')})`, `rgb(${under.slice(0, 3).join(',')})`) > 3;
    const bordered = (parseFloat(cs.borderTopWidth) || 0) >= 1 && cs.borderTopStyle !== 'none' && (parseFloat(cs.borderLeftWidth) || 0) >= 1;
    const shadow = cs.boxShadow !== 'none' && !/inset/.test(cs.boxShadow);
    if (!(filled || bordered || shadow)) continue;
    const texts = Array.from(el.querySelectorAll('*')).filter((x) => ownText(x).length > 1).length; if (texts < 2) continue;
    if (!visible(el)) continue;
    cardC.push(el);
  }
  // Keep the outer of two near-identical boxes, and drop containers that hold several cards.
  const area = (el: Element) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const cards = cardC.filter((el) => {
    const inner = cardC.filter((o) => o !== el && el.contains(o));
    if (inner.length >= 2) return false;
    const outer = cardC.find((o) => o !== el && o.contains(el) && area(el) / area(o) > 0.85); if (outer) return false;
    return true;
  }).filter((el) => {
    // Repeated (a sibling-level box of about the same size) or plainly a card (a heading and an image or action).
    const r = el.getBoundingClientRect();
    const twin = cardC.some((o) => o !== el && !o.contains(el) && !el.contains(o) && Math.abs(o.getBoundingClientRect().width - r.width) / r.width < 0.15 && Math.abs(o.getBoundingClientRect().height - r.height) / r.height < 0.5);
    return twin || (!!el.querySelector('h1,h2,h3,h4,h5,h6,[role=heading]') && !!el.querySelector('img,picture,svg,a[href],button'));
  });
  for (const el of cards) typed.set(el, 'card');

  // ---- measure each instance (transitions off, so a focus style that animates in is read at its end state)
  const still = doc.createElement('style'); still.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'; doc.head?.appendChild(still);
  const instances: Instance[] = [];
  const active = doc.activeElement as HTMLElement | null;
  for (const [el0, type] of typed) {
    const el = el0 as HTMLElement;
    let id = el.getAttribute('data-cs-id'); if (!id) { id = `cp${instances.length}`; el.setAttribute('data-cs-id', id); }
    const cs = win.getComputedStyle(el), r = el.getBoundingClientRect();
    const under = el.parentElement ? bd(el.parentElement) : [255, 255, 255, 1] as RGB;
    const f = fillOf(cs); const bgC = f && f[3] > 0.3 ? blend(f, under) : null;
    const bg = bgC && dEhex(`rgb(${bgC.slice(0, 3).join(',')})`, `rgb(${under.slice(0, 3).join(',')})`) > 2 ? hex(bgC) : null;
    const fgC = parseRgb(cs.color); const bw = parseFloat(cs.borderTopWidth) || 0; const bc = parseRgb(cs.borderTopColor);
    const textEl = el.querySelector<HTMLElement>('*:not(svg):not(svg *)') && !ownText(el) ? (Array.from(el.querySelectorAll<HTMLElement>('*')).find((x) => ownText(x)) ?? el) : el;
    const tcs = textEl === el ? cs : win.getComputedStyle(textEl);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const sig: Sig = {
      bg, fg: fgC ? hex(blend(parseRgb(tcs.color) ?? fgC, bgC ?? under)) : '#000000',
      border: bw >= 1 && cs.borderTopStyle !== 'none' && bc && bc[3] > 0.2 ? `${Math.round(bw)}px ${hex(blend(bc, bgC ?? under))}` : (() => { const st = insetStroke(cs) ?? (cs.outlineStyle !== 'none' && (parseFloat(cs.outlineWidth) || 0) >= 1 && parseFloat(cs.outlineOffset) <= 0 ? { w: parseFloat(cs.outlineWidth), c: parseRgb(cs.outlineColor) ?? [0, 0, 0, 1] as RGB } : null); return st ? `${Math.round(st.w)}px ${hex(blend(st.c, bgC ?? under))}` : null; })(),
      radius: radius >= r.height / 2 - 1 && r.height <= 64 ? 999 : Math.round(radius),
      padX: Math.round(((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)) / 2), padY: Math.round(((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) / 2),
      height: Math.round(r.height), fontSize: Math.round((parseFloat(tcs.fontSize) || 16) * 2) / 2, weight: parseInt(tcs.fontWeight, 10) || 400, shadow: cs.boxShadow !== 'none' && !/inset/.test(cs.boxShadow),
    };
    let depth = 0; const walk = (n: Element, d: number) => { depth = Math.max(depth, d); for (const c of Array.from(n.children)) walk(c, d + 1); }; walk(el, 0);
    const nm = nameOf(doc, el);
    // Focus: focus the control and compare its style (and its first child's, for drawn buttons) before and after.
    let focus: boolean | null = null;
    if (opts.focus !== false && !design && FOCUSABLE.includes(type) && !(el as HTMLButtonElement).disabled) {
      const target = (type === 'accordion' && el.tagName === 'DETAILS' ? el.querySelector('summary') : el) as HTMLElement | null;
      if (target && typeof target.focus === 'function') {
        // The control, its first child (drawn buttons) and its parent (:focus-within rings) can each show focus.
        const kid = target.firstElementChild as HTMLElement | null, par = target.parentElement;
        const look = () => focusStyle(win.getComputedStyle(target)) + (kid ? focusStyle(win.getComputedStyle(kid)) : '') + (par ? focusStyle(win.getComputedStyle(par)) : '');
        const before = look();
        target.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        if (doc.activeElement === target) { focus = look() !== before; target.blur(); }
      }
    }
    instances.push({
      el: id, type, label: (nm.name ?? (el.textContent ?? '')).replace(/\s+/g, ' ').trim().slice(0, 50), box: { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height }, sig,
      nodes: el.querySelectorAll('*').length, depth, name: nm.name, nameFrom: nm.from, focus,
      disabled: (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true',
      textOnly: type === 'button' && !sigBounded(cs), consent: inConsent(el),
      small: !design && r.width >= 4 && r.height >= 4 && (type === 'button' || type === 'checkbox' || type === 'select' || type === 'input') && (r.width < COMPONENT_LIMITS.target || r.height < COMPONENT_LIMITS.target) && !el.closest('p,li') && !(type === 'checkbox' && (el.closest('label') || (el.id && doc.querySelector(`label[for="${CSS.escape(el.id)}"]`)))),
    });
  }
  still.remove();
  if (active && typeof active.focus === 'function') active.focus({ preventScroll: true });

  // ---- variants: instances with the same style
  const keyOf = (t: CType, s: Sig) => [t, s.bg ?? '-', s.fg, s.border ?? '-', s.radius, s.fontSize, s.weight, Math.round(s.height / 2) * 2, Math.round(s.padX / 2) * 2, s.shadow ? 's' : ''].join('|');
  const sheetsReadable = Array.from(doc.styleSheets).every((sh) => { try { void sh.cssRules; return true; } catch { return false; } });
  const byKey = new Map<string, Instance[]>();
  for (const i of instances) if (STYLED.includes(i.type) && !i.textOnly && !i.consent) { const k = keyOf(i.type, i.sig); byKey.set(k, [...(byKey.get(k) ?? []), i]); }
  const variants: Variant[] = [...byKey.entries()].map(([, is], n) => {
    const el = doc.querySelector(`[data-cs-id="${is[0].el}"]`);
    const fs = is.filter((i) => i.focus !== null);
    return { id: `${is[0].type}-${n}`, type: is[0].type, sig: is[0].sig, count: is.length, els: is.map((i) => i.el), sample: is.find((i) => i.label)?.label ?? '', mergeInto: null, diff: null,
      hover: sheetsReadable && el ? hasStateRule(doc, el, /:hover/) : null, focus: fs.length ? fs.every((i) => i.focus) : null, disabled: is.some((i) => i.disabled) };
  }).sort((a, b) => a.type.localeCompare(b.type) || b.count - a.count);
  // Near-duplicates merge into the most used variant they are close to.
  const L = COMPONENT_LIMITS.near;
  const close = (a: Sig, b: Sig) => (a.bg === null) === (b.bg === null) && (a.bg === null || dE(a.bg, b.bg!) < L.colour) && dE(a.fg, b.fg) < L.colour && (a.border === null) === (b.border === null)
    && (a.radius === b.radius || (a.radius !== 999 && b.radius !== 999 && Math.abs(a.radius - b.radius) <= L.radius)) && Math.abs(a.height - b.height) <= L.height && Math.abs(a.padX - b.padX) <= L.padX && Math.abs(a.fontSize - b.fontSize) <= L.fontSize;
  const describe = (a: Sig, b: Sig) => {
    const d: string[] = [];
    if (a.bg !== b.bg) d.push(`fill ${a.bg ?? 'none'} vs ${b.bg ?? 'none'}`); if (a.fg !== b.fg) d.push(`text ${a.fg} vs ${b.fg}`); if (a.border !== b.border) d.push(`border ${a.border ?? 'none'} vs ${b.border ?? 'none'}`);
    if (a.radius !== b.radius) d.push(`radius ${a.radius === 999 ? 'pill' : a.radius + 'px'} vs ${b.radius === 999 ? 'pill' : b.radius + 'px'}`); if (Math.abs(a.height - b.height) >= 1) d.push(`height ${a.height} vs ${b.height}px`);
    if (Math.abs(a.padX - b.padX) >= 1) d.push(`padding ${a.padX} vs ${b.padX}px`); if (a.fontSize !== b.fontSize) d.push(`text ${a.fontSize} vs ${b.fontSize}px`); if (a.weight !== b.weight) d.push(`weight ${a.weight} vs ${b.weight}`); if (a.shadow !== b.shadow) d.push(a.shadow ? 'a shadow vs none' : 'no shadow vs a shadow'); if (!d.length) d.push('less than a pixel of size or padding');
    return d.join(', ');
  };
  for (const v of variants) {
    const keeper = variants.find((o) => o !== v && o.type === v.type && o.mergeInto === null && (o.count > v.count || (o.count === v.count && variants.indexOf(o) < variants.indexOf(v))) && close(o.sig, v.sig));
    if (keeper) { v.mergeInto = keeper.id; v.diff = describe(v.sig, keeper.sig); }
  }

  // ---- findings
  const flags: PFlag[] = [], passed: PFlag['id'][] = [];
  const counts: Partial<Record<CType, number>> = {}; for (const i of instances) counts[i.type] = (counts[i.type] ?? 0) + 1;
  const vname = (v: Variant) => `“${v.sample.slice(0, 24) || TYPE_LABEL[v.type].replace(/s$/, '').toLowerCase()}”`;
  const dups = variants.filter((v) => v.mergeInto);
  if (dups.length) flags.push({ id: 'cp-duplicates', severity: 'minor', measured: true, title: `${dups.length} near-duplicate component variant${dups.length === 1 ? '' : 's'}`, evidence: dups.slice(0, 5).map((v) => { const k = variants.find((o) => o.id === v.mergeInto)!; return `${TYPE_LABEL[v.type]}: ${vname(v)} differs from ${vname(k)} only by ${v.diff}`; }).join('; ') + '.', why: 'Variants a few pixels or shades apart aren’t a deliberate choice; they make the interface feel slightly off and double the work of keeping styles in step.', fix: 'Merge each into the more used variant (shown in the component library as “merges into”).', alternatives: ['Keep the difference, but make it large enough to mean something (a real size or emphasis step)'], validate: 'Measured: variants per type after the change.', els: dups.flatMap((v) => v.els).slice(0, 30) });
  else if (variants.length) passed.push('cp-duplicates');
  const over = (Object.entries(COMPONENT_LIMITS.variants) as [CType, number][]).map(([t, lim]) => ({ t, lim, n: variants.filter((v) => v.type === t && !v.mergeInto).length })).filter((x) => x.n > x.lim);
  if (over.length) flags.push({ id: 'cp-variants', severity: 'minor', measured: false, title: 'More component styles than roles', evidence: over.map((x) => `${x.n} ${TYPE_LABEL[x.t].toLowerCase()} styles (judged many above ${x.lim})`).join('; ') + ', after near-duplicates are merged.', why: 'Each style should mean something (primary, secondary, quiet; small, large). More styles than meanings make people work out which one matters.', fix: 'Define the roles (for buttons: primary, secondary, tertiary, destructive; two or three sizes) and map every instance to one.', alternatives: ['Keep page-specific styles, but build them from the same tokens'], validate: 'Measured: styles per type after the change.', els: [] });
  else if (variants.length) passed.push('cp-variants');
  const radiusIn = instances.filter((i) => i.type === 'button' || i.type === 'input' || i.type === 'select' || i.type === 'badge' || i.type === 'card');
  const rmap = new Map<number, number>(); for (const i of radiusIn) rmap.set(i.sig.radius, (rmap.get(i.sig.radius) ?? 0) + 1);
  const radii = [...rmap.entries()].map(([px, uses]) => ({ px, uses })).sort((a, b) => a.px - b.px);
  if (radii.length > COMPONENT_LIMITS.radii) flags.push({ id: 'cp-radius', severity: 'minor', measured: false, title: `${radii.length} different corner radii`, evidence: `Buttons, inputs, badges and cards use ${radii.map((r) => `${r.px === 999 ? 'pill' : r.px + 'px'} (${r.uses})`).join(', ')}. Judged scattered above ${COMPONENT_LIMITS.radii}.`, why: 'Corner shape is part of a product’s look; many radii make components look like they come from different kits.', fix: `Use three radii (for example small for inputs and badges, medium for buttons, large for cards) plus pill if it is part of the brand; the design system below proposes them.`, alternatives: ['One radius everywhere, scaled with component size'], validate: 'Measured: distinct radii after the change.', els: [] });
  else if (radii.length) passed.push('cp-radius');
  // Uneven padding: same type, height and text size, different horizontal padding.
  const uneven: string[] = []; const unevenEls: string[] = [];
  for (const t of ['button', 'input', 'select', 'badge'] as CType[]) {
    const groups = new Map<string, Variant[]>(); for (const v of variants.filter((x) => x.type === t && !x.mergeInto)) { const k = `${Math.round(v.sig.height / 4)}|${v.sig.fontSize}`; groups.set(k, [...(groups.get(k) ?? []), v]); }
    for (const vs of groups.values()) { const p = vs.map((v) => v.sig.padX); if (vs.length >= 2 && Math.max(...p) - Math.min(...p) > COMPONENT_LIMITS.padding) { uneven.push(`${TYPE_LABEL[t].toLowerCase()} ${vs[0].sig.height}px high: ${[...new Set(p)].sort((a, b) => a - b).join(', ')}px`); unevenEls.push(...vs.flatMap((v) => v.els)); } }
  }
  if (uneven.length) flags.push({ id: 'cp-padding', severity: 'minor', measured: true, title: 'Components of the same size have different padding', evidence: `Horizontal padding: ${uneven.slice(0, 4).join('; ')}.`, why: 'Same-size components with different insides look misaligned next to each other and suggest a style was copied by hand.', fix: 'Give each component size one padding from the spacing scale (for example 12, 16 and 24px for small, medium and large).', alternatives: ['Fixed widths for buttons that sit side by side'], validate: 'Measured: padding per component size after the change.', els: unevenEls.slice(0, 30) });
  else if (variants.some((v) => v.type === 'button')) passed.push('cp-padding');
  const noFocus = instances.filter((i) => i.focus === false && !i.consent);
  if (noFocus.length) { const by = new Map<CType, number>(); for (const i of noFocus) by.set(i.type, (by.get(i.type) ?? 0) + 1); const tested = instances.filter((i) => i.focus !== null && !i.consent).length;
    flags.push({ id: 'cp-focus', severity: noFocus.length / Math.max(1, tested) > 0.3 ? 'major' : 'minor', measured: true, title: 'Some controls show no change when focused', evidence: `${noFocus.length} of ${tested} controls tested look the same focused as unfocused (${[...by].map(([t, n]) => `${n} ${TYPE_LABEL[t].toLowerCase()}`).join(', ')}), for example “${noFocus[0].label.slice(0, 30)}”.`, why: 'Keyboard users can’t see where they are (WCAG 2.4.7); a focus style is a missing interaction state of the component.', fix: 'Give each component a focus style, for example a 2px outline in the primary colour with 2px offset on :focus-visible.', alternatives: ['A ring with box-shadow where outlines clash with the design'], validate: 'Measured: focus each control and compare its style; then a keyboard walk-through.', els: noFocus.map((i) => i.el).slice(0, 30) }); }
  else if (instances.some((i) => i.focus !== null)) passed.push('cp-focus');
  const controls = instances.filter((i) => !i.consent && ['button', 'input', 'select', 'checkbox', 'accordion', 'tabs'].includes(i.type));
  const unnamed = design ? [] : controls.filter((i) => !i.name || ((i.type === 'input' || i.type === 'select') && i.nameFrom === 'placeholder'));
  if (unnamed.length) flags.push({ id: 'cp-names', severity: unnamed.some((i) => !i.name) ? 'major' : 'minor', measured: true, title: 'Controls without a proper name', evidence: `${unnamed.filter((i) => !i.name).length} control${unnamed.filter((i) => !i.name).length === 1 ? ' has' : 's have'} no accessible name; ${unnamed.filter((i) => i.name).length} input${unnamed.filter((i) => i.name).length === 1 ? ' is' : 's are'} named only by placeholder text.`, why: 'A screen reader announces an unnamed control as just “button” or “edit text” (WCAG 4.1.2); placeholders disappear once people type (WCAG 3.3.2).', fix: 'Give icon buttons an aria-label and inputs a visible label.', alternatives: ['Visually hidden labels where the design has no room'], validate: 'Measured: controls without a name after the change; then a screen reader pass.', els: unnamed.map((i) => i.el).slice(0, 30) });
  else if (controls.length && !design) passed.push('cp-names');
  const targets = Array.from(doc.body.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch]')).map((el) => { const r = el.getBoundingClientRect(); return { el, x: r.left + sx, y: r.top + sy, w: r.width, h: r.height }; }).filter((b) => b.w >= 1 && b.h >= 1);
  const crowded = (i: Instance) => { const cx = i.box.x + i.box.w / 2, cy = i.box.y + i.box.h / 2, R = COMPONENT_LIMITS.target / 2; const self = doc.querySelector(`[data-cs-id="${i.el}"]`);
    return targets.some((b) => b.el !== self && !b.el.contains(self) && !(self && self.contains(b.el)) && Math.max(b.x - cx, 0, cx - (b.x + b.w)) ** 2 + Math.max(b.y - cy, 0, cy - (b.y + b.h)) ** 2 < R * R && visible(b.el) && parseFloat(win.getComputedStyle(b.el).opacity) > 0.05); };
  // Undersized targets pass when nothing else is within the 24px circle (the spacing exception), and consent banners aren't the page's.
  const small = instances.filter((i) => i.small && !i.consent && crowded(i));
  if (small.length) flags.push({ id: 'cp-targets', severity: 'minor', measured: true, title: `${small.length} control${small.length === 1 ? ' is' : 's are'} smaller than ${COMPONENT_LIMITS.target}×${COMPONENT_LIMITS.target}px and close to other targets`, evidence: small.slice(0, 4).map((i) => `“${i.label.slice(0, 24) || TYPE_LABEL[i.type]}” ${Math.round(i.box.w)}×${Math.round(i.box.h)}px`).join(', ') + '.', why: 'Small targets close to other targets are hard to hit with a finger or an unsteady hand (WCAG 2.5.8 asks 24×24px, or no other target within a 24px circle).', fix: 'Make the clickable area at least 24×24px (44×44px is better on touch screens), with padding rather than a bigger icon.', alternatives: ['Keep the look, extend the target with a pseudo-element'], validate: 'Measured: control sizes after the change.', els: small.map((i) => i.el).slice(0, 30) });
  else if (controls.length && !design) passed.push('cp-targets');
  const heavy = design ? [] : instances.filter((i) => (i.type === 'button' || i.type === 'badge' || i.type === 'input' || i.type === 'checkbox') && i.nodes > COMPONENT_LIMITS.nodes);
  if (heavy.length) flags.push({ id: 'cp-complexity', severity: 'minor', measured: false, title: 'Simple components built from many elements', evidence: heavy.slice(0, 4).map((i) => `“${i.label.slice(0, 24) || TYPE_LABEL[i.type]}”: ${i.nodes} elements, ${i.depth} levels deep`).join('; ') + `. Judged complex above ${COMPONENT_LIMITS.nodes}.`, why: 'Deep markup for a button or tag is harder to style consistently, slower to render, and often hides the real control from assistive technology.', fix: 'Rebuild it from the shared component: one element, an icon and a label.', alternatives: ['Flatten wrappers that only add spacing'], validate: 'Measured: elements per component after the change.', els: heavy.map((i) => i.el).slice(0, 30) });
  else if (instances.length && !design) passed.push('cp-complexity');

  return {
    instances, variants, counts, radii, sheetsReadable, flags, passed,
    notEvaluated: [
      ...(design ? ['This is a Figma frame: names, focus, target sizes and markup complexity belong to the built page and aren’t evaluated.'] : []),
      'Components that only appear after interaction (closed menus, modals, tooltips, error messages) aren’t on the captured page.',
      sheetsReadable ? 'Hover styles are read from the page’s stylesheets; styles set by scripts aren’t seen.' : 'Hover styles: some stylesheets come from other sites and can’t be read, so hover isn’t evaluated.',
      'Pressed, loading and error states need interaction and aren’t evaluated.',
    ],
  };
}

export const COMPONENT_CHECK: Record<PFlag['id'], string> = {
  'cp-duplicates': 'No near-duplicate variants', 'cp-variants': 'A style for each role, no more', 'cp-radius': 'A small set of corner radii', 'cp-padding': 'One padding per component size',
  'cp-focus': 'Every control shows focus', 'cp-names': 'Every control has a name', 'cp-targets': 'Targets at least 24×24px', 'cp-complexity': 'Simple markup for simple components',
};
