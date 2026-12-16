// PostHog sample data: answers every query the app sends, repeatably, tells its documented story, and never
// feeds Prediction accuracy.
import { describe, it, expect, beforeEach } from 'vitest';
import { sampleQuery, registerSampleTargets, sampleShipDate, setSample, isSample, perDay, LIFT } from '../src/analytics/posthogSample';
import { phStatus, phPages, phFunnel, phClicks, phPeriod, phSupported } from '../src/analytics/posthog';
import { compareClicks } from '../src/reality/compare';
import { recommendationSummary } from '../src/reality/calibration';
import type { DecisionRecord, ExperimentRecord } from '../src/decisions/store';

const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const T = (el: string, label: string, prominence: number) => ({ el, label, prominence, href: null, kind: 'cta', aboveFold: true });

describe('PostHog sample data', () => {
  beforeEach(() => { localStorage.clear(); setSample(true); });

  it('answers through the normal PostHog functions, without the extension, and says it is sample data', async () => {
    expect(isSample()).toBe(true);
    expect(phSupported()).toBe(true);
    expect(await phStatus()).toMatchObject({ connected: true, sample: true });
    setSample(false);
    expect(phSupported()).toBe(false); // no extension in tests
  });

  it('lists the audited pages with sessions and conversions', async () => {
    localStorage.setItem('conversion-studio/audit/pages/v1', JSON.stringify([{ captureId: 'c', url: 'https://shop.example/products/chair?x=1' }]));
    const rows = await phPages(30, 'signed_up');
    const chair = rows.find((r) => r.path === '/products/chair')!;
    expect(chair.sessions).toBe(perDay('/products/chair') * 30);
    expect(chair.conversions! / chair.sessions).toBeGreaterThanOrEqual(0.02);
    expect(rows.map((r) => r.path)).toContain('/pricing');
  });

  it('shows the lift around the sample ship date, and none around other dates', async () => {
    const ship = sampleShipDate(), m = { kind: 'event' as const, event: 'signed_up' };
    const at = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const b = await phPeriod('/', at(ship, -14), ship, 'all', m), a = await phPeriod('/', at(ship, 1), at(ship, 15), 'all', m);
    expect(a.conversions / a.visitors / (b.conversions / b.visitors)).toBeGreaterThan(LIFT - 0.08);
    const b2 = await phPeriod('/', at(ship, -42), at(ship, -28), 'all', m), a2 = await phPeriod('/', at(ship, -27), at(ship, -13), 'all', m);
    expect(Math.abs(a2.conversions / a2.visitors / (b2.conversions / b2.visitors) - 1)).toBeLessThan(0.08);
    expect(await phPeriod('/', at(ship, -14), ship, 'all', m)).toEqual(b); // the same question, the same answer
  });

  it('makes clicks that follow the page’s own buttons and links, with one surprise and unmatched clicks', async () => {
    const targets = [T('1', 'Start free', 90), T('2', 'Book a demo', 80), T('3', 'Compare', 70), T('4', 'Watch video', 60), T('5', 'Pricing', 50), T('6', 'Docs', 40), T('7', 'Blog', 30), T('8', 'Careers', 20), T('9', 'About', 10)];
    registerSampleTargets('/', targets);
    const { rows, pageviews } = await phClicks('/', day(-30), day(1), 'desktop');
    expect(pageviews).toBeGreaterThan(0);
    expect(rows.map((r) => r.text)).toEqual(expect.arrayContaining(['Accept all', 'Menu']));
    const c = compareClicks(targets, rows);
    expect(c.status).toBe('ok');
    expect(c.unmatched.map((u) => u.text).sort()).toEqual(['Accept all', 'Menu']);
    expect(c.under.length).toBeGreaterThan(0); // the element people look for
    expect(c.over.map((g) => g.label)).toContain('Book a demo'); // passed over
    expect(await phClicks('/', day(-30), day(1), 'desktop')).toEqual({ rows, pageviews });
  });

  it('answers funnels and refuses queries it doesn’t know', async () => {
    const f = await phFunnel(['/', '/pricing', '/signup'], 30);
    expect(f).toHaveLength(3); expect(f[1]).toBeLessThan(f[0]); expect(f[2]).toBeLessThan(f[1]);
    await expect(sampleQuery({ kind: 'HogQLQuery', query: 'SELECT 1' })).rejects.toThrow(/sample data doesn’t answer/);
  });

  it('is never counted in Prediction accuracy', () => {
    const d = { id: 'd', title: 'd', findings: [{ evidence: 'heuristic', category: 'Colour' }] } as unknown as DecisionRecord;
    const e = { decisionId: 'd', outcome: 'winner', design: 'before-after', status: 'done', name: 'x', measured: { source: 'posthog-sample' } } as unknown as ExperimentRecord;
    expect(recommendationSummary([e], [d]).observed.total.n).toBe(0);
  });
});
