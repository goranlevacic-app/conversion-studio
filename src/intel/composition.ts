// Composition and layout, measured on the rendered page: the sections and how they meet, the column grid
// and the edges that almost line up with it, the distribution of visual weight (balance), whitespace and
// density, the vertical spacing rhythm, and grouping by proximity (whether headings sit with their content).
//
// What is measured (positions, gaps, coverage, which edges line up) is exact. What is judged — that a
// lopsided first screen or a crowded section is a problem — uses stated thresholds (LIMITS), and every
// finding says which kind it is.
import { fillOf, type HElement, type Hierarchy } from './hierarchy';

type Box = { x: number; y: number; w: number; h: number };
export interface Section { el: string; label: string; box: Box; background: string; padTop: number | null; padBottom: number | null; coverage: number; elements: number }
export interface Grid { columns: number; gutter: number; left: number; width: number; explained: number; checked: number }
export interface NearMiss { el: string; label: string; edge: 'left' | 'right'; off: number; line: number; lineUses: number }
export interface Gap { from: string; to: string; y: number; x: number; px: number; onScale: boolean }
export interface Balance { cx: number; cy: number; offsetX: number; leftShare: number; cells: number[][]; cols: number; rows: number; aboveFoldShare: number }
export interface CFlag {
  id: 'co-align' | 'co-grid' | 'co-rhythm' | 'co-proximity' | 'co-balance' | 'co-density' | 'co-sections' | 'co-floor' | 'co-padding';
  severity: 'major' | 'minor'; measured: boolean;
  title: string; evidence: string; why: string; fix: string; alternatives: string[]; validate: string;
  els: string[];
}
export interface Composition {
  sections: Section[]; grid: Grid | null; lines: { x: number; uses: number }[]; nearMisses: NearMiss[];
  gaps: Gap[]; rhythm: { base: number; onScale: number; distinct: number; values: { px: number; count: number }[] };
  proximity: { heading: string; label: string; above: number; below: number }[];
  balance: Balance; density: { firstScreen: number };
  flags: CFlag[]; passed: CFlag['id'][];
  container: { left: number; right: number };
  viewport: { w: number; h: number }; page: { w: number; h: number };
}

/** Thresholds for the judged checks. */
export const LIMITS = {
  /** Distance (px) at which two edges "almost" line up: more than this is aligned, less than `nearMax` is a near miss. */
  aligned: 1, nearMax: 6,
  /** A grid explains the layout when at least this share of block edges sit on its columns. */
  gridExplains: 0.6,
  /** Spacing rhythm: share of vertical gaps (2px and more) that are multiples of the base unit. */
  rhythmShare: 0.7,
  /** First-screen centre of visual weight further than this from the centre (share of half the width). */
  balanceOffset: 0.35,
  /** Share of the first screen covered by content above which it is crowded. */
  crowded: 0.62,
  /** Section padding (top or bottom) varying by more than this factor between full sections. */
  paddingRatio: 2.5,
  /** A section boundary this close to the fold, with nothing of the next section showing, is a false floor. */
  floorBand: 48,
} as const;

const near = (a: number, b: number, t: number) => Math.abs(a - b) <= t;
const name = (e: { label: string }) => `“${e.label.slice(0, 40)}”`;
const colourKey = (c: ReturnType<typeof fillOf>) => (c && c[3] > 0.02 ? `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})` : 'transparent');

