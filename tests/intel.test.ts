// Design Intelligence: the design quality categories and the intended-vs-predicted comparison. The hierarchy
// prediction itself needs a laid-out page, so it is tested in e2e (scenario `intel`) and on real pages
// (bench/hierarchy.mjs).
import { describe, it, expect } from 'vitest';
import { designQuality, QUALITY, QUALITY_MAP } from '../src/intel/quality';
import { compareIntended, MODEL, type Hierarchy, type HElement } from '../src/intel/hierarchy';
import type { PageAudit } from '../src/audit/engine';
import type { Composition } from '../src/intel/composition';

const audit = (issues: { id: string; category: string; severity: string; measured?: boolean }[], passes: { id: string; category: string; measured?: boolean }[]) => ({
  issues: issues.map((i) => ({ ...i, title: i.id, measured: i.measured ?? true })), passes: passes.map((p) => ({ ...p, title: p.id, measured: p.measured ?? true, devices: [] })),
}) as unknown as PageAudit;
const el = (id: string, prominence: number): HElement => ({ el: id, kind: 'heading', label: id, box: { x: 0, y: 0, w: 10, h: 10 }, aboveFold: true, measured: { area: 100, gap: 0 }, factors: { size: 0, weight: 0, contrast: 0, colour: 0, isolation: 0, position: 0, kind: 0 }, prominence, tier: 1 });

describe('design quality', () => {
  it('has the twelve categories of the brief, and the model weights sum to 1', () => {
    expect(QUALITY.map((q) => q.label)).toEqual(['Visual hierarchy', 'Composition and balance', 'Typography', 'Colour and contrast', 'Layout and spacing', 'Component consistency', 'Design system maturity', 'Accessibility', 'Cognitive load', 'Interaction design', 'Responsive behaviour', 'Conversion readiness']);
    expect(Object.values(MODEL.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    for (const ids of Object.values(QUALITY_MAP)) for (const id of ids) expect(QUALITY.some((q) => q.id === id)).toBe(true);
  });
  it('scores from the audit’s checks, leaves thin categories unscored, and adds the predicted hierarchy', () => {
    const a = audit([{ id: 't-contrast', category: 'accessibility', severity: 'major' }], [{ id: 'col-palette', category: 'colour' }, { id: 'a-alt', category: 'accessibility' }, { id: 'ty-scale', category: 'typography' }, { id: 't-body', category: 'typography' }]);
    const q = designQuality(a);
    const by = Object.fromEntries(q.scores.map((s) => [s.id, s]));
    expect(by.colour.score).toBe(85); // t-contrast counts first in colour (−15) and col-palette passed
    expect(by.accessibility.score).toBe(93); // t-contrast counts second in accessibility (half of 15, rounded)
    expect(by.typography.score).toBe(100);
    expect(by.hierarchy.score).toBeNull();
    const h = { flags: [{ id: 'hi-competing', severity: 'minor', title: 'Two actions compete' }], passed: ['hi-flat', 'hi-headline', 'hi-cta-missed'] } as unknown as Hierarchy;
    const q2 = designQuality(a, h);
    const hi = q2.scores.find((s) => s.id === 'hierarchy')!;
    expect(hi.score).toBe(94); expect(hi.measured).toBe(0); // predictions, not measurements
    expect(q2.withHierarchy).toBe(true);
  });
  it('adds composition findings: measured ones as measured, judged ones as judged', () => {
    const a = audit([], [{ id: 'l-align', category: 'layout' }]);
    const c = { flags: [{ id: 'co-proximity', severity: 'major', measured: true, title: 'Headings away from their content' }, { id: 'co-density', severity: 'minor', measured: false, title: 'Crowded' }], passed: ['co-align', 'co-rhythm', 'co-balance'] } as unknown as Composition;
    const q = designQuality(a, null, c);
    const comp = q.scores.find((s) => s.id === 'composition')!, cog = q.scores.find((s) => s.id === 'cognitive')!;
    expect(comp.score).not.toBeNull(); expect(comp.score!).toBeLessThan(100);
    expect(cog.score).not.toBeNull();
    for (const id of ['co-align', 'co-rhythm', 'co-proximity', 'co-balance', 'co-density', 'co-sections', 'co-floor']) expect(QUALITY_MAP[id]?.length).toBeGreaterThan(0);
  });
});

describe('intended order against the prediction', () => {
  it('ranks the chosen elements by predicted prominence and gives Spearman’s rho', () => {
    const h = { elements: [el('a', 100), el('b', 80), el('c', 60), el('d', 40)] } as unknown as Hierarchy;
    expect(compareIntended(h, ['a', 'b', 'c', 'd']).rho).toBe(1);
    expect(compareIntended(h, ['d', 'c', 'b', 'a']).rho).toBe(-1);
    const r = compareIntended(h, ['b', 'a', 'c']);
    expect(r.rows.map((x) => [x.el, x.intended, x.predicted])).toEqual([['b', 1, 2], ['a', 2, 1], ['c', 3, 3]]);
    expect(r.rho).toBe(0.5);
    expect(compareIntended(h, ['a', 'b']).rho).toBeNull();
  });
});
