// Design Intelligence, phase 7: the difference between the original and the edited copy says which scores
// moved and why (resolved, new and changed findings), and how the key metrics moved.
import { describe, it, expect } from 'vitest';
import { diffSnapshots, type Snapshot } from '../src/intel/reanalyse';
import { designQuality } from '../src/intel/quality';
import type { Hierarchy, HElement, Flag } from '../src/intel/hierarchy';
import type { PageAudit } from '../src/audit/engine';
import type { DecisionReport } from '../src/intel/decisions';

const audit = { issues: [], passes: [] } as unknown as PageAudit;
const el = (id: string, prominence: number, size: number): HElement => ({ el: id, kind: 'cta', label: 'Start free', box: { x: 0, y: 200, w: 100, h: 40 }, aboveFold: true, measured: { area: 4000, gap: 0 }, factors: { size, weight: 0.5, contrast: 0.5, colour: 0.5, isolation: 0.5, position: 0.5, kind: 1 }, prominence, tier: prominence >= 78 ? 1 : 2 });
const flag = (id: Flag['id'], title: string): Flag => ({ id, severity: 'major', title, evidence: '', why: '', fix: '', alternatives: [], els: ['m'] });
const snap = (prom: number, size: number, flags: Flag[], recs: string[]): Snapshot => {
  const all: Flag['id'][] = ['hi-competing', 'hi-cta-missed', 'hi-flat', 'hi-decor', 'hi-headline', 'hi-density'];
  const h = { elements: [el('m', prom, size), el('x', 100, 0.9)], order: prom > 90 ? ['m', 'x'] : ['x', 'h', 'm'], flags, passed: all.filter((id) => !flags.some((f) => f.id === id)), viewport: { w: 1440, h: 900 }, page: { w: 1440, h: 3000 }, model: {} } as unknown as Hierarchy;
  const d = { context: {}, notEvaluated: [], decisions: [{ id: 'd-main', role: 'main-action', el: 'm', els: ['m'], label: 'Start free', facts: [], intent: '', predicted: '', answers: [], status: 'concern', recommendations: recs.map((r) => ({ id: r, problem: r === 'main-prominence' ? 'The main action doesn’t lead the page' : r })) }] } as unknown as DecisionReport;
  return { h, c: null, t: null, k: null, p: null, d, q: designQuality(audit, h), ms: 1 };
};

describe('before and after', () => {
  const a = snap(62, 0.4, [flag('hi-cta-missed', 'The main action is easy to miss'), flag('hi-competing', '3 actions compete for first place')], ['main-prominence']);
  const b = snap(95, 0.7, [flag('hi-competing', '2 actions compete for first place')], []);
  const d = diffSnapshots(a, b);
  it('says which findings were resolved and which changed, by category', () => {
    expect(d.resolved.map((f) => f.id)).toEqual(['hi-cta-missed']);
    expect(d.added).toEqual([]);
    expect(d.changed[0]).toMatchObject({ from: '3 actions compete for first place', to: '2 actions compete for first place' });
    const hier = d.scores.find((s) => s.id === 'hierarchy')!;
    expect(hier.delta).toBeGreaterThan(0);
    expect(hier.resolved).toContain('The main action is easy to miss');
    expect(hier.changed[0]).toMatch(/is now/);
  });
  it('explains how the main action moved', () => {
    const m = d.metrics.find((x) => x.id === 'main')!;
    expect(m.better).toBe(true);
    expect(m.before).toMatch(/prominence 62, 3rd/);
    expect(m.after).toMatch(/prominence 95, 1st/);
    expect(m.why).toMatch(/size rose/);
  });
  it('lists decision recommendations that are no longer needed', () => {
    expect(d.decisions.resolved).toEqual(['The main action doesn’t lead the page']);
  });
});
