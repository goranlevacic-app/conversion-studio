// Visual and UX audit of a captured page, one device size at a time, plus differences between sizes.
// Works from the reader's measurements (positions, computed styles) of the real rendered page.
// Every finding says how strong its basis is: a standard (WCAG), published research, a convention
// (platform guidelines, common practice) or a heuristic of this tool.
import type { Box, PageFacts, FactText } from './facts';
import { textContrast } from './analyze';

export type Category = 'cta' | 'hierarchy' | 'pricing' | 'typography' | 'fold' | 'responsive' | 'trust' | 'barriers';
export const CATEGORY_LABEL: Record<Category, string> = { cta: 'Call to action', hierarchy: 'Visual hierarchy', pricing: 'Pricing', typography: 'Readability', fold: 'First screen', responsive: 'Responsive layout', trust: 'Trust', barriers: 'Conversion barriers' };
export type Basis = 'standard' | 'research' | 'convention' | 'heuristic';
export const BASIS_LABEL: Record<Basis, string> = { standard: 'Standard', research: 'Research', convention: 'Convention', heuristic: 'Heuristic' };

export interface Finding {
  id: string; category: Category; tone: 'bad' | 'warn' | 'good' | 'info';
  title: string; detail: string; recommendation?: string; basis: Basis; source?: string;
  boxes: Box[]; elements: string[];
}
export type ElementKind = 'cta' | 'button' | 'headline' | 'price' | 'plan' | 'field' | 'checkbox' | 'text' | 'overlay';
export interface PageElement { id: string; kind: ElementKind; label: string; box: Box; props: [string, string][]; aboveFold: boolean }
export interface DeviceAudit { device: string; width: number; height: number; fold: number; zoom: number; elements: PageElement[]; findings: Finding[]; counts: { bad: number; warn: number; good: number } }

const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?\d|\d\s?(€|zł|kr)/;
const TRUST = [
  { id: 'guarantee', re: /money[- ]back|guarantee|refund/i, label: 'money-back guarantee' },
  { id: 'cancel', re: /cancel (at )?any ?time|no (commitment|contract)/i, label: '“cancel anytime”' },
  { id: 'secure', re: /secure (payment|checkout)|ssl|encrypted|pci/i, label: 'secure payment' },
  { id: 'social', re: /trusted by|used by|\d[\d,.]*\+?\s*(k\s)?(customers|teams|users|companies|reviews)|★|rated \d/i, label: 'customers or ratings' },
  { id: 'nocard', re: /no (credit )?card (required|needed)/i, label: '“no card required”' },
];
const tbox = (t: { x?: number; y?: number; w?: number; h?: number }): Box | null => (t.x === undefined || t.y === undefined || t.w === undefined || t.h === undefined || !t.w || !t.h ? null : { x: t.x, y: t.y, w: t.w, h: t.h });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const isLarge = (size = 16, weight = 400) => size >= 24 || (size >= 18.66 && weight >= 700);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The main call to action: the button of the highlighted plan, else the largest filled button. */
export function mainCta(f: PageFacts) {
  const filled = f.buttons.filter((b) => tbox(b) && b.filled !== false && !/cookie|accept|reject|close|menu|log ?in|sign ?in/i.test(b.label));
  const plan = f.cards.find((c) => c.highlighted) ?? null;
  if (plan?.cta) { const b = filled.find((x) => x.label === plan.cta && plan.box && overlaps(tbox(x)!, plan.box)); if (b) return b; }
  return [...filled].sort((a, b) => (b.w! * b.h!) - (a.w! * a.h!))[0];
}

