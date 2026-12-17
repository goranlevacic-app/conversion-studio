import { describe, it, expect } from 'vitest';
import { beforeAfter, projectSummarySection } from '../src/reports/project';
import type { DecisionRecord, ExperimentRecord } from '../src/decisions/store';
import type { Finding } from '../src/evidence/finding';
import type { RecheckResult } from '../src/audit/recheck';

const f = (page: string, rule: string, severity: Finding['severity'] = 'major'): Finding => ({ key: `audit:${page}:${rule}`, source: { kind: 'audit', refId: page, label: page }, rule, title: `${rule} problem`, category: 'x', severity, evidence: 'measured', problem: '', recommendation: `fix ${rule}` });
const dec: DecisionRecord = { id: 'd1', title: 'Raise contrast', rationale: 'hard to read', findings: [f('home', 'contrast')], status: 'shipped', history: [], createdAt: '', updatedAt: '' };
const rc: Record<string, RecheckResult> = { 'audit:home:contrast': { key: 'audit:home:contrast', captureId: 'home', ruleId: 'contrast', title: '', at: '2026-12-10T00:00:00Z', status: 'fixed', before: { devices: [], evidence: [] }, after: { devices: [], evidence: [] }, overall: [72, 80], edits: 1, route: 'extension' } };
const exp = { id: 'e1', decisionId: 'd1', name: 'Contrast test', design: 'ab', status: 'done', outcome: 'winner', arms: [{ name: 'Control', visitors: 1000, conversions: 30 }, { name: 'Variant B', visitors: 1000, conversions: 40 }], hypothesis: { change: '', audience: '', metric: '', expected: '' }, plan: {}, createdAt: '' } as unknown as ExperimentRecord;

describe('project report', () => {
  it('gives each decision its measured before/after', () => {
    const ba = beforeAfter(dec, rc, [exp]);
    expect(ba[0]).toMatch(/^Fixed: no longer found on home .* page score 72 → 80\. Measured\.$/);
    expect(ba[1]).toBe('A/B test “Contrast test”: Control 3.00% → Variant B 4.00% (winner)');
  });
  it('summarises across pages before the appendices', () => {
    const html = projectSummarySection({ name: 'Shop', goal: 'More trials', pages: [{ id: 'home', title: 'Home', overall: 80, anchor: 'page-home' }, { id: 'p', title: 'Pricing', overall: 60, anchor: 'page-p' }], flows: [],
      findings: [f('home', 'contrast'), f('p', 'contrast'), f('p', 'lang', 'critical'), f('p', 'note', 'info')], decisions: [dec], experiments: [exp], rechecks: rc, tests: [] });
    expect(html).toMatch(/<b style="color:#b45309">70<\/b><small>average design score/);
    expect(html).toMatch(/<b>2<\/b><small>open findings \(1 critical, 1 major\)/);
    expect(html.indexOf('lang problem')).toBeLessThan(html.indexOf('contrast problem'));
    expect(html).toMatch(/href="#page-p">Page: Pricing/);
  });
});
