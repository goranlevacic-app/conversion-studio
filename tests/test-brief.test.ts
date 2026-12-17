import { describe, it, expect } from 'vitest';
import { testBlocks, testBriefMarkdown } from '../src/audit/testBrief';
import type { Issue, PageAudit } from '../src/audit/engine';
import type { Capture } from '../src/live/capture';

const i = (id: string, category: Issue['category'], measured: boolean, title = id): Issue => ({ id, category, measured, title, severity: 'major', recommendation: `fix ${id}` } as unknown as Issue);
const audit = { title: 'Pricing', issues: [i('c1', 'content', false, 'The offer isn’t clear in the first screen'), i('n1', 'navigation', false), i('k1', 'conversion', false, 'Main button “Start free trial” competes'), i('t1', 'typography', true), i('v1', 'colour', false)] } as unknown as PageAudit;
const cap = { url: 'https://shop.example/pricing', capturedAt: '2026-12-01T00:00:00Z' } as unknown as Capture;

describe('test brief', () => {
  it('turns judged findings into test blocks, one per method', () => {
    const b = testBlocks(audit);
    expect(b.map((x) => [x.method, x.issues.map((y) => y.id)])).toEqual([['five-second', ['c1']], ['first-click', ['n1', 'k1']]]);
    expect(b[1].prompt).toMatch(/try the product/);
    expect(b[1].supports).toMatch(/“Start free trial”/);
  });
  it('keeps measured findings out of the people tests and says nothing was sent', () => {
    const md = testBriefMarkdown(cap, audit, 'pricing-1440.png');
    expect(md).toMatch(/nothing has been sent to either/);
    expect(md).toMatch(/Screen to upload: pricing-1440\.png/);
    expect(md).toMatch(/## Measured findings: re-run the audit instead\n\n1 finding is measured/);
    expect(md).toMatch(/## Check without participants\n\n- v1: fix v1/);
  });
});