export function auditDevice(f: PageFacts, device: { id: string; width: number; height: number; mobile: boolean }): DeviceAudit {
  const vw = f.viewport?.w ?? device.width, vh = f.viewport?.h ?? device.height;
  // Overflowing pages are shown zoomed out on phones: everything looks smaller by this factor.
  const zoom = device.mobile && vw > device.width ? device.width / vw : 1;
  const fold = vh;
  const out: Finding[] = [];
  const els: PageElement[] = [];
  const add = (x: Omit<Finding, 'boxes' | 'elements'> & { boxes?: Box[]; elements?: string[] }) => out.push({ boxes: [], elements: [], ...x });
  const pos = (b: Box) => (b.y + b.h <= fold ? `in the first screen (${Math.round(b.y)}px from the top)` : `${r1(b.y / fold)} screens down (${Math.round(b.y)}px)`);
  const el = (kind: ElementKind, label: string, box: Box, props: [string, string][]) => { const id = `${kind}-${els.length}`; els.push({ id, kind, label, box, props, aboveFold: box.y < fold }); return id; };

  // ---- elements
  const cta = mainCta(f);
  const ctaBox = cta ? tbox(cta) : null;
  const seenAs = (w?: number, h?: number) => (zoom < 1 ? `${w}×${h}px in the page; ${Math.round((w ?? 0) * zoom)}×${Math.round((h ?? 0) * zoom)}px as seen on the phone` : `${w}×${h}px`);
  const ctaId = cta && ctaBox ? el('cta', cta.label, ctaBox, [['Label', cta.label], ['Size', seenAs(cta.w, cta.h)], ['Text', `${cta.size ?? '?'}px`], ['Colours', `${cta.color ?? '?'} on ${cta.bg ?? '?'}`], ['Contrast', (() => { const c = textContrast(cta.color, cta.bg); return c ? `${c.toFixed(2)}:1` : 'unknown'; })()], ['Position', pos(ctaBox)]]) : null;
  const btnIds = new Map<object, string>();
  for (const b of f.buttons) { const bb = tbox(b); if (!bb || b === cta) continue; btnIds.set(b, el('button', b.label, bb, [['Label', b.label], ['Size', seenAs(b.w, b.h)], ['Colours', `${b.color ?? '?'} on ${b.bg ?? '?'}`], ['Position', pos(bb)]])); }
  const h1 = f.texts.find((t) => t.heading === 1 && tbox(t)) ?? [...f.texts].filter((t) => tbox(t) && t.y! < fold).sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0];
  const h1Id = h1 ? el('headline', h1.t, tbox(h1)!, [['Text', h1.t], ['Font', `${h1.font ?? '?'} ${h1.size}px, weight ${h1.weight}`], ['Position', pos(tbox(h1)!)]]) : null;
  const planIds = f.cards.filter((c) => c.box).map((c) => el('plan', c.name, c.box!, [['Plan', c.name], ['Price', c.price ? `${c.currency}${c.price}` : 'Free'], ['Highlighted', c.highlighted ? 'yes' : 'no'], ['Button', c.cta || 'none'], ['Position', pos(c.box!)]]));
  const prices = f.texts.filter((t) => tbox(t) && PRICE.test(t.t) && t.t.length < 24);
  prices.forEach((t) => el('price', t.t, tbox(t)!, [['Price', t.t], ['Font', `${t.size}px, weight ${t.weight}`], ['Position', pos(tbox(t)!)]]));
  f.inputs.forEach((i) => i.box && el('field', i.label || i.type, i.box, [['Field', i.label || i.type], ['Type', i.type], ['Text size', `${i.size ?? '?'}px`], ['Required', i.required ? 'yes' : 'no']]));
  f.checkboxes.forEach((c) => c.box && el('checkbox', c.label, c.box, [['Label', c.label], ['Ticked by default', c.checked ? 'yes' : 'no']]));
  (f.overlays ?? []).forEach((o) => el('overlay', o.label || 'Fixed layer', o.box, [['Layer', o.kind === 'fixed' ? 'Fixed to the screen' : 'Sticky'], ['Covers', `${Math.round((o.box.w * o.box.h) / (vw * vh) * 100)}% of the screen`], ['Text', o.label.slice(0, 80) || '—']]));
  const firstScreen = f.texts.filter((t) => tbox(t) && t.y! < fold);
  const allText = [...f.texts.map((t) => t.t), ...f.buttons.map((b) => b.label)].join(' \n ');
  const firstText = [...firstScreen.map((t) => t.t), ...f.buttons.filter((b) => (b.y ?? 1e9) < fold).map((b) => b.label)].join(' \n ');

  // ---- call to action
  if (cta && ctaBox) {
    const visible = ctaBox.y + ctaBox.h <= fold;
    add({ id: 'cta-fold', category: 'cta', tone: visible ? 'good' : 'bad', title: visible ? `Main button “${cta.label}” is in the first screen` : `Main button “${cta.label}” is ${r1(ctaBox.y / fold)} screens down`, detail: visible ? `At ${Math.round(ctaBox.y)}px, within the ${Math.round(fold)}px first screen.` : `People have to scroll ${Math.round(ctaBox.y + ctaBox.h - fold)}px before they can act.`, recommendation: visible ? undefined : 'Bring the main action (or a short summary with the button) into the first screen; keep the full details below.', basis: 'research', source: 'NN/g: scrolling and attention', boxes: [ctaBox], elements: [ctaId!] });
    const minT = device.mobile ? 44 : 24;
    const h = (cta.h ?? 0) * zoom, w = (cta.w ?? 0) * zoom;
    if (h < minT || w < minT) add({ id: 'cta-size', category: 'cta', tone: h < 24 || w < 24 ? 'bad' : 'warn', title: `Main button is ${Math.round(w)}×${Math.round(h)}px`, detail: device.mobile ? 'Under 44px is easy to miss with a thumb (Apple HIG; WCAG 2.2 minimum is 24px).' : 'Under the WCAG 2.2 minimum of 24×24px.', recommendation: `Make it at least ${device.mobile ? '48px tall and full width on phones' : '40px tall'}.`, basis: device.mobile ? 'convention' : 'standard', source: device.mobile ? 'Apple HIG' : 'WCAG 2.2 2.5.8', boxes: [ctaBox], elements: [ctaId!] });
    const c = textContrast(cta.color, cta.bg);
    if (c !== null && c < (isLarge(cta.size) ? 3 : 4.5)) add({ id: 'cta-contrast', category: 'cta', tone: 'bad', title: `Main button text contrast ${c.toFixed(2)}:1`, detail: 'The label is hard to read on its background.', recommendation: 'Darken the button or lighten the text to reach at least 4.5:1.', basis: 'standard', source: 'WCAG 2.2 1.4.3', boxes: [ctaBox], elements: [ctaId!] });
    const covered = (f.overlays ?? []).filter((o) => o.kind === 'fixed' && overlaps(o.box, { ...ctaBox, y: ctaBox.y }) && ctaBox.y < fold);
    if (covered.length) add({ id: 'cta-covered', category: 'cta', tone: 'bad', title: 'A fixed layer covers the main button', detail: `“${covered[0].label.slice(0, 50)}” sits on top of it in the first screen.`, recommendation: 'Move or shrink the layer so the main action stays tappable.', basis: 'heuristic', boxes: [ctaBox, covered[0].box], elements: [ctaId!] });
    const rivals = f.buttons.filter((b) => b !== cta && tbox(b) && (b.y ?? 1e9) < fold && b.filled && b.bg === cta.bg && Math.abs((b.w! * b.h!) - (cta.w! * cta.h!)) / (cta.w! * cta.h!) < 0.35);
    if (rivals.length >= 2) add({ id: 'cta-rivals', category: 'hierarchy', tone: 'warn', title: `${rivals.length + 1} buttons look the same as the main one`, detail: 'Every plan’s button has the same colour and size, so nothing points to the recommended choice.', recommendation: 'Keep one filled button for the recommended plan; make the others outlined.', basis: 'convention', boxes: [ctaBox, ...rivals.map((b) => tbox(b)!)], elements: [ctaId!, ...rivals.map((b) => btnIds.get(b)!).filter(Boolean)] });
  } else add({ id: 'cta-none', category: 'cta', tone: 'bad', title: 'No clear main button found', detail: 'No filled button that looks like the main action.', recommendation: 'Give the page one obvious, filled primary button.', basis: 'heuristic' });

  // ---- hierarchy
  if (h1) {
    const hb = tbox(h1)!;
    const bigger = firstScreen.filter((t) => t !== h1 && (t.size ?? 0) > (h1.size ?? 0) * 1.05 && !PRICE.test(t.t));
    if (bigger.length) add({ id: 'h-headline', category: 'hierarchy', tone: 'warn', title: 'Something else is bigger than the headline', detail: `“${bigger[0].t.slice(0, 40)}” (${bigger[0].size}px) outweighs the headline (${h1.size}px).`, recommendation: 'Make the headline the largest text so the page reads in the right order.', basis: 'convention', boxes: [hb, tbox(bigger[0])!].filter(Boolean) as Box[], elements: [h1Id!] });
    if (hb.y > fold * 0.35) add({ id: 'h-late', category: 'fold', tone: 'warn', title: `Content starts ${Math.round(hb.y)}px down`, detail: `The headline begins ${Math.round((hb.y / fold) * 100)}% of the way down the first screen; the space above holds little.`, recommendation: 'Reduce the space or hero image above the headline on this size.', basis: 'heuristic', boxes: [{ x: 0, y: 0, w: vw, h: hb.y }], elements: [h1Id!] });
  }
  const sizes = new Set(firstScreen.map((t) => Math.round(t.size ?? 0)).filter(Boolean));
  if (sizes.size > 8) add({ id: 'h-sizes', category: 'hierarchy', tone: 'warn', title: `${sizes.size} different text sizes in the first screen`, detail: 'Many competing sizes blur the hierarchy.', recommendation: 'Use a type scale of 4 to 6 sizes.', basis: 'convention' });
  const fams = new Set(f.texts.map((t) => t.font).filter(Boolean));
  if (fams.size > 3) add({ id: 'h-fonts', category: 'typography', tone: 'info', title: `${fams.size} font families`, detail: [...fams].slice(0, 5).join(', '), recommendation: 'Two families (or one with weights) usually read as more polished.', basis: 'convention' });

  // ---- pricing
  const cards = f.cards.filter((c) => c.box);
  if (cards.length) {
    const seen = cards.filter((c) => c.box!.y < fold);
    const whole = cards.filter((c) => c.box!.y + c.box!.h <= fold);
    add({ id: 'p-visible', category: 'pricing', tone: seen.length === 0 ? 'bad' : seen.length < cards.length ? 'warn' : 'good', title: seen.length === cards.length ? `All ${cards.length} plans start in the first screen` : `${seen.length} of ${cards.length} plans visible without scrolling`, detail: seen.length < cards.length ? (device.mobile ? 'Stacked plan cards push the others far down on small screens.' : 'Some plans are below the first screen.') + ` ${whole.length} fully visible.` : `${whole.length} fully visible.`, recommendation: seen.length < cards.length ? (device.mobile ? 'On phones, show compact plan rows or a plan switcher so all options are comparable at once.' : 'Tighten the space above the plans.') : undefined, basis: 'heuristic', boxes: cards.map((c) => c.box!), elements: planIds });
    if (cards.length >= 2 && !cards.some((c) => c.highlighted)) add({ id: 'p-recommend', category: 'pricing', tone: 'warn', title: 'No plan is highlighted', detail: 'Without a recommended option people compare everything themselves, which slows the decision.', recommendation: 'Mark the plan most people should pick (border, badge, filled button).', basis: 'research', source: 'Choice architecture (default/recommended option)', boxes: cards.map((c) => c.box!), elements: planIds });
    const body = f.texts.filter((t) => t.t.length > 20 && !PRICE.test(t.t)).map((t) => t.size ?? 16);
    const bodySize = body.length ? body.sort((a, b) => a - b)[Math.floor(body.length / 2)] : 16;
    const weak = prices.filter((t) => cards.some((c) => overlaps(c.box!, tbox(t)!)) && (t.size ?? 16) < bodySize * 1.3);
    if (weak.length) add({ id: 'p-price-weight', category: 'pricing', tone: 'warn', title: 'Prices barely stand out', detail: `Plan prices are ${weak[0].size}px against ${bodySize}px body text.`, recommendation: 'Set prices clearly larger and bolder than the feature text so plans can be compared at a glance.', basis: 'convention', boxes: weak.map((t) => tbox(t)!) });
  } else if (prices.length) add({ id: 'p-cards', category: 'pricing', tone: 'info', title: 'Prices without plan cards', detail: `${prices.length} price(s) found but no separate plan cards.`, basis: 'heuristic', boxes: prices.slice(0, 4).map((t) => tbox(t)!) });

  // ---- readability
  const long = f.texts.filter((t) => tbox(t) && t.t.length > 40);
  const minBody = device.mobile ? 16 : 14;
  const small = long.filter((t) => (t.size ?? 16) * zoom < minBody);
  if (small.length) add({ id: 't-body', category: 'typography', tone: small.length > long.length / 3 ? 'warn' : 'info', title: `${small.length} paragraph${small.length === 1 ? '' : 's'} under ${minBody}px${zoom < 1 ? ' as seen (page is zoomed out)' : ''}`, detail: small.slice(0, 2).map((t) => `“${t.t.slice(0, 40)}” ${r1((t.size ?? 16) * zoom)}px`).join('; '), recommendation: `Use at least ${minBody}px for body text on ${device.mobile ? 'phones' : 'this size'}.`, basis: 'convention', boxes: small.slice(0, 6).map((t) => tbox(t)!) });
  const wide = long.filter((t) => (t.h ?? 0) > (t.size ?? 16) * 2.2 && (t.w ?? 0) / ((t.size ?? 16) * 0.5) > 95);
  if (wide.length) add({ id: 't-measure', category: 'typography', tone: 'warn', title: 'Lines are too long to read comfortably', detail: `About ${Math.round((wide[0].w ?? 0) / ((wide[0].size ?? 16) * 0.5))} characters per line.`, recommendation: 'Limit text columns to roughly 60 to 80 characters.', basis: 'research', source: 'Typography readability research (line length)', boxes: wide.slice(0, 4).map((t) => tbox(t)!) });
  const tight = long.filter((t) => !t.heading && t.lh && (t.h ?? 0) > (t.size ?? 16) * 2.2 && t.lh / (t.size ?? 16) < 1.3);
  if (tight.length) add({ id: 't-leading', category: 'typography', tone: 'info', title: 'Tight line spacing in paragraphs', detail: `Line height ${r1(tight[0].lh! / (tight[0].size ?? 16))}× the text size.`, recommendation: 'Use about 1.4 to 1.6× for body text.', basis: 'convention', source: 'WCAG 2.2 1.4.12 (text spacing)', boxes: tight.slice(0, 4).map((t) => tbox(t)!) });
  const low = f.texts.filter((t) => tbox(t)).map((t) => ({ t, c: textContrast(t.color, t.bg) })).filter(({ t, c }) => c !== null && c >= 1.25 && c < (isLarge(t.size, t.weight) ? 3 : 4.5)) as { t: FactText; c: number }[];
  if (low.length) add({ id: 't-contrast', category: 'typography', tone: 'bad', title: `${low.length} text${low.length === 1 ? '' : 's'} below WCAG contrast`, detail: low.slice(0, 3).map(({ t, c }) => `“${t.t.slice(0, 30)}” ${c.toFixed(2)}:1`).join('; '), recommendation: 'Darken these texts to at least 4.5:1 (3:1 for large text).', basis: 'standard', source: 'WCAG 2.2 1.4.3', boxes: low.slice(0, 8).map(({ t }) => tbox(t)!) });

  // ---- first screen summary
  const has = { headline: !!h1 && tbox(h1)!.y < fold, price: prices.some((t) => t.y! < fold), cta: !!ctaBox && ctaBox.y + ctaBox.h <= fold, trust: TRUST.some((x) => x.re.test(firstText)) };
  const missing = (Object.keys(has) as (keyof typeof has)[]).filter((k) => !has[k]);
  add({ id: 'fold-summary', category: 'fold', tone: missing.includes('cta') || missing.includes('price') ? 'warn' : missing.length ? 'info' : 'good', title: missing.length ? `First screen is missing: ${missing.map((k) => ({ headline: 'a headline', price: 'a price', cta: 'the main button', trust: 'a trust signal' })[k]).join(', ')}` : 'First screen has headline, price, main button and a trust signal', detail: `The first ${Math.round(fold)}px shows ${firstScreen.length} texts.`, recommendation: missing.length ? 'Answer “what is it, what does it cost, how do I start, why trust it” before the first scroll.' : undefined, basis: 'heuristic', boxes: [{ x: 0, y: 0, w: vw, h: fold }] });

  // ---- responsive layout
  const pageW = f.page?.w ?? vw;
  if (pageW > device.width + 2) add({ id: 'r-overflow', category: 'responsive', tone: 'bad', title: `Page is ${pageW}px wide on a ${device.width}px screen`, detail: device.mobile ? 'Something is wider than the screen, so the page scrolls sideways or is shown zoomed out, making everything smaller.' : 'The page scrolls sideways at this size.', recommendation: 'Find the element that doesn’t shrink (wide tables, fixed widths, long words) and let it wrap or scroll inside its own box.', basis: 'standard', source: 'WCAG 2.2 1.4.10 (reflow)', boxes: [{ x: device.width, y: 0, w: pageW - device.width, h: f.page?.h ?? fold }] });
  if (device.mobile) {
    const zoomIn = f.inputs.filter((i) => i.box && (i.size ?? 16) < 16);
    if (zoomIn.length) add({ id: 'r-input-zoom', category: 'responsive', tone: 'warn', title: `${zoomIn.length} form field${zoomIn.length === 1 ? '' : 's'} with text under 16px`, detail: 'iPhones zoom the page in when such a field is tapped, which disorients people mid-checkout.', recommendation: 'Use 16px text in form fields on phones.', basis: 'convention', source: 'iOS Safari behaviour', boxes: zoomIn.map((i) => i.box!) });
    const targets = f.buttons.filter((b) => tbox(b));
    const small2 = targets.filter((b) => ((b.h ?? 99) * zoom < 44 || (b.w ?? 99) * zoom < 44) && b !== cta);
    if (small2.length) add({ id: 'r-targets', category: 'responsive', tone: 'warn', title: `${small2.length} button${small2.length === 1 ? '' : 's'} under 44px`, detail: small2.slice(0, 3).map((b) => `“${b.label.slice(0, 20)}” ${Math.round((b.w ?? 0) * zoom)}×${Math.round((b.h ?? 0) * zoom)}px`).join('; '), recommendation: 'Make tappable things at least 44×44px on phones.', basis: 'convention', source: 'Apple HIG', boxes: small2.slice(0, 8).map((b) => tbox(b)!), elements: small2.map((b) => btnIds.get(b)!).filter(Boolean) });
  }
  for (const o of f.overlays ?? []) {
    const share = (o.box.w * o.box.h) / (vw * vh);
    if (o.kind === 'fixed' && share > 0.2) add({ id: `r-overlay-${Math.round(o.box.y)}`, category: 'responsive', tone: share > 0.35 ? 'bad' : 'warn', title: `A fixed layer covers ${Math.round(share * 100)}% of the screen`, detail: `“${o.label.slice(0, 60)}”`, recommendation: 'Keep banners small and dismissible on this size; they hide the offer.', basis: 'heuristic', boxes: [o.box] });
  }

  // ---- trust & barriers
  const trustFound = TRUST.filter((x) => x.re.test(allText));
  add({ id: 'trust', category: 'trust', tone: trustFound.length >= 2 ? 'good' : trustFound.length ? 'info' : 'warn', title: trustFound.length ? `Trust signals: ${trustFound.map((x) => x.label).join(', ')}` : 'No trust signals found', detail: trustFound.length ? `${TRUST.filter((x) => x.re.test(firstText)).length} of them in the first screen.` : 'Nothing about guarantees, cancelling, secure payment or other customers.', recommendation: trustFound.length >= 2 ? undefined : 'Add honest reassurance near the button: how to cancel, a guarantee if you offer one, secure payment.', basis: 'research', source: 'Baymard: checkout trust', boxes: f.texts.filter((t) => tbox(t) && TRUST.some((x) => x.re.test(t.t))).slice(0, 6).map((t) => tbox(t)!) });
  const pre = f.checkboxes.filter((c) => c.checked && !/remember|keep me signed/i.test(c.label));
  if (pre.length) add({ id: 'b-prechecked', category: 'barriers', tone: 'bad', title: `${pre.length} box${pre.length === 1 ? '' : 'es'} ticked by default`, detail: pre.map((c) => `“${c.label.slice(0, 50)}”`).join(', '), recommendation: 'Leave extras and consent unticked.', basis: 'standard', source: 'EU Consumer Rights Directive art. 22; GDPR', boxes: pre.map((c) => c.box).filter(Boolean) as Box[] });
  if (f.tickingTimer) add({ id: 'b-timer', category: 'barriers', tone: 'warn', title: 'A countdown is ticking', detail: 'If it resets on reload or has no real end date, it is fake urgency.', recommendation: 'Show a real end date instead of a timer.', basis: 'standard', source: 'EU Unfair Commercial Practices Directive', boxes: f.texts.filter((t) => tbox(t) && /\b\d{1,2}:\d{2}(:\d{2})?\b/.test(t.t)).map((t) => tbox(t)!) });
  const labels = new Set(f.buttons.map((b) => b.label));
  const fine = f.texts.filter((t) => tbox(t) && t.t.length > 15 && !labels.has(t.t) && (t.size ?? 16) * zoom < 12 && /renew|billed|cancel|trial|auto|terms|fee|tax|vat/i.test(t.t));
  if (fine.length) add({ id: 'b-fineprint', category: 'barriers', tone: 'bad', title: 'Renewal or price terms in small print', detail: fine.slice(0, 2).map((t) => `“${t.t.slice(0, 50)}” ${r1((t.size ?? 16) * zoom)}px`).join('; '), recommendation: 'Show renewal terms as readable text next to the price.', basis: 'standard', source: 'EU Consumer Rights Directive; US ROSCA', boxes: fine.map((t) => tbox(t)!) });

  const counts = { bad: out.filter((x) => x.tone === 'bad').length, warn: out.filter((x) => x.tone === 'warn').length, good: out.filter((x) => x.tone === 'good').length };
  return { device: device.id, width: device.width, height: device.height, fold, zoom, elements: els, findings: out, counts };
}

