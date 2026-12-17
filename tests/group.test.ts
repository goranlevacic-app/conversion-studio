import { describe, it, expect } from 'vitest';
import { groupOpportunities } from '../src/decisions/group';
import type { Opportunity } from '../src/decisions/data';

const op = (page: string, rule: string, points: number, score: number | null, title = `${rule} problem`): Opportunity => ({
  finding: { key: `audit:${page}:${rule}`, source: { kind: 'audit', refId: page, label: page }, rule, title, category: 'x', severity: 'major', evidence: 'measured', problem: '', recommendation: '' },
  priority: { points, formula: `${points}` } as Opportunity['priority'], reach: null, score, formula: `f${score}`,
});

describe('grouped backlog', () => {
  it('makes one row per rule across pages, keeping each page', () => {
    const g = groupOpportunities([op('home', 'contrast', 15, 4), op('pricing', 'contrast', 15, 2.5), op('home', 'lang', 30, null)]);
    expect(g).toHaveLength(2);
    const c = g.find((x) => x.key === 'audit:contrast')!;
    expect(c.items.map((x) => x.finding.source.label)).toEqual(['home', 'pricing']);
    expect(c.score).toBe(6.5);
    expect(c.formula).toMatch(/4 \+ 2.5 = 6.5/);
  });
  it('keeps the highest priority and orders by opportunity, then priority', () => {
    const g = groupOpportunities([op('a', 'r1', 6, null), op('b', 'r1', 30, null), op('a', 'r2', 15, 1)]);
    expect(g[0].key).toBe('audit:r2');
    expect(g[1].points).toBe(30);
    expect(g[1].lead.finding.source.label).toBe('b');
  });
  it('does not merge different sources with the same rule id', () => {
    const a = op('a', 'r', 6, null); const b = { ...op('b', 'r', 6, null) }; b.finding = { ...b.finding, key: 'flow:b:r', source: { kind: 'flow', refId: 'b', label: 'b' } };
    expect(groupOpportunities([a, b])).toHaveLength(2);
  });
});
