// Roadmap Phase 2 (one loop): Compare, reference pages, the score change, Prove, and instant review.
import { describe, it, expect, beforeEach, vi } from 'vitest';

const anon = vi.fn();
vi.mock('../src/cloud/remote', () => ({
  supabase: async () => ({ auth: { signInAnonymously: anon, getUser: async () => ({ data: { user: { id: 'g1', email: '', is_anonymous: true } } }), onAuthStateChange: () => {} } }),
  supabaseRemote: () => ({ me: async () => ({ id: 'g1', email: '', guest: true }), hosted: { start: vi.fn() } }),
}));

import { compareAudits, changeSince } from '../src/audit/compare';
import { previousOf, isActive, writeIndex, readIndex, type PageRef } from '../src/audit/pages';
import { setReference, listAnalyses } from '../src/audit/library';
import { fixState, outcomeOf, proofOf, shippedDecisions, shippedAt } from '../src/decisions/proof';
import { startGuest, cloudState, hostedAvailable } from '../src/cloud/session';
import type { PageAudit, Issue } from '../src/audit/engine';
import type { DecisionRecord, ExperimentRecord } from '../src/decisions/store';
import type { Finding } from '../src/evidence/finding';
import type { RecheckResult } from '../src/audit/recheck';

const issue = (id: string, severity: Issue['severity'] = 'major', extra: Partial<Issue> = {}) => ({ id, title: `Problem ${id}`, severity, measured: true, experimental: false, ...extra }) as Issue;
const audit = (overall: number, dims: [string, number | null][], issues: Issue[]) => ({ overall, dimensions: dims.map(([id, score]) => ({ id, label: id, score })), issues }) as unknown as PageAudit;
const ref = (id: string, extra: Partial<PageRef> = {}): PageRef => ({ captureId: id, url: 'https://ex.com/pricing', title: 'Pricing', capturedAt: '2026-12-10T10:00:00Z', pageType: 'Pricing', overall: 70, devices: 3, projectId: 'p', ...extra });

beforeEach(() => { localStorage.clear(); });

describe('Compare', () => {
  it('scores both sides the same way and splits findings into only-here, only-there and both', () => {
    const now = audit(74, [['hierarchy', 80], ['trust', 60]], [issue('a', 'critical'), issue('b'), issue('n', 'info'), issue('x', 'minor', { experimental: true })]);
    const before = audit(68, [['hierarchy', 70], ['trust', null]], [issue('b'), issue('c', 'minor')]);
    const c = compareAudits(now, before);
    expect(c.overall).toEqual({ a: 74, b: 68, diff: 6 });
    expect(c.dims).toEqual([{ id: 'hierarchy', label: 'hierarchy', a: 80, b: 70, diff: 10 }, { id: 'trust', label: 'trust', a: 60, b: null, diff: null }]);
    expect(c.onlyA.map((i) => i.id)).toEqual(['a']);
    expect(c.onlyB.map((i) => i.id)).toEqual(['c']);
    expect(c.both.map((x) => x.a.id)).toEqual(['b']);
  });
  it('words the change since an earlier capture', () => {
    expect(changeSince(74, 68, '2026-12-02T10:00:00Z')).toMatch(/^\+6 since 2 Dec|^\+6 since Dec 2/);
    expect(changeSince(60, 68, '2026-12-02T10:00:00Z')).toMatch(/^−8 since/);
    expect(changeSince(68, 68, '2026-12-02T10:00:00Z')).toMatch(/^no change since/);
    expect(changeSince(null, 68, '2026-12-02T10:00:00Z')).toBeNull();
  });
  it('finds the earlier capture of the same page (address, ignoring www, query and trailing slash)', () => {
    const now = ref('n', { capturedAt: '2026-12-18T10:00:00Z' });
    const all = [now, ref('o', { url: 'https://www.ex.com/pricing/?utm=1' }), ref('older', { capturedAt: '2026-12-01T10:00:00Z' }), ref('other', { url: 'https://ex.com/home' }), ref('elsewhere', { projectId: 'q' })];
    expect(previousOf(now, all)?.captureId).toBe('o');
    expect(previousOf(all[2], all)).toBeNull();
  });
  it('reference pages are kept and listed, but never counted as yours', () => {
    writeIndex([ref('mine'), ref('theirs', { url: 'https://rival.com/pricing' })]);
    expect(setReference(['theirs'], true)).toBe(1);
    const theirs = readIndex().find((p) => p.captureId === 'theirs')!;
    expect(isActive(theirs)).toBe(false);
    expect(listAnalyses('p').find((a) => a.id === 'theirs')!.reference).toBe(true);
    setReference(['theirs'], false);
    expect(isActive(readIndex().find((p) => p.captureId === 'theirs')!)).toBe(true);
  });
});

