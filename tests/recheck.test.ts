import { describe, it, expect, beforeEach } from 'vitest';
import { judge, saveRecheck, recheckOf, readRechecks, cannotRecheck, findingKey, type RecheckResult } from '../src/audit/recheck';
import type { Issue, PageAudit } from '../src/audit/engine';
import type { Capture } from '../src/live/capture';

const issue = (id: string, devices = ['m390']): Issue => ({ id, category: 'colour', severity: 'major', title: id, problem: '', recommendation: '', why: '', measured: true, basis: 'standard', where: '', devices, boxes: {}, scope: 'viewport', evidence: [`${id} evidence`], effort: 'low', impact: 'high', estimate: '' } as Issue);
const audit = (ids: string[]) => ({ issues: ids.map((i) => issue(i, ['d1440'])), overall: 80 } as unknown as PageAudit);
const result = (key: string, at: string): RecheckResult => ({ key, captureId: 'c', ruleId: 'r', title: 't', at, status: 'fixed', before: { devices: [], evidence: [] }, after: { devices: [], evidence: [] }, overall: [70, 80], edits: 1, route: 'extension' });

describe('re-checking one finding', () => {
  beforeEach(() => localStorage.clear());

  it('fixed when the rule no longer fires; still found with the new evidence otherwise', () => {
    expect(judge(issue('cta-contrast'), audit(['t-body']))).toEqual({ status: 'fixed', after: { devices: [], evidence: [] } });
    expect(judge(issue('cta-contrast'), audit(['cta-contrast']))).toEqual({ status: 'still', after: { devices: ['d1440'], evidence: ['cta-contrast evidence'] } });
  });

  it('keys results like Decisions keys findings', () => {
    expect(findingKey('cap1', 'cta-contrast')).toBe('audit:cap1:cta-contrast');
  });

  it('keeps the latest result per finding', () => {
    saveRecheck(result('a', '2026-12-01T00:00:00Z'));
    saveRecheck({ ...result('a', '2026-12-02T00:00:00Z'), status: 'still' });
    expect(recheckOf('a')?.status).toBe('still');
    expect(Object.keys(readRechecks())).toEqual(['a']);
  });

  it('says plainly when a page can’t be re-checked', () => {
    const cap = (o: Partial<Capture>) => ({ mode: 'url', url: 'https://example.com/', ...o } as Capture);
    expect(cannotRecheck(cap({}), true)).toMatch(/fictional/);
    expect(cannotRecheck(cap({ mode: 'figma' } as Partial<Capture>), false)).toMatch(/paste them here/);
    expect(cannotRecheck(cap({ mode: 'tab' } as Partial<Capture>), false)).toMatch(/open tab/);
    expect(cannotRecheck(cap({}), false)).toMatch(/Reader extension|sign in/); // no extension in tests
  });
});

import { coverage, PATCHES } from '../src/audit/optimise';
describe('what the optimised preview covers', () => {
  it('splits open findings into covered and needing a fix by hand, notes aside', () => {
    const fixable = PATCHES[0].issues[0];
    const a = { issues: [issue(fixable), issue('n-mobile'), { ...issue('t-leading'), severity: 'info' }] } as unknown as PageAudit;
    const c = coverage(a);
    expect(c.covered.map((i) => i.id)).toEqual([fixable]);
    expect(c.uncovered.map((i) => i.id)).toEqual(['n-mobile']);
  });
});
