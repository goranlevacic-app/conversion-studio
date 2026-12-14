// Every Design Intelligence analysis run on one rendered copy, and the difference between two runs: the
// original and the edited copy. The difference says which design quality scores rose or fell, which findings
// were resolved or appeared (and in which categories), and how the key metrics moved, each with the reason.
//
// Both copies are measured the same way in the same browser, so the difference is measured; what it means for
// people (more clicks, faster reading) stays a prediction until the edited page is tested.
import { analyseHierarchy, type Hierarchy } from './hierarchy';
import { analyseComposition, type Composition } from './composition';
import { analyseTypography, type Typography } from './typography';
import { analyseColour, type Colour } from './colour';
import { analyseComponents, type Components } from './components';
import { analyseDecisions, type ContextInput, type DecisionReport } from './decisions';
import { designQuality, QUALITY, QUALITY_MAP, type Quality } from './quality';
import type { PageAudit } from '../audit/engine';

export interface Snapshot { h: Hierarchy; c: Composition | null; t: Typography | null; k: Colour | null; p: Components | null; d: DecisionReport | null; q: Quality; ms: number }
type Finding = { id: string; title: string; categories: string[]; els: string[] };

/** All analyses on one copy. `focus: false` skips the component focus test, which moves keyboard focus. */
export function analyseAll(doc: Document, win: Window, audit: PageAudit, url: string, ctx: ContextInput = {}, o: { focus?: boolean } = {}): Snapshot {
  const t0 = performance.now();
  const h = analyseHierarchy(doc, win);
  const safe = <T,>(f: () => T): T | null => { try { return f(); } catch { return null; } };
  const c = safe(() => analyseComposition(doc, win, h)), t = safe(() => analyseTypography(doc, win, h)), k = safe(() => analyseColour(doc, win, h)), p = safe(() => analyseComponents(doc, win, h, { focus: o.focus }));
  const d = safe(() => analyseDecisions(doc, win, { h, c, t, k, p }, url, ctx));
  return { h, c, t, k, p, d, q: designQuality(audit, h, c, t, k, p), ms: Math.round(performance.now() - t0) };
}

/** Every finding of a snapshot, with the quality categories it counts in. */
export function findingsOf(s: Snapshot): Finding[] {
  const out: Finding[] = [];
  const cats = (id: string, area?: string) => QUALITY_MAP[id] ?? QUALITY_MAP[id.replace(/-[^-]*$/, '')] ?? (area ? [area] : []);
  for (const f of s.h.flags) out.push({ id: f.id, title: f.title, categories: cats(f.id, 'hierarchy'), els: f.els });
  for (const f of s.c?.flags ?? []) out.push({ id: f.id, title: f.title, categories: cats(f.id, 'composition'), els: f.els });
  for (const f of s.t?.flags ?? []) out.push({ id: f.id, title: f.title, categories: cats(f.id, 'typography'), els: f.els });
  for (const f of s.k?.flags ?? []) out.push({ id: f.id, title: f.title, categories: cats(f.id, 'colour'), els: f.els });
  for (const f of s.p?.flags ?? []) out.push({ id: f.id, title: f.title, categories: cats(f.id, 'components'), els: f.els });
  return out;
}

export interface Metric { id: string; label: string; before: string; after: string; better: boolean | null; why: string }
export interface Diff {
  scores: { id: string; label: string; before: number | null; after: number | null; delta: number; resolved: string[]; added: string[]; changed: string[] }[];
  overall: { before: number | null; after: number | null };
  resolved: Finding[]; added: Finding[]; changed: { from: string; to: string; categories: string[] }[]; metrics: Metric[];
  /** Decision recommendations that went away or appeared (they explain, but don't count in, the scores). */
  decisions: { resolved: string[]; added: string[] };
}

