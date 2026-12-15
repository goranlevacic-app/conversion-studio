// Predicted vs real: click data, matching, agreement, PostHog queries and calibration.
import { describe, it, expect, beforeEach } from 'vitest';
import { compareClicks, normHref, type Target } from '../src/reality/compare';
import { parseClicksCsv, clicksHogQL, parseClickRows, saveClicks, clicksFor } from '../src/reality/clicks';
import { periodHogQL } from '../src/analytics/posthog';
import { recordAttention, attentionSummary, recommendationSummary, MIN_PAGES } from '../src/reality/calibration';
import type { DecisionRecord, ExperimentRecord } from '../src/decisions/store';

const T = (el: string, label: string, prominence: number, href: string | null = null): Target => ({ el, label, href, prominence, kind: href ? 'link' : 'cta', aboveFold: true });
const targets = [T('1', 'Start free', 90), T('2', 'Book a demo', 70), T('3', 'Pricing', 50, '/pricing'), T('4', 'Blog', 30, '/blog'), T('5', 'Careers', 10, '/careers')];

describe('predicted vs real clicks', () => {
  it('matches clicks by text, then link, then the start of the text, and measures agreement', () => {
    const c = compareClicks(targets, [
      { text: 'Start free', href: '', clicks: 400, people: 300 },
      { text: 'Book a  Demo!', href: '', clicks: 150, people: null }, // spacing, case and punctuation differ
      { text: '', href: 'https://example.com/pricing/', clicks: 120, people: null }, // link only, absolute, trailing slash
      { text: 'Blog posts and news', href: '', clicks: 20, people: null }, // starts with "blog"
      { text: 'Cookie settings', href: '', clicks: 60, people: null }, // not on the captured page
    ], 'https://example.com/');
    expect(c.status).toBe('ok');
    expect(c.groups.map((g) => [g.label, g.clicks])).toEqual([['Start free', 400], ['Book a demo', 150], ['Pricing', 120], ['Blog', 20], ['Careers', 0]]);
    expect(c.rho).toBe(1);
    expect(c.verdict).toBe('agrees');
    expect(c.topAgrees).toBe(true);
    expect(c.unmatched.map((u) => u.text)).toEqual(['Cookie settings']);
    expect(c.coverage).toBeCloseTo(690 / 750, 5);
  });

  it('names elements the model over- and underestimates', () => {
    const c = compareClicks([...targets, T('6', 'Docs', 20, '/docs'), T('7', 'Login', 15, '/login')], [
      { text: 'Start free', href: '', clicks: 30, people: null }, { text: 'Login', href: '/login', clicks: 500, people: null },
      { text: 'Docs', href: '/docs', clicks: 300, people: null }, { text: 'Pricing', href: '/pricing', clicks: 100, people: null },
    ]);
    expect(c.topAgrees).toBe(false);
    expect(c.topReal?.label).toBe('Login');
    expect(c.under.map((g) => g.label)).toEqual(['Docs', 'Login']);
    expect(c.over.map((g) => g.label)).toContain('Book a demo');
    expect(c.verdict === 'differs' || c.verdict === 'partly').toBe(true);
  });

  it('isn’t inflated by a long tail of unclicked, low-ranked links', () => {
    const many = [T('1', 'Start free', 67), T('2', 'Book a demo', 66), T('3', 'Compare', 61), T('4', 'Watch video', 54), T('5', 'Pricing', 50, '/pricing'),
      ...Array.from({ length: 15 }, (_, i) => T(`n${i}`, `Nav ${i}`, 40 - i, `/n${i}`))];
    const c = compareClicks(many, [{ text: 'Start free', href: '', clicks: 400, people: null }, { text: 'Watch video', href: '', clicks: 260, people: null }, { text: 'Pricing', href: '/pricing', clicks: 120, people: null }, { text: 'Book a demo', href: '', clicks: 40, people: null }, { text: 'Compare', href: '', clicks: 12, people: null }]);
    expect(c.groups.filter((g) => g.compared).map((g) => g.label)).toEqual(['Start free', 'Book a demo', 'Compare', 'Watch video', 'Pricing']);
    expect(c.rho).toBe(0.2);
    expect(c.verdict).toBe('differs');
    expect(c.under.map((g) => g.label)).toEqual(['Watch video', 'Pricing']);
    expect(c.over.map((g) => g.label)).toEqual(['Book a demo', 'Compare']);
    expect(c.groups.find((g) => g.label === 'Nav 3')!.realRank).toBe(0);
  });

  it('groups elements the data can’t tell apart, and needs enough data to judge', () => {
    const c = compareClicks([T('1', 'Start free', 90), T('9', 'Start free', 40), T('2', 'Demo', 50)], [{ text: 'Start free', href: '', clicks: 10, people: null }]);
    expect(c.groups[0].els).toEqual(['1', '9']);
    expect(c.status).toBe('too-little');
    expect(c.verdict).toBeNull();
  });

  it('normalises links', () => {
    expect(normHref('https://example.com/a/?x=1', 'https://example.com/')).toBe('/a');
    expect(normHref('https://other.com/a', 'https://example.com/')).toBe('other.com/a');
    expect(normHref('#top', 'https://example.com/p')).toBe('/p#top');
  });
});