describe('Prove', () => {
  const f = (key: string, kind: 'audit' | 'design' = 'audit'): Finding => ({ key, source: { kind, refId: 'c1', label: 'Pricing' }, rule: 'r', title: key, category: 'ux', severity: 'major', evidence: 'measured', problem: '', recommendation: '' } as Finding);
  const r = (key: string, at: string, status: 'fixed' | 'still', edits = 0) => ({ key, at, status, edits } as RecheckResult);
  const shipped = '2026-12-10T10:00:00Z';
  it('confirms a fix only from a re-check of the live page as it is, after the ship date', () => {
    expect(fixState(f('a'), shipped, { a: r('a', '2026-12-12T10:00:00Z', 'fixed') }).state).toBe('confirmed');
    expect(fixState(f('a'), shipped, { a: r('a', '2026-12-12T10:00:00Z', 'fixed', 3) }).state).toBe('simulated');
    expect(fixState(f('a'), shipped, { a: r('a', '2026-12-12T10:00:00Z', 'still') }).state).toBe('still');
    expect(fixState(f('a'), shipped, { a: r('a', '2026-12-01T10:00:00Z', 'fixed') }).state).toBe('not-checked');
    expect(fixState(f('d', 'design'), shipped, {}).state).toBe('not-checkable');
  });
  it('states the outcome from the before/after measurement, with its uncertainty', () => {
    const e = (b: [number, number], a: [number, number]) => ({ id: 'e', design: 'before-after', plan: { baseline: 0.03, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 }, arms: [{ name: 'Before', visitors: b[0], conversions: b[1] }, { name: 'After', visitors: a[0], conversions: a[1] }] } as unknown as ExperimentRecord);
    expect(outcomeOf(null).outcome).toBe('not-measured');
    expect(outcomeOf(e([0, 0], [0, 0])).outcome).toBe('waiting');
    expect(outcomeOf(e([400, 12], [400, 14])).outcome).toBe('not-enough');
    const better = outcomeOf(e([60000, 1800], [60000, 2400]));
    expect(better.outcome).toBe('better');
    expect(better.text).toMatch(/3\.00% before → 4\.00% after/);
    expect(better.text).toMatch(/p=0\.000/);
    expect(outcomeOf(e([60000, 1800], [60000, 1810])).outcome).toBe('no-change');
  });
  it('lists shipped and judged decisions, newest first, with their ship date', () => {
    const d = (id: string, status: DecisionRecord['status'], at: string) => ({ id, status, title: id, findings: [f(`audit:c1:${id}`)], history: [{ at, status: 'shipped' }], createdAt: at, updatedAt: at } as DecisionRecord);
    const list = shippedDecisions([d('p', 'proposed', '2026-12-01T00:00:00Z'), d('s', 'shipped', '2026-12-05T00:00:00Z'), d('v', 'validated', '2026-12-09T00:00:00Z')]);
    expect(list.map((x) => x.id)).toEqual(['v', 's']);
    expect(shippedAt(list[1])).toBe('2026-12-05T00:00:00Z');
    expect(proofOf(list[1], {}, []).outcome).toBe('not-measured');
  });
});

describe('instant review (guest session)', () => {
  it('opens a guest session that can use hosted capture but is not an account', async () => {
    anon.mockResolvedValueOnce({ error: null });
    await startGuest();
    const s = cloudState();
    expect(s.guest).toBe(true);
    expect(s.status).toBe('signed-out');
    expect(s.me).toBeNull();
    expect(hostedAvailable(s)).toBe(true);
  });
  it('says plainly when the server doesn’t allow guests', async () => {
    const { setRemote } = await import('../src/cloud/session');
    setRemote(null, null);
    anon.mockResolvedValueOnce({ error: { message: 'Anonymous sign-ins are disabled' } });
    await expect(startGuest()).rejects.toThrow(/aren’t switched on for this server/);
  });
});
