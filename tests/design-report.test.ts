// The full report's roadmap, testing plan and design section, without a browser (no page copy needed).
import { describe, it, expect } from 'vitest';
import { quadrantOf, testingPlan, sampleTable, designSection, roadmapOf, type RoadItem } from '../src/reports/design';

const item = (p: Partial<RoadItem>): RoadItem => ({ title: 'T', source: 'audit', area: 'Colour', impact: 'high', effort: 'low', estimated: false, measured: true, fix: 'Raise contrast.', validate: '', why: 'It is hard to read.', standard: false, ...p });

describe('full design report', () => {
  it('places items by effort and impact', () => {
    expect(quadrantOf({ impact: 'high', effort: 'low' })).toBe('quick');
    expect(quadrantOf({ impact: 'medium', effort: 'low' })).toBe('quick');
    expect(quadrantOf({ impact: 'high', effort: 'high' })).toBe('major');
    expect(quadrantOf({ impact: 'low', effort: 'low' })).toBe('fill');
    expect(quadrantOf({ impact: 'medium', effort: 'medium' })).toBe('later');
  });
  it('verifies standard requirements by re-auditing and tests judgements with people and traffic', () => {
    const t = testingPlan([item({ title: 'Contrast', standard: true }), item({ title: 'Main action', area: 'Visual hierarchy', measured: false, source: 'design', validate: 'Measured: prominence.', fix: 'Fill the main button.' }), item({ title: 'Later', impact: 'low', effort: 'high' })], 'signup');
    expect(t.map((x) => [x.title, x.kind])).toEqual([['Contrast', 'verify'], ['Main action', 'experiment']]);
    expect(t[1].hypothesis).toBe('If we fill the main button, then sign-up or trial-start rate improves, because it is hard to read.');
    expect(t[1].method).toMatch(/^First a five-second or first-click test .* Then an A\/B test .* Measured: prominence\.$/);
  });
  it('computes sample sizes from the standard formula', () => {
    const r = sampleTable().find((x) => x.baseline === 0.05)!;
    expect(r.lifts[0].perVariant).toBeGreaterThan(31000); expect(r.lifts[0].perVariant).toBeLessThan(31500);
  });
  it('without a page copy, says so and still gives the roadmap from the audit', () => {
    const audit = { issues: [{ id: 'a-x', title: 'Low contrast', category: 'colour', severity: 'major', impact: 'high', effort: 'low', measured: true, basis: 'standard', recommendation: 'Darken it.', problem: 'Hard to read.', evidence: [], where: '', devices: [], boxes: {}, estimate: '', why: '', scope: 'page' }] } as never;
    const road = roadmapOf(audit, null);
    const html = designSection(null, road, testingPlan(road, null));
    expect(html).toMatch(/No copy of this page to analyse/);
    expect(html).toMatch(/Quick wins/);
    expect(html).toMatch(/Verify by re-auditing/);
  });
});