/** Full-width bands of the page, found by unwrapping single wrappers from the body down. */
function sectionsOf(doc: Document, win: Window, pageW: number): HTMLElement[] {
  const vis = (e: Element) => { const cs = win.getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const bands = (el: Element): HTMLElement[] => Array.from(el.children).filter((c): c is HTMLElement => c instanceof (win as unknown as typeof globalThis).HTMLElement && vis(c) && !!c.getAttribute('data-cs-id')).filter((c) => { const r = c.getBoundingClientRect(); return r.width >= pageW * 0.9 && r.height >= 40; });
  let cur: Element = doc.body;
  for (let i = 0; i < 12; i++) {
    const b = bands(cur);
    if (b.length >= 2) {
      // Split a very tall band once more if it is itself made of bands (a <main> holding the page's sections).
      return b.flatMap((x) => { const inner = bands(x); return x.getBoundingClientRect().height > win.innerHeight * 1.5 && inner.length >= 2 ? inner : [x]; });
    }
    if (b.length === 1) cur = b[0]; else break;
  }
  return [];
}

/** Text as it is inked (line boxes), other elements as their box. */
function inkBoxes(doc: Document, e: HElement): Box[] {
  if (e.kind !== 'heading' && e.kind !== 'text' && e.kind !== 'link') return [e.box];
  const el = doc.querySelector(`[data-cs-id="${e.el}"]`); if (!el) return [e.box];
  const r = doc.createRange(); r.selectNodeContents(el);
  const sx = doc.defaultView!.scrollX, sy = doc.defaultView!.scrollY;
  const rects = Array.from(r.getClientRects()).filter((q) => q.width > 1 && q.height > 1).map((q) => ({ x: q.left + sx, y: q.top + sy, w: q.width, h: q.height }));
  return rects.length ? rects : [e.box];
}
/** Share of an area covered by boxes, on an 8px grid. */
function coverage(area: Box, boxes: Box[]): number {
  const s = 8, cols = Math.max(1, Math.ceil(area.w / s)), rows = Math.max(1, Math.ceil(area.h / s));
  if (cols * rows > 400_000) return 0;
  const g = new Uint8Array(cols * rows);
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor((b.x - area.x) / s)), x1 = Math.min(cols, Math.ceil((b.x + b.w - area.x) / s));
    const y0 = Math.max(0, Math.floor((b.y - area.y) / s)), y1 = Math.min(rows, Math.ceil((b.y + b.h - area.y) / s));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * cols + x] = 1;
  }
  let n = 0; for (const v of g) n += v; return n / g.length;
}
/** Is the element's left (or right) edge on its own container's inner edge, or centred in it? Then it follows its container, not the page grid. */
function followsContainer(doc: Document, win: Window, id: string): boolean {
  const el = doc.querySelector(`[data-cs-id="${id}"]`); if (!el) return false;
  const r = el.getBoundingClientRect();
  for (let a = el.parentElement, i = 0; a && a !== doc.body && i < 6; a = a.parentElement, i++) {
    const p = a.getBoundingClientRect(), cs = win.getComputedStyle(a);
    if (p.width - r.width < 2) continue;
    const inL = p.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), inR = p.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
    if (near(r.left, inL, 1.5) || near(r.right, inR, 1.5) || near(r.left + r.width / 2, (inL + inR) / 2, 1.5)) return true;
  }
  return false;
}