describe('click data', () => {
  beforeEach(() => localStorage.clear());
  it('reads click exports and refuses files without the columns', () => {
    expect(parseClicksCsv('Element text,Link,Clicks,Users\n"Start free",,"1,204",900\nPricing,/pricing,310,200\nTotal,,1514,')).toEqual([
      { text: 'Start free', href: '', clicks: 1204, people: 900 }, { text: 'Pricing', href: '/pricing', clicks: 310, people: 200 }]);
    expect(() => parseClicksCsv('page,views\n/,10')).toThrow(/click count/);
    expect(() => parseClicksCsv('clicks\n10')).toThrow(/element column/);
  });
  it('keeps the latest data per page and device, falling back to all devices', () => {
    saveClicks({ path: 'https://example.com/Pricing/', device: 'all', source: 'csv', sourceLabel: 'x.csv', from: '', to: '', pageviews: null, rows: [] });
    expect(clicksFor('/pricing', 'mobile')?.sourceLabel).toBe('x.csv');
    saveClicks({ path: '/pricing', device: 'mobile', source: 'csv', sourceLabel: 'y.csv', from: '', to: '', pageviews: null, rows: [] });
    expect(clicksFor('/pricing', 'mobile')?.sourceLabel).toBe('y.csv');
  });
});

describe('PostHog queries', () => {
  it('counts autocapture clicks per element on one page, device and period, with safe literals', () => {
    const q = clicksHogQL("/it's", '2026-11-01', '2026-12-01', 'desktop');
    expect(q).toContain("event = '$autocapture' AND properties.$event_type = 'click'");
    expect(q).toContain("properties.$pathname IN ('/it\\'s', '/it\\'s/')");
    expect(q).toContain("properties.$device_type = 'Desktop'");
    expect(q).toContain("timestamp >= toDateTime('2026-11-01 00:00:00') AND timestamp < toDateTime('2026-12-01 00:00:00')");
    expect(() => clicksHogQL('/', '1 Nov', '2026-12-01', 'all')).toThrow(/YYYY-MM-DD/);
    expect(parseClickRows({ columns: ['text', 'href', 'clicks', 'people'], results: [['Start', null, 12, 9], [null, '/p', 3, 2], ['', '', 5, 1], ['x', '', 0, 0]] })).toEqual([{ text: 'Start', href: '', clicks: 12, people: 9 }, { text: '', href: '/p', clicks: 3, people: 2 }]);
  });
  it('measures a period as sessions on the page and those that converted or clicked the element', () => {
    const e = periodHogQL('/pricing', '2026-11-01', '2026-11-15', 'all', { kind: 'event', event: 'signed_up' });
    expect(e).toMatch(/^SELECT count\(\) AS visitors, countIf\(notEmpty\(ifNull\(c\.sid, ''\)\)\) AS conversions FROM \(SELECT DISTINCT properties\.\$session_id/);
    expect(e).toContain("event = 'signed_up'");
    const k = periodHogQL('/pricing', '2026-11-01', '2026-11-15', 'mobile', { kind: 'click', text: ' Start Free ' });
    expect(k).toContain("lower(trim(ifNull(properties.$el_text, ''))) = 'start free'");
    expect(() => periodHogQL('/', '2026-11-01', '2026-11-15', 'all', { kind: 'event', event: "x'; DROP" })).toThrow(/exact name/);
  });
});

describe('calibration', () => {
  beforeEach(() => localStorage.clear());
  it('keeps one check per page and device, and summarises only from enough pages', () => {
    const check = (rho: number, top: boolean) => ({ status: 'ok' as const, rho, topAgrees: top, groups: [], matchedClicks: 100, coverage: 0.9 } as never);
    expect(recordAttention({ status: 'too-little', rho: 0.9, topAgrees: true } as never, { path: '/', device: 'desktop', captureId: 'c', title: 'Home', model: 1 })).toBe(false);
    for (let i = 0; i < MIN_PAGES; i++) recordAttention(check(i < 3 ? 0.7 : 0.1, i < 4), { path: `/p${i}`, device: 'desktop', captureId: `c${i}`, title: `P${i}`, model: 1 });
    recordAttention(check(0.9, true), { path: '/p0', device: 'desktop', captureId: 'c0b', title: 'P0', model: 1 }); // replaces /p0
    const s = attentionSummary();
    expect(s.n).toBe(MIN_PAGES); expect(s.enough).toBe(true);
    expect(s.meanRho).toBe(Math.round(((0.9 + 0.7 + 0.7 + 0.1 + 0.1) / 5) * 100) / 100);
    expect(s.topHit).toBe(0.8);
    expect([s.agree, s.partly, s.differ]).toEqual([3, 0, 2]);
  });
  it('counts A/B outcomes by the evidence behind the decision, and keeps before/after apart', () => {
    const dec = (id: string, evidence: string, category: string) => ({ id, title: id, findings: [{ evidence, category }] }) as unknown as DecisionRecord;
    const exp = (decisionId: string, outcome: string, design = 'ab', status = 'done') => ({ decisionId, outcome, design, status, name: decisionId }) as unknown as ExperimentRecord;
    const ds = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => dec(id, i < 5 ? 'heuristic' : 'measured', 'Colour'));
    const r = recommendationSummary([exp('a', 'winner'), exp('b', 'winner'), exp('c', 'inconclusive'), exp('d', 'loser'), exp('e', 'winner'), exp('f', 'winner', 'before-after'), exp('a', 'srm'), exp('b', '', 'ab', 'running')], ds);
    expect(r.ab.byEvidence.heuristic).toEqual({ n: 5, improved: 3, worse: 1, flat: 1, rate: 0.6 });
    expect(r.ab.byCategory.Colour.n).toBe(5);
    expect(r.observed.total.n).toBe(1);
    expect(r.ab.byEvidence.measured).toBeUndefined();
    expect(r.pending).toBe(1);
  });
});
