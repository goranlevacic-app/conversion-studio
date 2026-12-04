import { describe, it, expect } from 'vitest';
import { eventName, pagesHogQL, parsePagesResult, funnelQuery, parseFunnel } from '../src/analytics/posthog';
import { parsePagesReport, pagesReportBody, setGaClientId } from '../src/analytics/ga4';
import { flowTraffic } from '../src/flows/traffic';
import { analyzeFlow } from '../src/flows/analyze';
import type { Flow } from '../src/flows/model';

describe('PostHog queries', () => {
  it('only interpolates plain event names', () => {
    expect(eventName('signed_up')).toBe("'signed_up'");
    expect(eventName('$autocapture')).toBe("'$autocapture'");
    expect(eventName('Checkout: completed')).toBe("'Checkout: completed'");
    expect(() => eventName("x' OR 1=1 --")).toThrow();
    expect(() => eventName('a); DROP')).toThrow();
    expect(() => eventName('')).toThrow();
  });
  it('builds a sessions-per-path query, with converted sessions when an event is given', () => {
    const q = pagesHogQL(30);
    expect(q).toContain("event = '$pageview'");
    expect(q).toContain('INTERVAL 30 DAY');
    expect(q).not.toContain('conversions');
    const c = pagesHogQL(900, 'signed_up');
    expect(c).toContain('INTERVAL 365 DAY');
    expect(c).toContain("event = 'signed_up'");
    expect(c).toContain('AS conversions');
  });
  it('reads rows by column name and merges paths', () => {
    const rows = parsePagesResult({ columns: ['path', 'sessions', 'conversions'], results: [['/Pricing/', 900, 30], ['/pricing', 100, 5], ['/checkout', 300, 60], [null, 4, 0]] });
    expect(rows).toEqual([{ path: '/pricing', sessions: 1000, conversions: 35 }, { path: '/checkout', sessions: 300, conversions: 60 }]);
    expect(() => parsePagesResult({ columns: ['a'], results: [] })).toThrow(/columns/);
    expect(() => parsePagesResult({ columns: null, results: null })).toThrow(/no rows/);
  });
  it('asks for an ordered page-view funnel and reads step counts', () => {
    const q = funnelQuery(['/', '/pricing', '/signup'], 30);
    expect(q.kind).toBe('FunnelsQuery');
    expect(q.series).toHaveLength(3);
    expect(q.series[1].properties[0]).toEqual({ key: '$pathname', value: '/pricing', operator: 'exact', type: 'event' });
    expect(q.funnelsFilter.funnelOrderType).toBe('ordered');
    expect(parseFunnel([{ order: 1, count: 40 }, { order: 0, count: 100 }, { order: 2, count: 10 }], 3)).toEqual([100, 40, 10]);
    expect(parseFunnel([[{ order: 0, count: 5 }, { order: 1, count: 2 }]], 2)).toEqual([5, 2]);
    expect(() => parseFunnel([{ order: 0, count: 5 }], 2)).toThrow(/didn’t match/);
  });
});

describe('Google Analytics 4', () => {
  it('reads the pages report as sessions and converted sessions', () => {
    expect(pagesReportBody(30).metrics.map((m) => m.name)).toEqual(['sessions', 'sessionKeyEventRate']);
    const rows = parsePagesReport({ rows: [
      { dimensionValues: [{ value: '/pricing' }], metricValues: [{ value: '1000' }, { value: '0.035' }] },
      { dimensionValues: [{ value: '/pricing/' }], metricValues: [{ value: '200' }, { value: '0.05' }] },
      { dimensionValues: [{ value: '(not set)' }], metricValues: [{ value: '50' }, { value: '0' }] },
    ] });
    expect(rows).toEqual([{ path: '/pricing', sessions: 1200, conversions: 45 }]);
    expect(parsePagesReport({})).toEqual([]);
  });
  it('accepts only OAuth client IDs', () => {
    expect(() => setGaClientId('nope')).toThrow(/apps.googleusercontent.com/);
    setGaClientId('123-abc.apps.googleusercontent.com');
    localStorage.clear();
  });
});

describe('opportunity map', () => {
  const flow: Flow = { id: 'f', name: 'Signup', source: 'crawl', createdAt: '', start: 'a', goal: 'c', notes: [],
    nodes: [{ id: 'a', title: 'Home', url: 'https://x.test/', role: 'other' }, { id: 'b', title: 'Pricing', url: 'https://x.test/pricing', role: 'plans' }, { id: 'c', title: 'Sign up', url: 'https://x.test/signup', role: 'details' }],
    edges: [{ from: 'a', to: 'b', label: 'Pricing', kind: 'link' }, { from: 'b', to: 'c', label: 'Start', kind: 'link' }] };
  const set = { id: 'd', name: 'GA4', importedAt: '', mapping: '', skipped: 0, rows: [{ path: '/', sessions: 1000 }, { path: '/pricing', sessions: 400 }, { path: '/signup', sessions: 300 }] };
  it('shows sessions per step as reach when only page data exists', () => {
    const t = flowTraffic(flow, analyzeFlow(flow, new Map()), [set]);
    expect(t.strict).toBe(false);
    expect(t.steps.map((s) => s.count)).toEqual([1000, 400, 300]);
    expect(t.steps[2].carried).toBeCloseTo(0.75);
    expect(t.biggestDrop).toBeNull();
    expect(t.note).toMatch(/not a funnel/);
  });
  it('uses an ordered funnel when one matches the path, and marks the biggest drop', () => {
    const f = { ...flow, funnel: { source: 'posthog' as const, strict: true, days: 30, fetchedAt: '', steps: [{ nodeId: 'a', path: '/', count: 1000 }, { nodeId: 'b', path: '/pricing', count: 300 }, { nodeId: 'c', path: '/signup', count: 240 }] } };
    const t = flowTraffic(f, analyzeFlow(f, new Map()), [set]);
    expect(t.strict).toBe(true);
    expect(t.steps.map((s) => s.count)).toEqual([1000, 300, 240]);
    expect(t.biggestDrop).toBe(1);
    // A funnel for another path is ignored.
    const stale = { ...f, goal: 'b' };
    expect(flowTraffic(stale, analyzeFlow(stale, new Map()), []).strict).toBe(false);
  });
});