export function analyseComposition(doc: Document, win: Window, h: Hierarchy): Composition {
  const vw = win.innerWidth, vh = win.innerHeight, pageW = doc.documentElement.scrollWidth, pageH = doc.documentElement.scrollHeight;
  const els = h.elements.filter((e) => e.box.w < pageW * 0.95);
  const blocks = els.filter((e) => e.kind !== 'icon' && e.box.w >= 24);
  const flags: CFlag[] = []; const passed: CFlag['id'][] = [];

  // ---- container: the left and right edges most content shares
  const edgeCount = (xs: number[]) => { const m = new Map<number, number>(); for (const x of xs) { const k = Math.round(x); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const lefts = edgeCount(blocks.map((e) => e.box.x)), rights = edgeCount(blocks.map((e) => e.box.x + e.box.w));
  const common = (m: Map<number, number>, pick: (a: number, b: number) => number) => [...m].filter(([, n]) => n >= 3).map(([x]) => x).reduce((a, b) => pick(a, b), NaN);
  let left = common(lefts, Math.min), right = common(rights, Math.max);
  if (!Number.isFinite(left)) left = Math.min(...blocks.map((e) => e.box.x), vw);
  if (!Number.isFinite(right) || right - left < 100) right = Math.max(...blocks.map((e) => e.box.x + e.box.w), 0);
  const W = right - left;

  // ---- alignment lines and near misses
  const lineMap = new Map<number, number>();
  for (const e of blocks) for (const x of [e.box.x, e.box.x + e.box.w]) { const k = Math.round(x); lineMap.set(k, (lineMap.get(k) ?? 0) + 1); }
  // Merge counts of edges within 1px into one line.
  const lines = [...lineMap].sort((a, b) => a[0] - b[0]).reduce<{ x: number; uses: number }[]>((acc, [x, n]) => { const l = acc[acc.length - 1]; if (l && x - l.x <= 1) { l.uses += n; if (n > 1) l.x = l.uses > n ? l.x : x; } else acc.push({ x, uses: n }); return acc; }, []).filter((l) => l.uses >= 3);
  // Near misses: left edges (where stacked content starts) a few pixels off a line that nearby blocks share.
  // Items in a row (navigation, tags) are placed by their neighbours' widths, so they are left out.
  const nearMisses: NearMiss[] = [];
  const inRow = (id: string) => { const el = doc.querySelector(`[data-cs-id="${id}"]`), p = el?.parentElement; if (!p) return false; const cs = win.getComputedStyle(p); return (/flex/.test(cs.display) && !/column/.test(cs.flexDirection) && p.children.length >= 3) || /inline/.test(win.getComputedStyle(el!).display); };
  for (const e of blocks) {
    const x = e.box.x;
    const local = blocks.filter((b) => b !== e && Math.abs(b.box.y - e.box.y) <= 600);
    const used = (lx: number) => local.filter((b) => near(b.box.x, lx, 1)).length;
    if (local.some((b) => near(b.box.x, x, LIMITS.aligned + 0.5))) continue;
    const l = lines.map((q) => ({ q, d: x - q.x, n: used(q.x) })).filter(({ d, n }) => n >= 3 && Math.abs(d) > LIMITS.aligned + 0.5 && Math.abs(d) <= LIMITS.nearMax).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
    if (l && !inRow(e.el) && !followsContainer(doc, win, e.el)) nearMisses.push({ el: e.el, label: e.label, edge: 'left', off: Math.round(l.d), line: l.q.x, lineUses: l.n });
  }
  const missEls = [...new Set(nearMisses.map((m) => m.el))];
  if (missEls.length) flags.push({ id: 'co-align', severity: missEls.length >= 6 ? 'major' : 'minor', measured: true, title: `${missEls.length} element${missEls.length === 1 ? '' : 's'} almost line up`, evidence: nearMisses.slice(0, 5).map((m) => `${name(m)}: ${m.edge} edge ${Math.abs(m.off)}px ${m.off > 0 ? 'right' : 'left'} of the line ${m.lineUses} nearby blocks start on (x=${m.line})`).join('; ') + (nearMisses.length > 5 ? `; and ${nearMisses.length - 5} more` : '') + '.', why: 'Edges a few pixels off look like mistakes; exact alignment is what makes a layout read as ordered.', fix: 'Move each edge onto the shared line (or give them the same container padding).', alternatives: ['If the offset is optical (a rounded or icon shape), keep it and note it as intended'], validate: 'Measured: re-run the analysis after the change; the list should be empty.', els: missEls });
  else if (lines.length) passed.push('co-align');

  // ---- column grid: the simplest grid of columns and gutters that explains most block edges
  let grid: Grid | null = null;
  // The grid is about the page's columns, not the text inside cards: the layout blocks are the boxes placed
  // directly in a container that spans the content width, plus the items of a wide row (cards side by side).
  const colBoxes = new Map<string, Box>();
  const boxOf = (el: Element): Box => { const r = el.getBoundingClientRect(); return { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height }; };
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('[data-cs-id]'))) {
    const p = el.parentElement; if (!p) continue;
    const b = boxOf(el), pb = boxOf(p);
    if (b.w < 40 || b.h < 24 || b.w >= W * 0.95 || pb.w < W * 0.9 || win.getComputedStyle(el).display === 'none') continue;
    if (b.x < left - 1 || b.x + b.w > right + 1) continue;
    colBoxes.set(el.getAttribute('data-cs-id')!, b);
    if (b.w >= W * 0.5) for (const k of Array.from(el.children)) { const kb = boxOf(k); if (kb.w >= 40 && kb.h >= 24 && kb.w < b.w * 0.9 && k.getAttribute('data-cs-id')) colBoxes.set(k.getAttribute('data-cs-id')!, kb); }
  }
  const gridBlocks = [...colBoxes.values()].filter((b) => b.x >= left - 1 && b.x + b.w <= right + 1 && b.w < W * 0.98 && b.w >= 40).map((box) => ({ box }));
  if (W >= 200 && gridBlocks.length >= 4) {
    const cand: Grid[] = [];
    const counts = W >= 900 ? [12, 8, 6, 4, 3, 2] : W >= 560 ? [8, 6, 4, 3, 2] : [4, 2];
    for (const c of counts) for (let g = 0; g <= 64; g += 2) {
      const cw = (W - (c - 1) * g) / c; if (cw < 24) continue;
      const starts = Array.from({ length: c }, (_, i) => left + i * (cw + g)), ends = starts.map((s) => s + cw);
      let hit = 0;
      for (const e of gridBlocks) { if (starts.some((s) => near(s, e.box.x, 2))) hit++; if (ends.some((s) => near(s, e.box.x + e.box.w, 2))) hit++; }
      cand.push({ columns: c, gutter: g, left, width: W, explained: hit / (gridBlocks.length * 2), checked: gridBlocks.length });
    }
    const best = Math.max(...cand.map((x) => x.explained));
    grid = cand.filter((x) => x.explained >= best - 0.03).sort((a, b) => a.columns - b.columns || a.gutter - b.gutter)[0] ?? null;
    if (grid && grid.explained < LIMITS.gridExplains && W >= 560) flags.push({ id: 'co-grid', severity: 'minor', measured: false, title: 'No column grid explains the layout', evidence: `The best fit, ${grid.columns} columns with ${grid.gutter}px gutters across ${Math.round(W)}px, puts ${Math.round(grid.explained * 100)}% of ${grid.checked} block edges on its columns (below ${LIMITS.gridExplains * 100}%).`, why: 'A shared grid keeps widths and edges consistent between sections, so the page reads as one design.', fix: `Place blocks on a ${grid.columns}-column grid (or the grid your design system uses); widths become multiples of a column.`, alternatives: ['A simpler grid (fewer columns) for marketing pages', 'Keep free placement for illustrations, but align text and actions'], validate: 'Measured: the share of edges on the grid after the change.', els: [] });
    else if (grid) passed.push('co-grid');
  }

  // ---- vertical rhythm: gaps between blocks stacked in the same column
  const sorted = [...blocks].sort((a, b) => a.box.y - b.box.y);
  const gaps: Gap[] = [];
  for (const a of sorted) {
    const below = sorted.filter((b) => b.box.y >= a.box.y + a.box.h - 1 && Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x) >= Math.min(a.box.w, b.box.w) * 0.5);
    const b = below[0]; if (!b) continue;
    const px = Math.round(b.box.y - (a.box.y + a.box.h));
    if (px < -8 || px > 240) continue;
    gaps.push({ from: a.el, to: b.el, y: a.box.y + a.box.h, x: Math.max(a.box.x, b.box.x), px: Math.max(0, px), onScale: false });
  }
  // Gaps under 2px are lines of the same block set as separate elements, not spacing decisions.
  const spaced = () => gaps.filter((g) => g.px >= 2);
  const shareOn = (u: number) => (spaced().length ? spaced().filter((g) => g.px % u <= 1 || u - (g.px % u) <= 1).length / spaced().length : 0);
  const base = [8, 4, 6, 5].map((u) => ({ u, s: shareOn(u) })).sort((a, b) => (b.s >= LIMITS.rhythmShare ? 1 : 0) - (a.s >= LIMITS.rhythmShare ? 1 : 0) || b.u - a.u || b.s - a.s)[0] ?? { u: 4, s: 0 };
  gaps.forEach((g) => { g.onScale = g.px % base.u <= 1 || base.u - (g.px % base.u) <= 1; });
  const valMap = new Map<number, number>(); for (const g of spaced()) valMap.set(g.px, (valMap.get(g.px) ?? 0) + 1);
  const values = [...valMap].map(([px, count]) => ({ px, count })).sort((a, b) => a.px - b.px);
  // Distinct values, counting gaps within 1px as one.
  const distinct = values.reduce<number[]>((acc, v) => (acc.length && v.px - acc[acc.length - 1] <= 1 ? acc : [...acc, v.px]), []).length;
  const rhythm = { base: base.u, onScale: Math.round(base.s * 100) / 100, distinct, values };
  if (spaced().length >= 8 && base.s < LIMITS.rhythmShare) flags.push({ id: 'co-rhythm', severity: 'minor', measured: true, title: 'Vertical spacing has no consistent rhythm', evidence: `${spaced().length} gaps between stacked blocks: ${Math.round(base.s * 100)}% are multiples of ${base.u}px, with ${distinct} different values (${values.slice(0, 10).map((v) => `${v.px}px×${v.count}`).join(', ')}${values.length > 10 ? '…' : ''}).`, why: 'Spacing from a small scale makes groups and their separations predictable; many one-off gaps make the page feel uneven.', fix: `Snap gaps to a scale of ${base.u}px steps (for example ${[1, 2, 3, 4, 6, 8, 12].map((k) => k * base.u).join(', ')}px) and use fewer of them.`, alternatives: ['Define spacing tokens and use them in the components'], validate: 'Measured: the share of gaps on the scale and the number of distinct values after the change.', els: gaps.filter((g) => !g.onScale).slice(0, 20).map((g) => g.to) });
  else if (spaced().length >= 8) passed.push('co-rhythm');

  // ---- grouping by proximity: a heading should sit closer to the content it introduces than to what's above
  const proximity: Composition['proximity'] = [];
  for (const hd of sorted.filter((e) => e.kind === 'heading' && e.label.replace(/[^\p{L}]/gu, '').length >= 3)) {
    const above = gaps.find((g) => g.to === hd.el), below = gaps.find((g) => g.from === hd.el);
    if (!above || !below || above.px > 200) continue;
    if (below.px >= above.px && below.px > 0) proximity.push({ heading: hd.el, label: hd.label, above: above.px, below: below.px });
  }
  if (proximity.length) flags.push({ id: 'co-proximity', severity: proximity.length >= 3 ? 'major' : 'minor', measured: true, title: `${proximity.length} heading${proximity.length === 1 ? ' sits' : 's sit'} as close to the content above as to their own`, evidence: proximity.slice(0, 5).map((p) => `${name(p)}: ${p.above}px above, ${p.below}px below`).join('; ') + '.', why: 'People group what is close together (Gestalt proximity); a heading that isn’t closer to its own content reads as belonging to the block above.', fix: 'Make the space above each heading clearly larger than the space below it (for example 2–3 times).', alternatives: ['Separate the groups with a divider or a background change'], validate: 'Measured: space above vs below each heading after the change.', els: proximity.map((p) => p.heading) });
  else if (sorted.some((e) => e.kind === 'heading')) passed.push('co-proximity');

  // ---- visual weight and balance (first screen)
  const cols = 12, rows = 8, cells = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  let wx = 0, wy = 0, wsum = 0, wAbove = 0, wAll = 0, wLeft = 0;
  for (const e of h.elements) {
    const w = (e.prominence / 100) ** 2 * Math.sqrt(e.box.w * e.box.h);
    wAll += w;
    if (e.box.y >= vh) continue;
    wAbove += w;
    const cx = e.box.x + e.box.w / 2, cy = Math.min(vh, e.box.y + e.box.h / 2);
    wx += w * cx; wy += w * cy; wsum += w; if (cx < left + W / 2) wLeft += w;
    const ci = Math.min(cols - 1, Math.max(0, Math.floor((cx / vw) * cols))), ri = Math.min(rows - 1, Math.max(0, Math.floor((cy / vh) * rows)));
    cells[ri][ci] += w;
  }
  const maxCell = Math.max(...cells.flat(), 1e-9);
  const balance: Balance = { cx: wsum ? wx / wsum : vw / 2, cy: wsum ? wy / wsum : vh / 2, offsetX: wsum ? (wx / wsum - (left + W / 2)) / (W / 2 || 1) : 0, leftShare: wsum ? wLeft / wsum : 0.5, cells: cells.map((r) => r.map((v) => Math.round((v / maxCell) * 100) / 100)), cols, rows, aboveFoldShare: wAll ? Math.round((wAbove / wAll) * 100) / 100 : 0 };
  if (Math.abs(balance.offsetX) > LIMITS.balanceOffset && W >= 560) flags.push({ id: 'co-balance', severity: 'minor', measured: false, title: `The first screen is weighted to the ${balance.offsetX < 0 ? 'left' : 'right'}`, evidence: `${Math.round(balance.leftShare * 100)}% of the first screen’s visual weight is in the left half; its centre is ${Math.round(Math.abs(balance.offsetX) * 100)}% of the half-width from the middle (judged beyond ${LIMITS.balanceOffset * 100}%). Weight = predicted prominence² × √area.`, why: 'A strongly one-sided screen can feel unstable, or leave the other side looking empty, unless the asymmetry leads the eye somewhere on purpose.', fix: `Give the ${balance.offsetX < 0 ? 'right' : 'left'} side a counterweight (an image, a key fact) or centre the main block.`, alternatives: ['Keep the asymmetry if it points at the main action, and say so in the design rationale'], validate: 'Judged: ask 5 people to describe the first screen; a five-second test shows whether the empty side is noticed.', els: [] });
  else passed.push('co-balance');

  // ---- sections, whitespace, transitions, false floor
  const secEls = sectionsOf(doc, win, pageW);
  const sections: Section[] = secEls.map((s) => {
    const r = s.getBoundingClientRect(), box = { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height };
    const inside = h.elements.filter((e) => e.box.y >= box.y - 1 && e.box.y + e.box.h <= box.y + box.h + 1);
    const top = inside.length ? Math.min(...inside.map((e) => e.box.y)) - box.y : null, bottom = inside.length ? box.y + box.h - Math.max(...inside.map((e) => e.box.y + e.box.h)) : null;
    return { el: s.getAttribute('data-cs-id')!, label: s.getAttribute('data-name') || s.getAttribute('aria-label') || s.querySelector('h1,h2,h3,.cs-t')?.textContent?.trim().slice(0, 50) || s.tagName.toLowerCase(), box, background: colourKey(fillOf(win.getComputedStyle(s))), padTop: top === null ? null : Math.round(top), padBottom: bottom === null ? null : Math.round(bottom), coverage: Math.round(coverage(box, inside.flatMap((e) => inkBoxes(doc, e))) * 100) / 100, elements: inside.length };
  });
  const full = sections.filter((s) => s.box.h >= 200 && s.padTop !== null && s.elements >= 2);
  const pads = full.flatMap((s) => [s.padTop!, s.padBottom!]).filter((p) => p >= 8);
  if (pads.length >= 4 && Math.max(...pads) / Math.min(...pads) > LIMITS.paddingRatio) flags.push({ id: 'co-padding', severity: 'minor', measured: false, title: 'Space at the top and bottom of sections varies widely', evidence: `Across ${full.length} sections the space between the section edge and its content ranges from ${Math.min(...pads)}px to ${Math.max(...pads)}px (${full.slice(0, 6).map((s) => `${s.label.slice(0, 24)}: ${s.padTop}/${s.padBottom}px`).join('; ')}).`, why: 'Consistent section spacing is a large part of a page’s rhythm; uneven spacing makes some sections feel cramped and others detached.', fix: 'Use one or two section spacing values (for example 64px and 96px on desktop) for every section.', alternatives: ['Vary it on purpose only to group related sections'], validate: 'Measured after the change: the range of section spacing.', els: full.map((s) => s.el) });
  else if (full.length >= 2) passed.push('co-padding');
  // Sections that run together: same background and no more space between them than inside them.
  const medianGap = (() => { const v = gaps.map((g) => g.px).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 24; })();
  const together: string[] = [];
  const real = sections.filter((s) => s.box.h >= 120);
  for (let i = 1; i < real.length; i++) {
    const a = real[i - 1], b = real[i];
    if (a.background !== b.background || a.padBottom === null || b.padTop === null) continue;
    if (a.padBottom + b.padTop <= medianGap * 1.5 && a.elements >= 2 && b.elements >= 2) together.push(b.el);
  }
  if (together.length) flags.push({ id: 'co-sections', severity: 'minor', measured: false, title: `${together.length} section boundar${together.length === 1 ? 'y doesn’t' : 'ies don’t'} show`, evidence: `Adjacent sections share a background and are separated by no more than 1.5× the page’s typical gap between blocks (${medianGap}px): ${together.map((id) => sections.find((s) => s.el === id)!.label.slice(0, 30)).join(', ')}.`, why: 'Without a visible break, people can’t tell where one topic ends and the next begins.', fix: 'Add space between the sections, or alternate their backgrounds, or add a divider.', alternatives: ['Merge them into one section if they are one topic'], validate: 'Judged: card sorting or a quick “how many sections are there?” question with 5 people.', els: together });
  else if (sections.length >= 2) passed.push('co-sections');
  // False floor: a full-width boundary right at the fold with nothing of the next section showing.
  const boundary = sections.find((s, i) => i > 0 && near(s.box.y, vh, LIMITS.floorBand) && s.background !== sections[i - 1].background);
  if (boundary && !h.elements.some((e) => e.box.y >= boundary.box.y && e.box.y < vh - 4) && pageH > vh * 1.3) flags.push({ id: 'co-floor', severity: 'minor', measured: false, title: 'The first screen looks complete (a false floor)', evidence: `A section with a different background starts at ${Math.round(boundary.box.y)}px, within ${LIMITS.floorBand}px of the end of the first screen (${vh}px), and none of its content shows above the fold.`, why: 'When a screen ends on a clean break, people can take it for the end of the page and not scroll.', fix: 'Let the next section’s heading or first item peek above the fold, or end the first screen mid-content.', alternatives: ['Add a visible cue to scroll'], validate: 'Measured with analytics: scroll depth past the first screen.', els: [boundary.el] });
  else if (sections.length >= 2) passed.push('co-floor');
  // Density of the first screen.
  const firstScreen = Math.round(coverage({ x: 0, y: 0, w: vw, h: vh }, h.elements.filter((e) => e.box.y < vh).flatMap((e) => inkBoxes(doc, e)).map((b) => b)) * 100) / 100;
  if (firstScreen > LIMITS.crowded) flags.push({ id: 'co-density', severity: 'minor', measured: false, title: 'The first screen is crowded', evidence: `Content covers ${Math.round(firstScreen * 100)}% of the first screen (text measured as its inked lines; judged crowded above ${LIMITS.crowded * 100}%).`, why: 'Whitespace is what separates groups and lets the main message stand out; without it everything competes.', fix: 'Move secondary content below the first screen, or increase spacing around the headline and main action.', alternatives: ['Shorten the copy in the first screen'], validate: 'Judged: a five-second test — can people say what the page offers?', els: [] });
  else passed.push('co-density');

  return { sections, grid, lines, nearMisses, gaps, rhythm, proximity, balance, density: { firstScreen }, flags, passed, container: { left, right }, viewport: { w: vw, h: vh }, page: { w: pageW, h: pageH } };
}

export const COMPOSITION_CHECK: Record<CFlag['id'], string> = {
  'co-align': 'Edges line up exactly', 'co-grid': 'A column grid explains the layout', 'co-rhythm': 'Vertical spacing follows a scale', 'co-proximity': 'Headings sit with their content',
  'co-balance': 'The first screen is balanced', 'co-density': 'The first screen has room to breathe', 'co-sections': 'Section boundaries are visible', 'co-floor': 'The first screen invites scrolling', 'co-padding': 'Section spacing is consistent',
};
