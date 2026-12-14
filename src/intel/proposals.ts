// Concrete, applicable alternatives for the findings and recommendations of the Design Intelligence analyses.
// Each proposal names the finding it answers and offers one to three alternatives; each alternative is a set
// of style edits on named elements, computed from the page's own values (its primary colour, its type scale,
// its radii), so applying one changes the editable copy and never the live site.
//
// Some recommendations can't be expressed as style edits on the copy (fewer navigation items, a new label,
// focus styles that need a stylesheet rule); they aren't offered here and stay as advice in the analyses.
import { backdrop, blend, contrastRatio, fillOf, hsl, parseRgb, type RGB } from './hierarchy';
import type { Snapshot } from './reanalyse';
import { consolidateRadii } from './designSystem';

export interface Edit { el: string; styles: Record<string, string> }
export interface Alternative { id: string; label: string; description: string; tradeoff: string; edits: Edit[] }
export interface Proposal { id: string; title: string; source: string; category: string; why: string; els: string[]; alternatives: Alternative[] }

const hex = (c: RGB | [number, number, number]) => '#' + [c[0], c[1], c[2]].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const fromHex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1];
/** Text colour that reads on a fill: white or near-black, whichever contrasts more. */
const onFill = (fill: RGB) => (contrastRatio([255, 255, 255, 1], fill) >= contrastRatio([17, 17, 17, 1], fill) ? '#ffffff' : '#111111');
/** The fill moved darker (or lighter on dark backgrounds) in small steps until it reaches `target` against `behind`. */
function reachContrast(fill: RGB, behind: RGB, target: number): RGB | null {
  const [h, s, l0] = hsl(fill); const dark = contrastRatio([0, 0, 0, 1], behind) < contrastRatio([255, 255, 255, 1], behind);
  for (let i = 1; i <= 20; i++) {
    const l = Math.max(0, Math.min(1, l0 + (dark ? 0.03 : -0.03) * i));
    const c = hslToRgb(h, s, l); if (contrastRatio(c, behind) >= target) return c;
  }
  return null;
}
function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255, 1];
}

