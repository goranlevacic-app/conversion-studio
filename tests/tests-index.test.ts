import { describe, it, expect } from 'vitest';
import { allTests, hypothesisSentence } from '../src/decisions/tests';
import type { ExperimentRecord } from '../src/decisions/store';
import type { Study } from '../src/paywall/testing';
import type { Paywall } from '../src/paywall/types';

const exp = (id: string, design: 'ab' | 'before-after', status: ExperimentRecord['status'], projectId = 'p1'): ExperimentRecord => ({
  id, projectId, name: `Exp ${id}`, hypothesis: { change: 'raise contrast', audience: 'all visitors', metric: 'sign-ups', expected: 'the button is easier to see' },
  design, plan: { baseline: 0.03, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 },
  arms: [{ name: 'A', visitors: 0, conversions: 0 }, { name: 'B', visitors: 0, conversions: 0 }], status, createdAt: '2026-12-01T00:00:00Z',
});
const study = (id: string, projectId = 'p1'): Study => ({ id, projectId, name: `Study ${id}`, aId: 'w1', bId: 'w2', task: 't', createdAt: Date.parse('2026-12-02'), sessions: [],
  hypothesis: { change: 'show monthly price', arm: 'B', metric: 'completion', direction: 'higher', reason: 'less sticker shock' } });
const pw = (id: string, measured?: Paywall['measured']) => ({ id, projectId: 'p1', name: `Design ${id}`, measured } as unknown as Paywall);

describe('one list of tests', () => {
  it('gathers experiments, studies with people and live results for one project', () => {
    const t = allTests('p1', [exp('1', 'ab', 'draft'), exp('2', 'before-after', 'running'), exp('x', 'ab', 'draft', 'p2')], [study('s'), study('o', 'p2')],
      [pw('w1', { visitors: 1000, conversions: 50, metric: 'Trial starts', source: 'Stripe export', period: 'Nov', updatedAt: Date.parse('2026-12-03') }), pw('w2')]);
    expect(t.map((x) => x.kind)).toEqual(['live', 'people', 'ab', 'before-after']);
    expect(t.find((x) => x.kind === 'people')!.hypothesis).toBe('If we show monthly price for version B, then completion rate will be higher than A because less sticker shock.');
    expect(t.find((x) => x.kind === 'ab')!.status).toBe('Planned');
    expect(t.find((x) => x.kind === 'live')!.result).toMatch(/Design w1: 5.0% trial starts \(Stripe export\)/);
    expect(t.find((x) => x.kind === 'people')!.home).toBe('paywall-test');
  });
  it('writes every hypothesis as one sentence', () => {
    expect(hypothesisSentence({ change: 'raise contrast', who: 'all visitors', then: 'sign-ups will change', because: 'it is easier to see' })).toBe('If we raise contrast for all visitors, then sign-ups will change because it is easier to see.');
  });
});