const ord = (n: number | null) => (n === null ? 'not in the first' : `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`);
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function diffSnapshots(a: Snapshot, b: Snapshot): Diff {
  const fa = findingsOf(a), fb = findingsOf(b);
  const key = (f: Finding) => f.id;
  const resolved = fa.filter((f) => !fb.some((g) => key(g) === key(f)));
  const added = fb.filter((f) => !fa.some((g) => key(g) === key(f)));
  // The same finding with different evidence (“3 actions compete” becomes “2 actions compete”), or a different severity.
  const changed = fb.flatMap((f) => { const g = fa.find((x) => key(x) === key(f)); return g && g.title !== f.title ? [{ from: g.title, to: f.title, categories: f.categories }] : []; });
  const recs = (x: Snapshot) => (x.d?.decisions ?? []).flatMap((d) => d.recommendations.map((r) => `${r.id}\u0000${r.problem}`));
  const ra = recs(a), rb = recs(b);
  const decisions = { resolved: [...new Set(ra.filter((r) => !rb.includes(r)).map((r) => r.split('\u0000')[1]))], added: [...new Set(rb.filter((r) => !ra.includes(r)).map((r) => r.split('\u0000')[1]))] };
  const scores = QUALITY.map((cat) => {
    const x = a.q.scores.find((s) => s.id === cat.id)!, y = b.q.scores.find((s) => s.id === cat.id)!;
    return { id: cat.id, label: cat.label, before: x.score, after: y.score, delta: x.score === null || y.score === null ? 0 : y.score - x.score, resolved: resolved.filter((f) => f.categories.includes(cat.id)).map((f) => f.title), added: added.filter((f) => f.categories.includes(cat.id)).map((f) => f.title), changed: changed.filter((f) => f.categories.includes(cat.id)).map((f) => `\u201c${f.from}\u201d is now \u201c${f.to}\u201d`) };
  });
  // Key metrics, each with what moved it.
  const metrics: Metric[] = [];
  const rank = (s: Snapshot, id: string | undefined) => { if (!id) return null; const i = s.h.order.indexOf(id); return i < 0 ? null : i + 1; };
  const mainA = a.d?.decisions.find((x) => x.role === 'main-action'), mainB = b.d?.decisions.find((x) => x.role === 'main-action');
  if (mainA && mainB) {
    const ea = a.h.elements.find((e) => e.el === mainA.el), eb = b.h.elements.find((e) => e.el === mainB.el);
    if (ea && eb) {
      const ra = rank(a, ea.el), rb = rank(b, eb.el);
      const better = (rb ?? 99) < (ra ?? 99) ? true : (rb ?? 99) > (ra ?? 99) ? false : eb.prominence > ea.prominence + 2 ? true : eb.prominence < ea.prominence - 2 ? false : null;
      const moved = (['size', 'contrast', 'colour', 'isolation', 'weight'] as const).map((f) => ({ f, d: (eb.factors[f] ?? 0) - (ea.factors[f] ?? 0) })).filter((x) => Math.abs(x.d) >= 0.05).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      metrics.push({ id: 'main', label: `Main action (${mainB.label.slice(0, 24)})`, before: `prominence ${Math.round(ea.prominence)}, ${ord(ra)} in attention`, after: `prominence ${Math.round(eb.prominence)}, ${ord(rb)} in attention`, better,
        why: moved.length ? `Its ${moved.slice(0, 2).map((x) => `${x.f} ${x.d > 0 ? 'rose' : 'fell'}`).join(' and ')}${mainA.el !== mainB.el ? '; another action is now taken as the main one' : ''}.` : better === null ? 'No meaningful change.' : 'Other elements changed around it.' });
    }
  }
  const hlA = a.d?.decisions.find((x) => x.role === 'headline'), hlB = b.d?.decisions.find((x) => x.role === 'headline');
  if (hlA && hlB) { const ra = rank(a, hlA.el), rb = rank(b, hlB.el); metrics.push({ id: 'headline', label: 'Headline in the order of attention', before: ord(ra), after: ord(rb), better: (rb ?? 99) < (ra ?? 99) ? true : (rb ?? 99) > (ra ?? 99) ? false : null, why: (rb ?? 99) !== (ra ?? 99) ? 'Its prominence relative to the rest of the first screen changed.' : 'Unchanged.' }); }
  if (a.c && b.c) {
    const da = a.c.density.firstScreen, db = b.c.density.firstScreen;
    metrics.push({ id: 'density', label: 'First screen covered by content', before: pct(da), after: pct(db), better: Math.abs(db - da) < 0.01 ? null : da > 0.62 || db > 0.62 ? db < da : null, why: Math.abs(db - da) < 0.01 ? 'Unchanged.' : db > da ? 'More ink in the first screen (larger or added content).' : 'Less ink in the first screen.' });
    metrics.push({ id: 'rhythm', label: `Gaps on the ${b.c.rhythm.base}px spacing scale`, before: pct(a.c.rhythm.onScale), after: pct(b.c.rhythm.onScale), better: Math.abs(b.c.rhythm.onScale - a.c.rhythm.onScale) < 0.01 ? null : b.c.rhythm.onScale > a.c.rhythm.onScale, why: Math.abs(b.c.rhythm.onScale - a.c.rhythm.onScale) < 0.01 ? 'Unchanged.' : 'Spacing or sizes changed the gaps between blocks.' });
  }
  if (a.t && b.t) {
    metrics.push({ id: 'scale', label: 'Text sizes on one scale', before: `${pct(a.t.scale.fit)} of ${a.t.sizes.length}`, after: `${pct(b.t.scale.fit)} of ${b.t.sizes.length}`, better: b.t.scale.fit === a.t.scale.fit && b.t.sizes.length === a.t.sizes.length ? null : b.t.scale.fit > a.t.scale.fit || b.t.sizes.length < a.t.sizes.length, why: b.t.sizes.length !== a.t.sizes.length ? `${Math.abs(b.t.sizes.length - a.t.sizes.length)} size${Math.abs(b.t.sizes.length - a.t.sizes.length) === 1 ? '' : 's'} ${b.t.sizes.length < a.t.sizes.length ? 'fewer' : 'more'} in use.` : b.t.scale.fit !== a.t.scale.fit ? 'Sizes moved onto or off the scale.' : 'Unchanged.' });
    metrics.push({ id: 'contrast', label: 'Text below the contrast minimum', before: pct(a.t.lowContrast.share), after: pct(b.t.lowContrast.share), better: Math.abs(b.t.lowContrast.share - a.t.lowContrast.share) < 0.001 ? null : b.t.lowContrast.share < a.t.lowContrast.share, why: Math.abs(b.t.lowContrast.share - a.t.lowContrast.share) < 0.001 ? 'Unchanged.' : 'Text or background colours changed.' });
  }
  if (a.p && b.p) {
    const sa = a.p.variants.filter((v) => v.type === 'button' && !v.mergeInto).length, sb = b.p.variants.filter((v) => v.type === 'button' && !v.mergeInto).length;
    metrics.push({ id: 'buttons', label: 'Button styles', before: String(sa), after: String(sb), better: sa === sb ? null : sb < sa, why: sa === sb ? 'Unchanged.' : sb < sa ? 'Styles were merged.' : 'An edit created a new button style.' });
    metrics.push({ id: 'radii', label: 'Corner radii', before: String(a.p.radii.length), after: String(b.p.radii.length), better: a.p.radii.length === b.p.radii.length ? null : b.p.radii.length < a.p.radii.length, why: a.p.radii.length === b.p.radii.length ? 'Unchanged.' : 'Radii were changed on components.' });
  }
  metrics.push({ id: 'findings', label: 'Design findings', before: String(fa.length), after: String(fb.length), better: fa.length === fb.length ? (resolved.length || added.length ? null : null) : fb.length < fa.length, why: `${resolved.length} resolved, ${added.length} new.` });
  return { scores, overall: { before: a.q.overall, after: b.q.overall }, resolved, added, changed, metrics, decisions };
}