/** Differences between device sizes of the same page. */
export function crossDevice(shots: { device: string; label: string; facts: PageFacts; audit: DeviceAudit }[]): Finding[] {
  const out: Finding[] = [];
  if (shots.length < 2) return out;
  const planSets = shots.map((s) => ({ s, names: new Set(s.facts.cards.map((c) => c.name)) }));
  const all = new Set(planSets.flatMap((p) => [...p.names]));
  for (const p of planSets) {
    const missing = [...all].filter((n) => !p.names.has(n));
    if (missing.length && p.names.size) out.push({ id: `x-plans-${p.s.device}`, category: 'responsive', tone: 'warn', title: `${p.s.label}: ${missing.join(', ')} not shown`, detail: `Other sizes show ${missing.length === 1 ? 'this plan' : 'these plans'}. People on ${p.s.label.toLowerCase()} can’t compare all options.`, recommendation: 'Show every plan on every size, even if compact.', basis: 'heuristic', boxes: [], elements: [] });
  }
  const ctas = shots.map((s) => ({ s, cta: s.audit.elements.find((e) => e.kind === 'cta') }));
  const labels = new Set(ctas.map((c) => c.cta?.label).filter(Boolean));
  if (labels.size > 1) out.push({ id: 'x-cta-label', category: 'cta', tone: 'info', title: 'The main button says different things on different sizes', detail: ctas.map((c) => `${c.s.label}: “${c.cta?.label ?? 'none'}”`).join('; '), basis: 'heuristic', boxes: [], elements: [] });
  const fold = ctas.map((c) => ({ label: c.s.label, ok: !!c.cta?.aboveFold && c.cta.box.y + c.cta.box.h <= c.s.audit.fold }));
  if (fold.some((x) => x.ok) && fold.some((x) => !x.ok)) out.push({ id: 'x-cta-fold', category: 'fold', tone: 'warn', title: `Main button is in the first screen only on ${fold.filter((x) => x.ok).map((x) => x.label.toLowerCase()).join(' and ')}`, detail: `Below the first screen on ${fold.filter((x) => !x.ok).map((x) => x.label.toLowerCase()).join(' and ')}.`, recommendation: 'Check the layout at those sizes: a summary with the button above the plans often helps.', basis: 'heuristic', boxes: [], elements: [] });
  const priceSets = shots.map((s) => s.facts.cards.map((c) => `${c.name}:${c.price}`).sort().join('|'));
  const common = shots.filter((s) => s.facts.cards.length);
  if (new Set(priceSets.filter(Boolean)).size > 1 && common.length > 1) {
    const diff = [...all].filter((n) => new Set(shots.map((s) => s.facts.cards.find((c) => c.name === n)?.price).filter((v) => v !== undefined)).size > 1);
    if (diff.length) out.push({ id: 'x-prices', category: 'pricing', tone: 'warn', title: `Different prices on different sizes: ${diff.join(', ')}`, detail: 'Check whether this is intended (e.g. app-store pricing on mobile).', basis: 'heuristic', boxes: [], elements: [] });
  }
  return out;
}