export function buildProposals(doc: Document, win: Window, s: Snapshot): Proposal[] {
  const out: Proposal[] = [];
  const node = (id: string) => doc.querySelector<HTMLElement>(`[data-cs-id="${id}"]`);
  const cs = (id: string) => { const n = node(id); return n ? win.getComputedStyle(n) : null; };
  const px = (v: string | undefined) => parseFloat(v ?? '') || 0;
  /** The drawn box of an action: the component instance around a label, when there is one. */
  const boxOf = (id: string) => { const n = node(id); if (!n || !s.p) return id; const inst = s.p.instances.find((i) => (i.type === 'button' || i.type === 'badge') && node(i.el)?.contains(n)); return inst?.el ?? id; };
  const primary = s.k?.groups.find((g) => g.role === 'primary');
  const P = primary ? primary.hex : null;
  const body = s.t?.body.px ?? 16;
  const radii = consolidateRadii(s.p?.radii ?? []); const rMd = radii.find((r) => r.name === 'md') ?? radii.find((r) => r.name === 'sm') ?? radii.find((r) => r.name === 'lg');

  // ---- main action: make it lead
  const main = s.d?.decisions.find((d) => d.role === 'main-action');
  const mainWeak = main && (main.recommendations.some((r) => r.id === 'main-prominence') || s.h.flags.some((f) => f.id === 'hi-cta-missed'));
  if (main && mainWeak) {
    const el = boxOf(main.el), c = cs(el);
    if (c) {
      const fs = px(c.fontSize), padY = px(c.paddingTop), padX = px(c.paddingLeft);
      const alts: Alternative[] = [];
      const curFill = fillOf(c); const same = !!P && !!curFill && curFill[3] > 0.5 && (() => { const t = fromHex(P); return Math.abs(t[0] - curFill[0]) + Math.abs(t[1] - curFill[1]) + Math.abs(t[2] - curFill[2]) < 24; })();
      // Already filled in the primary colour: that alternative would change nothing.
      if (P && !same) { const f = fromHex(P); alts.push({ id: 'filled', label: 'Filled in the primary colour', description: `Fill ${P}, ${onFill(f)} text, ${Math.max(fs, body + 2)}px semibold, at least 44px high.`, tradeoff: 'The strongest signal; can feel pushy beside a quiet design.', edits: [{ el, styles: { 'background-color': P, 'background-image': 'none', color: onFill(f), 'font-weight': '600', 'font-size': `${Math.max(fs, body + 2)}px`, padding: `${Math.max(12, padY)}px ${Math.max(24, padX)}px`, 'min-height': '44px', ...(rMd ? { 'border-radius': `${rMd.px}px` } : {}), 'border-color': P } }] }); }
      alts.push({ id: 'larger', label: 'Larger, same style', description: `Text ${Math.round(fs * 1.25)}px and padding ×1.25; keeps the colours.`, tradeoff: 'Gains prominence through size only; it becomes a new button style unless the other buttons follow.', edits: [{ el, styles: { 'font-size': `${Math.round(fs * 1.25)}px`, padding: `${Math.round(Math.max(8, padY) * 1.25)}px ${Math.round(Math.max(16, padX) * 1.25)}px` } }] });
      alts.push({ id: 'space', label: 'More space around it', description: 'Adds 24px above and below so it stands apart.', tradeoff: 'Pushes content below it down the page.', edits: [{ el, styles: { 'margin-top': `${px(c.marginTop) + 24}px`, 'margin-bottom': `${px(c.marginBottom) + 24}px` } }] });
      out.push({ id: 'main-action', title: 'Make the main action lead', source: 'main-prominence', category: 'hierarchy', why: main.recommendations.find((r) => r.id === 'main-prominence')?.why ?? 'The main action is easy to miss.', els: [el], alternatives: alts });
    }
  }
  // ---- rival actions: make them secondary
  const rivalEls = [...new Set((s.d?.decisions ?? []).filter((d) => d.role === 'secondary-action' && d.recommendations.length).map((d) => boxOf(d.el)))];
  if (rivalEls.length) {
    const col = P ?? '#111111';
    out.push({ id: 'rivals', title: 'Let the other actions step back', source: 'main-rivals', category: 'hierarchy', why: 'Equal actions split attention and slow the decision.', els: rivalEls, alternatives: [
      { id: 'outline', label: 'Outline buttons', description: `No fill, a 1.5px ${col} border and ${col} text.`, tradeoff: 'Still clearly buttons; a little weaker than the main one.', edits: rivalEls.map((el) => ({ el, styles: { 'background-color': 'transparent', 'background-image': 'none', border: `1.5px solid ${col}`, color: col, 'box-shadow': 'none' } })) },
      { id: 'text', label: 'Text links', description: `No fill or border, underlined ${col} text.`, tradeoff: 'The quietest option; some people may not see them as actions.', edits: rivalEls.map((el) => ({ el, styles: { 'background-color': 'transparent', 'background-image': 'none', 'border-color': 'transparent', color: col, 'text-decoration': 'underline', 'box-shadow': 'none' } })) },
    ] });
  }
  // ---- headline
  const hl = s.d?.decisions.find((d) => d.role === 'headline');
  if (hl && (hl.recommendations.some((r) => r.id === 'headline-prominence') || s.h.flags.some((f) => f.id === 'hi-headline'))) {
    const c = cs(hl.el); if (c) {
      const fs = px(c.fontSize); const steps = (s.t?.scale.proposed ?? []).map((x) => x.px).filter((x) => x > fs + 1).sort((a, b) => a - b);
      const one = steps[0] ?? Math.round(fs * 1.25), two = steps[1] ?? Math.round(fs * 1.5);
      out.push({ id: 'headline', title: 'Make the headline stand out', source: 'headline-prominence', category: 'hierarchy', why: 'People decide in seconds whether a page is for them, from the headline.', els: [hl.el], alternatives: [
        { id: 'step', label: `One step up the scale (${one}px)`, description: `From ${fs}px to ${one}px, bold.`, tradeoff: 'Modest; keeps the layout close to the original.', edits: [{ el: hl.el, styles: { 'font-size': `${one}px`, 'font-weight': '700', 'line-height': '1.15' } }] },
        { id: 'two', label: `Two steps up (${two}px)`, description: `From ${fs}px to ${two}px, bold.`, tradeoff: 'Clearly leads; may wrap onto more lines and push content down.', edits: [{ el: hl.el, styles: { 'font-size': `${two}px`, 'font-weight': '700', 'line-height': '1.1' } }] },
      ] });
    }
  }
  // ---- a visual or decoration that outweighs the message
  const decor = [...new Set([...s.h.flags.filter((f) => f.id === 'hi-decor').flatMap((f) => f.els), ...(s.d?.decisions ?? []).filter((d) => d.role === 'visual' && d.recommendations.length).map((d) => d.el)])].slice(0, 4);
  if (decor.length) out.push({ id: 'decor', title: 'Quieten what outweighs the message', source: 'hi-decor', category: 'hierarchy', why: 'Attention spent on decoration isn’t spent on the message and the action.', els: decor, alternatives: [
    { id: 'smaller', label: 'Smaller', description: 'At most 70% of its width.', tradeoff: 'Frees space for the message; the page may feel less rich.', edits: decor.map((el) => ({ el, styles: { 'max-width': '70%', height: 'auto' } })) },
    // Softening changes how loud the visual looks to people, but the measurement weighs images by size: Impact will
    // show little change, and that is said up front.
    { id: 'quiet', label: 'Softer', description: 'Opacity 75% and less saturation. The analysis weighs images by size, so expect little measured change.', tradeoff: 'Keeps the layout; the visual feels muted.', edits: decor.map((el) => ({ el, styles: { opacity: '0.75', filter: 'saturate(0.7)' } })) },
  ] });
  // ---- typography
  const tf = (id: string) => s.t?.flags.find((f) => f.id === id);
  const lead = tf('tp-leading'); if (lead) out.push({ id: 'leading', title: lead.title, source: 'tp-leading', category: 'typography', why: lead.why, els: lead.els, alternatives: [
    { id: '1.5', label: 'Line height 1.5', description: 'The usual comfortable setting for running text.', tradeoff: 'Paragraphs get about 15% taller.', edits: lead.els.map((el) => ({ el, styles: { 'line-height': '1.5' } })) },
    { id: '1.6', label: 'Line height 1.6', description: 'Airier, for long reading.', tradeoff: 'Paragraphs get about 25% taller.', edits: lead.els.map((el) => ({ el, styles: { 'line-height': '1.6' } })) }] });
  const meas = tf('tp-measure'); if (meas) out.push({ id: 'measure', title: meas.title, source: 'tp-measure', category: 'typography', why: meas.why, els: meas.els, alternatives: [
    { id: '65ch', label: 'About 65 characters a line', description: 'max-width: 65ch.', tradeoff: 'More white space beside the text on wide screens.', edits: meas.els.map((el) => ({ el, styles: { 'max-width': '65ch' } })) },
    { id: '75ch', label: 'About 75 characters a line', description: 'max-width: 75ch.', tradeoff: 'Closer to the original width; still comfortable.', edits: meas.els.map((el) => ({ el, styles: { 'max-width': '75ch' } })) }] });
  const cen = tf('tp-centred'); if (cen) out.push({ id: 'centred', title: cen.title, source: 'tp-centred', category: 'typography', why: cen.why, els: cen.els, alternatives: [
    { id: 'left', label: 'Left-aligned', description: 'text-align: left.', tradeoff: 'Changes the look of a centred layout.', edits: cen.els.map((el) => ({ el, styles: { 'text-align': 'left' } })) }] });
  const caps = tf('tp-caps'); if (caps) out.push({ id: 'caps', title: caps.title, source: 'tp-caps', category: 'typography', why: caps.why, els: caps.els, alternatives: [
    { id: 'track', label: 'Letter spacing 0.06em', description: 'Opens up small capitals.', tradeoff: 'Labels get slightly wider.', edits: caps.els.map((el) => ({ el, styles: { 'letter-spacing': '0.06em' } })) }] });
  if (tf('tp-scale') && s.t) { const off = s.t.sizes.filter((x) => !x.onScale && x.proposed !== x.px); if (off.length) out.push({ id: 'scale', title: 'Text sizes don’t follow a scale', source: 'tp-scale', category: 'typography', why: tf('tp-scale')!.why, els: off.flatMap((x) => x.els).slice(0, 60), alternatives: [
    { id: 'proposed', label: `The proposed ${s.t.scale.ratioName} scale`, description: off.map((x) => `${x.px}→${x.proposed}px`).join(', '), tradeoff: 'Some text grows or shrinks by a pixel or two; layouts may shift slightly.', edits: off.flatMap((x) => x.els.slice(0, 40).map((el) => ({ el, styles: { 'font-size': `${x.proposed}px` } }))) }] }); }
  // ---- colour
  const kf = (id: string) => s.k?.flags.find((f) => f.id === id);
  const cc = kf('cl-cta-contrast'); if (cc && cc.els[0]) {
    const el = boxOf(cc.els[0]), n = node(el); const c = n ? win.getComputedStyle(n) : null; const f = c ? fillOf(c) : null;
    if (n && f) { const behind = backdrop(n.parentElement ?? n, win), fill = blend(f, behind); const darker = reachContrast(fill, behind, 3.1); const alts: Alternative[] = [];
      if (darker) alts.push({ id: 'darker', label: `Deeper fill (${hex(darker)})`, description: `Same hue, ${contrastRatio(darker, behind).toFixed(2)}:1 against the background.`, tradeoff: 'Shifts the brand colour for this button and adds a near-identical shade to the palette (the Colour analysis will point it out); better to deepen the token everywhere.', edits: [{ el, styles: { 'background-color': hex(darker), 'background-image': 'none', color: onFill(darker) } }] });
      alts.push({ id: 'border', label: 'Contrasting border', description: `Keeps the fill; adds a 2px ${onFill(behind)} border.`, tradeoff: 'Keeps the brand colour; the border can look heavy.', edits: [{ el, styles: { border: `2px solid ${onFill(behind)}` } }] });
      out.push({ id: 'cta-contrast', title: cc.title, source: 'cl-cta-contrast', category: 'colour', why: cc.why, els: [el], alternatives: alts }); }
  }
  const lk = kf('cl-links'); if (lk && lk.els.length) out.push({ id: 'links', title: lk.title, source: 'cl-links', category: 'colour', why: lk.why, els: lk.els, alternatives: [
    { id: 'underline', label: 'Underlined', description: 'text-decoration: underline.', tradeoff: 'The conventional cue; busier text.', edits: lk.els.map((el) => ({ el, styles: { 'text-decoration': 'underline', 'text-underline-offset': '2px' } })) },
    { id: 'weight', label: 'Underlined and semibold', description: 'Underline and weight 600.', tradeoff: 'Links stand out more than the text around them.', edits: lk.els.map((el) => ({ el, styles: { 'text-decoration': 'underline', 'font-weight': '600' } })) }] });
  // ---- components
  const pf = (id: string) => s.p?.flags.find((f) => f.id === id);
  const tg = pf('cp-targets'); if (tg) out.push({ id: 'targets', title: tg.title, source: 'cp-targets', category: 'components', why: tg.why, els: tg.els, alternatives: [
    { id: '24', label: 'At least 24×24px', description: 'The WCAG 2.5.8 minimum.', tradeoff: 'Small layout shifts around tiny controls.', edits: tg.els.map((el) => ({ el, styles: { 'min-width': '24px', 'min-height': '24px', display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center' } })) },
    { id: '44', label: 'At least 44×44px', description: 'Comfortable on touch screens.', tradeoff: 'Visibly larger controls; more layout change.', edits: tg.els.map((el) => ({ el, styles: { 'min-width': '44px', 'min-height': '44px', display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center' } })) }] });
  if (pf('cp-radius') && s.p) {
    const edits: Edit[] = [];
    for (const i of s.p.instances) { if (i.sig.radius === 999 || !['button', 'input', 'select', 'badge', 'card'].includes(i.type)) continue; const r = radii.find((x) => x.from.includes(i.sig.radius)); if (r && r.px !== i.sig.radius) edits.push({ el: i.el, styles: { 'border-radius': `${r.px}px` } }); }
    if (edits.length) out.push({ id: 'radius', title: pf('cp-radius')!.title, source: 'cp-radius', category: 'components', why: pf('cp-radius')!.why, els: edits.map((e) => e.el), alternatives: [{ id: 'tokens', label: `Radii ${radii.filter((r) => r.name !== 'pill').map((r) => `${r.px}px`).join(', ')}`, description: `${edits.length} components move to the nearest of the consolidated radii.`, tradeoff: 'Some corners change shape slightly.', edits }] });
  }
  const dup = pf('cp-duplicates'); if (dup && s.p) {
    const edits: Edit[] = [];
    for (const v of s.p.variants.filter((x) => x.mergeInto)) { const k = s.p.variants.find((x) => x.id === v.mergeInto)!; for (const el of v.els) edits.push({ el, styles: { ...(k.sig.bg ? { 'background-color': k.sig.bg, 'background-image': 'none' } : { 'background-color': 'transparent' }), color: k.sig.fg, ...(k.sig.border ? { border: `${k.sig.border.split(' ')[0]} solid ${k.sig.border.split(' ')[1]}` } : {}), 'border-radius': k.sig.radius === 999 ? '9999px' : `${k.sig.radius}px`, 'padding-left': `${k.sig.padX}px`, 'padding-right': `${k.sig.padX}px`, 'padding-top': `${k.sig.padY}px`, 'padding-bottom': `${k.sig.padY}px`, 'min-height': `${k.sig.height}px`, 'box-sizing': 'border-box', 'font-size': `${k.sig.fontSize}px`, 'font-weight': String(k.sig.weight) } }); }
    if (edits.length) out.push({ id: 'duplicates', title: dup.title, source: 'cp-duplicates', category: 'components', why: dup.why, els: edits.map((e) => e.el), alternatives: [{ id: 'merge', label: 'Merge into the main styles', description: `${edits.length} components take the style of the variant they nearly match.`, tradeoff: 'Small visual changes to the merged components.', edits }] });
  }
  const pad = pf('cp-padding'); if (pad && s.p) {
    const edits: Edit[] = [];
    const groups = new Map<string, typeof s.p.variants>(); for (const v of s.p.variants.filter((x) => !x.mergeInto && ['button', 'input', 'select', 'badge'].includes(x.type))) { const k = `${v.type}|${Math.round(v.sig.height / 4)}|${v.sig.fontSize}`; groups.set(k, [...(groups.get(k) ?? []), v]); }
    for (const vs of groups.values()) { if (vs.length < 2) continue; const lead = [...vs].sort((a, b) => b.count - a.count)[0]; for (const v of vs) if (Math.abs(v.sig.padX - lead.sig.padX) > 4) for (const el of v.els) edits.push({ el, styles: { 'padding-left': `${lead.sig.padX}px`, 'padding-right': `${lead.sig.padX}px` } }); }
    if (edits.length) out.push({ id: 'padding', title: pad.title, source: 'cp-padding', category: 'components', why: pad.why, els: edits.map((e) => e.el), alternatives: [{ id: 'lead', label: 'The most used padding per size', description: `${edits.length} components take the padding of the most used style of their size.`, tradeoff: 'Some buttons get narrower or wider.', edits }] });
  }
  // ---- composition
  if (s.c?.nearMisses.length) {
    const edits = s.c.nearMisses.slice(0, 20).map((m) => { const c = cs(m.el); return { el: m.el, styles: { 'margin-left': `${px(c?.marginLeft) - m.off}px` } }; });
    out.push({ id: 'align', title: 'Snap near-aligned edges to their line', source: 'co-align', category: 'composition', why: 'Edges a few pixels off a shared line look like mistakes and make the layout feel unsettled.', els: edits.map((e) => e.el), alternatives: [{ id: 'snap', label: 'Snap to the line', description: s.c.nearMisses.slice(0, 4).map((m) => `${Math.abs(m.off)}px ${m.off > 0 ? 'left' : 'right'}`).join(', ') + (s.c.nearMisses.length > 4 ? '…' : ''), tradeoff: 'Moves those elements by a few pixels.', edits }] });
  }
  if (s.c?.proximity.length) {
    const edits = s.c.proximity.slice(0, 12).map((p) => { const c = cs(p.heading); const half = Math.round(p.below / 2); return { el: p.heading, styles: { 'margin-top': `${px(c?.marginTop) + half}px`, 'margin-bottom': `${Math.max(0, px(c?.marginBottom) - half)}px` } }; });
    out.push({ id: 'proximity', title: 'Put headings with their content', source: 'co-proximity', category: 'composition', why: 'A heading closer to what is above it looks like it belongs to the wrong group.', els: edits.map((e) => e.el), alternatives: [{ id: 'group', label: 'Move the space above the heading', description: 'Half the gap below each heading moves above it.', tradeoff: 'Sections get a little more separation.', edits }] });
  }
  void parseRgb;
  return out.filter((p) => p.alternatives.length && p.alternatives.some((a) => a.edits.length));
}
