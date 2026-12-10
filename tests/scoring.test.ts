import { describe, it, expect, beforeEach } from 'vitest';
import { scoreDimensions, dimsOf, confidenceOf, DIMENSIONS, RULE_DIMS, type CheckInput } from '../src/scoring/dimensions';
import { weightedOverall, weightsFor, setWeights, PRESETS, isBalanced } from '../src/scoring/weights';
import type { AuditCategory } from '../src/audit/engine';

const all = new Set<AuditCategory>(['visual', 'typography', 'colour', 'layout', 'components', 'ux', 'navigation', 'accessibility', 'responsive', 'content', 'conversion', 'performance']);
const f = (rule: string, area: AuditCategory, severity: CheckInput['severity'], measured = true): CheckInput => ({ rule, area, title: rule, measured, severity });
const p = (rule: string, area: AuditCategory, measured = true): CheckInput => ({ rule, area, title: rule, measured });

describe('scoring dimensions', () => {
  it('maps checks to a primary dimension (full penalty) and secondary ones (half)', () => {
    expect(dimsOf('cta-contrast', 'conversion')).toEqual(['accessibility', 'conversion']);
    expect(dimsOf('r-overlay-cookie', 'responsive')).toEqual(['responsive', 'usability']);
    expect(dimsOf('something-new', 'navigation')).toEqual(['navigation']);
    const d = scoreDimensions([f('cta-contrast', 'conversion', 'major')], [p('a-alt', 'accessibility'), p('a-lang', 'accessibility'), p('cta-none', 'conversion')], all);
    const acc = d.find((x) => x.id === 'accessibility')!, conv = d.find((x) => x.id === 'conversion')!;
    expect(acc.score).toBe(85); expect(conv.score).toBe(93);
    expect(acc.contributions[0]).toMatchObject({ rule: 'cta-contrast', primary: true, penalty: 15 });
  });
  it('leaves a dimension unscored below two checks with a result, and says why', () => {
    const d = scoreDimensions([], [p('n-current', 'navigation')], all);
    expect(d.find((x) => x.id === 'navigation')).toMatchObject({ score: null, confidence: null, checks: 1, reason: expect.stringMatching(/Only one check/) });
    expect(d.find((x) => x.id === 'trust')).toMatchObject({ score: null, reason: expect.stringMatching(/No check/) });
  });
  it('ignores areas the capture could not assess, and counts a rule once even when it passed elsewhere', () => {
    const d = scoreDimensions([f('p-lcp', 'performance', 'major')], [p('p-lcp', 'performance'), p('p-cls', 'performance')], new Set(['accessibility']));
    expect(d.find((x) => x.id === 'interaction')!.checks).toBe(0);
    const e = scoreDimensions([f('p-lcp', 'performance', 'major')], [p('p-lcp', 'performance'), p('p-tbt', 'performance')], all);
    expect(e.find((x) => x.id === 'interaction')).toMatchObject({ checks: 2, found: 1, passed: 1, score: 85 });
  });
  it('confidence rises with the number of checks and the share that is measured', () => {
    expect([confidenceOf(5, 4), confidenceOf(5, 1), confidenceOf(2, 1), confidenceOf(2, 0)]).toEqual(['high', 'medium', 'medium', 'low']);
  });
  it('every mapped dimension exists', () => {
    const ids = new Set(DIMENSIONS.map((d) => d.id));
    for (const ds of Object.values(RULE_DIMS)) for (const d of ds) expect(ids.has(d)).toBe(true);
    expect(DIMENSIONS).toHaveLength(12);
  });
});

describe('weights', () => {
  beforeEach(() => localStorage.clear());
  it('change only the overall, and leave unevaluated dimensions out', () => {
    const dims = [{ id: 'accessibility' as const, score: 40 }, { id: 'conversion' as const, score: 90 }, { id: 'trust' as const, score: null }];
    expect(weightedOverall(dims, PRESETS[0].weights)).toBe(65);
    expect(weightedOverall(dims, PRESETS.find((x) => x.id === 'accessibility')!.weights)).toBe(53);
    expect(weightedOverall({ accessibility: null }, PRESETS[0].weights)).toBeNull();
    expect(weightedOverall(dims, { ...PRESETS[0].weights, accessibility: 0, conversion: 0 })).toBeNull();
  });
  it('are kept per project and cleaned on read', () => {
    expect(isBalanced(weightsFor('p1').weights)).toBe(true);
    setWeights('p1', { preset: 'custom', weights: { ...PRESETS[0].weights, trust: 9, cognitive: 1.3 } });
    expect(weightsFor('p1').weights).toMatchObject({ trust: 3, cognitive: 1.5 });
    expect(weightsFor('p2').preset).toBe('balanced');
  });
});

import { issueCard, issueCardMarkdown } from '../src/scoring/issueCard';
import type { Issue } from '../src/audit/engine';
const issue = (o: Partial<Issue> = {}): Issue => ({ id: 'cta-contrast', category: 'conversion', severity: 'major', title: 'Main button text contrast 2.99:1', problem: 'The label is hard to read.', recommendation: 'Darken the button to reach 4.5:1.', why: 'Low contrast text is skipped.', measured: true, basis: 'standard', source: 'WCAG 1.4.3', where: 'Main button “Start free”', devices: ['m390', 'd1440'], boxes: { m390: [{ x: 1, y: 2, w: 3, h: 4 }], d1440: [{ x: 1, y: 2, w: 3, h: 4 }] }, scope: 'viewport', evidence: ['2.99:1 measured'], effort: 'low', impact: 'high', estimate: 'Estimate: likely more people taking the main action.', ...o });

describe('nine-field issues', () => {
  it('fills every field from the finding, and derives priority, confidence, implementation and validation by rule', () => {
    const c = issueCard(issue(), { sizeLabel: (d) => ({ m390: '390px', d1440: '1440px' })[d] ?? d });
    expect(c).toMatchObject({ rule: 'cta-contrast', priority: 'High', confidence: { level: 'High' }, implementation: { effort: 'Low' }, dimensions: ['Accessibility', 'Conversion readiness'] });
    expect(c.location).toBe('Main button “Start free” (marked 2 times on the screenshots); 390px, 1440px.');
    expect(c.evidence[c.evidence.length - 1]).toMatch(/^Measured on the rendered page.*a standard \(WCAG 1\.4\.3\)\.$/);
    expect(c.validation).toMatch(/Re-run the audit/);
    const md = issueCardMarkdown(c);
    for (const f of ['Issue', 'Location', 'Evidence', 'Impact', 'Recommendation', 'Implementation', 'Priority', 'Confidence', 'Validation']) expect(md).toContain(`**${f}:**`);
  });
  it('judged findings are tested with people; experimental checks have low confidence', () => {
    const j = issueCard(issue({ measured: false, basis: 'heuristic', category: 'conversion' }));
    expect(j.confidence.level).toBe('Low');
    expect(j.validation).toMatch(/^A\/B test/);
    expect(issueCard(issue({ measured: false, basis: 'research', category: 'ux' })).validation).toMatch(/^Usability test with 5 people/);
    expect(issueCard(issue({ experimental: true })).confidence).toMatchObject({ level: 'Low', why: expect.stringMatching(/experimental/) });
    expect(issueCard(issue({ scope: 'page', boxes: {} })).location).toBe('Main button “Start free”; the whole page (the same at every size).');
    expect(issueCard(issue(), { precision: 0.93 }).confidence.why).toMatch(/Labelled precision of this check: 93%/);
  });
});
