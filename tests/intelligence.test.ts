import { describe, it, expect } from 'vitest';
import { weigh, type Context } from '../src/decisions/intelligence';
import type { DecisionRecord, ExperimentRecord } from '../src/decisions/store';
import type { Finding } from '../src/evidence/finding';

const f = (key: string, o: Partial<Finding> = {}): Finding => ({ key, source: { kind: 'audit', refId: 'c1', label: 'Checkout' }, rule: key, title: `Problem ${key}`, category: 'ux', severity: 'major', evidence: 'measured', problem: 'p', recommendation: 'r', urls: ['https://shop.test/checkout'], ...o });
const dec = (o: Partial<DecisionRecord> = {}): DecisionRecord => ({ id: 'd1', title: 'Fix it', rationale: '', findings: [f('a'), f('b')], status: 'accepted', history: [{ at: '2026-11-01T00:00:00Z', status: 'proposed' }], createdAt: '', updatedAt: '', ...o });
const ctx = (o: Partial<Context> = {}): Context => ({ current: [f('a')], sources: new Set(['c1']), experiments: [], datasets: [{ id: 's', name: 'GA4', importedAt: '', mapping: '', skipped: 0, rows: [{ path: '/checkout', sessions: 3000, conversions: 900 }, { path: '/', sessions: 7000 }] }], monitors: [], decisions: [], now: Date.parse('2026-12-07T00:00:00Z'), ...o });

describe('evidence for and against a decision', () => {
  it('separates still-detected, no-longer-detected and traffic', () => {
    const p = weigh(dec(), ctx());
    expect(p.filter((x) => x.side === 'for').map((x) => x.text)).toEqual(['Still detected: Problem a (major, measured), priority 15.', '/checkout had 3,000 sessions, 30.0% of “GA4”, 30.00% converted.']);
    expect(p.find((x) => x.side === 'against')!.text).toMatch(/No longer detected on Checkout: “Problem b”/);
  });
  it('flags judgement-only reasons, low traffic, shipped without a test and conflicting decisions', () => {
    const d = dec({ status: 'shipped', findings: [f('a', { evidence: 'heuristic' })], history: [{ at: '2026-11-01T00:00:00Z', status: 'proposed' }, { at: '2026-11-17T00:00:00Z', status: 'shipped' }] });
    const other = dec({ id: 'd2', title: 'Other fix', status: 'proposed' });
    const p = weigh(d, ctx({ datasets: [{ id: 's', name: 'GA4', importedAt: '', mapping: '', skipped: 0, rows: [{ path: '/checkout', sessions: 10 }, { path: '/', sessions: 9990 }] }], decisions: [d, other] }));
    const texts = p.map((x) => `${x.side}: ${x.text}`);
    expect(texts).toContain('against: Based only on judgement findings, not on measurement or a standard.');
    expect(texts.some((t) => /^against: Few people see it: \/checkout had 10 sessions, 0.1%/.test(t))).toBe(true);
    expect(texts).toContain('open: Shipped 20 days ago with no experiment, so its effect hasn’t been measured.');
    expect(texts).toContain('open: Another decision addresses the same finding: “Other fix” (proposed). Check they don’t conflict.');
  });
  it('counts a significant A/B result for it, and a loss against it', () => {
    const ex = (arms: [number, number][]): ExperimentRecord => ({ id: 'x', name: 'Test', decisionId: 'd1', hypothesis: { change: '', audience: '', metric: '', expected: '' }, design: 'ab', plan: { baseline: 0.3, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 }, arms: arms.map(([v, c], i) => ({ name: i ? 'B' : 'A', visitors: v, conversions: c })), status: 'done', createdAt: '' });
    expect(weigh(dec(), ctx({ experiments: [ex([[5000, 1500], [5000, 1700]])] })).some((x) => x.side === 'for' && /Experiment “Test”/.test(x.text))).toBe(true);
    expect(weigh(dec(), ctx({ experiments: [ex([[5000, 1700], [5000, 1500]])] })).some((x) => x.side === 'against' && /Experiment “Test”/.test(x.text))).toBe(true);
    expect(weigh(dec(), ctx({ experiments: [ex([[100, 30], [100, 33]])] })).some((x) => x.side === 'open' && /Not enough data/.test(x.text))).toBe(true);
  });
  it('notices regressions a monitor saw after the decision shipped', () => {
    const run = (at: string, overall: number) => ({ at, overall, scores: {}, counts: { critical: 0, major: 0, minor: 0, info: 0 }, issues: [], perf: null });
    const d = dec({ status: 'shipped', history: [{ at: '2026-12-01T00:00:00Z', status: 'shipped' }] });
    const mon = { id: 'm', url: 'https://shop.test/checkout/', title: 'Checkout', sizes: [], every: 'daily' as const, runner: 'r', createdAt: '', runs: [run('2026-11-30T00:00:00Z', 80), run('2026-12-02T00:00:00Z', 70)] };
    expect(weigh(d, ctx({ monitors: [mon] })).find((x) => /monitor of Checkout/.test(x.text))!.text).toBe('After it shipped, the monitor of Checkout saw: Page score fell from 80 to 70 (2026-12-02).');
  });
});
