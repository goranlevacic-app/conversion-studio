import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import App from '../src/App';
import { listProjects, activeProjectId, createProject, setActiveProject, inProject, stamp, removeProject, projectCounts, DEFAULT_PROJECT } from '../src/project/store';
import { priorityOf, fromAuditIssue, fromFlowIssue, fromPaywallDecision, SEVERITY_POINTS, byPriority, type Finding } from '../src/evidence/finding';
import { collectFindings } from '../src/evidence/collect';
import { parseCsv, readPagesCsv, normPath, opportunities } from '../src/decisions/data';
import { advise, detectableLift, evaluate } from '../src/decisions/experiments';
import { addDecision, moveDecision, readDecisions, addExperiment, concludeExperiment, readExperiments, addDataset, readDatasets } from '../src/decisions/store';
import { auditPage } from '../src/audit/engine';
import { addToAudit, readIndex } from '../src/audit/pages';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { evaluatePaywall } from '../src/paywall/scoring';
import { newPaywall } from '../src/paywall/templates';
import { sampleSize } from '../src/engine/stats';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const live = () => toCapture({ url: (d as { facts: { source: { url: string } } }).facts.source.url, shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);

const finding = (over: Partial<Finding> = {}): Finding => ({ key: 'k', source: { kind: 'audit', refId: 'c1', label: 'Pricing' }, rule: 'r', title: 'T', category: 'ux', severity: 'major', evidence: 'measured', problem: 'p', recommendation: 'Do this. Then that.', urls: ['https://shop.test/pricing'], ...over });

describe('project spine', () => {
  it('always has the first project, which owns everything saved before projects existed', () => {
    expect(listProjects().map((p) => p.id)).toEqual([DEFAULT_PROJECT]);
    expect(activeProjectId()).toBe(DEFAULT_PROJECT);
    expect(inProject({})).toBe(true);
    const p = createProject('  Acme checkout  ', 'More trials');
    expect(p.name).toBe('Acme checkout');
    expect(activeProjectId()).toBe(p.id);
    expect(inProject({})).toBe(false);
    expect(stamp({ a: 1 })).toEqual({ a: 1, projectId: p.id });
    setActiveProject('nope');
    expect(activeProjectId()).toBe(p.id);
    removeProject(DEFAULT_PROJECT);
    expect(listProjects()).toHaveLength(2);
    removeProject(p.id);
    expect(activeProjectId()).toBe(DEFAULT_PROJECT);
  });
  it('stamps audited pages with the active project and counts what a project holds', async () => {
    const p = createProject('Second');
    await addToAudit([await live()]);
    expect(readIndex()[0].projectId).toBe(p.id);
    expect(projectCounts(p.id).pages).toBe(1);
    expect(projectCounts(DEFAULT_PROJECT).pages).toBe(0);
  });
});

describe('evidence and scoring', () => {
  it('weighs a finding by severity points × confidence and shows the formula', () => {
    expect(priorityOf({ severity: 'critical', evidence: 'measured' }).points).toBe(30);
    const h = priorityOf({ severity: 'major', evidence: 'heuristic' });
    expect(h.points).toBe(7.5);
    expect(h.formula).toBe('15 severity points × 0.5 confidence (judgement) = 7.5');
    expect(priorityOf({ severity: 'info', evidence: 'research' }).points).toBe(0);
    const list = [finding({ key: 'a', severity: 'minor' }), finding({ key: 'b', severity: 'critical', evidence: 'heuristic' }), finding({ key: 'c', severity: 'major' })];
    expect(list.sort(byPriority).map((f) => f.key)).toEqual(['b', 'c', 'a']);
  });
  it('uses the same severity points as the audit’s category scores', async () => {
    const a = auditPage(await live());
    for (const s of a.scores) {
      if (s.score === null) continue;
      const mine = a.issues.filter((i) => i.category === s.id);
      expect(s.score).toBe(Math.max(0, 100 - mine.reduce((n, i) => n + SEVERITY_POINTS[i.severity], 0)));
    }
  });
  it('adapts audit issues, flow issues and paywall decisions into one shape', async () => {
    const c = await live(); const a = auditPage(c);
    const f = fromAuditIssue(a.issues[0], { captureId: c.id, title: c.title, url: c.url });
    expect(f.key).toBe(`audit:${c.id}:${a.issues[0].id}`);
    expect(f.evidence).toBe(a.issues[0].measured ? 'measured' : a.issues[0].basis);
    expect(f.urls).toEqual([c.url]);
    const flow = { id: 'f1', name: 'Signup', start: 'a', nodes: [{ id: 'a', title: 'Home', url: 'https://x.test/', role: 'other' as const }, { id: 'b', title: 'Plans', url: 'https://x.test/plans', role: 'plans' as const }] };
    const ff = fromFlowIssue({ id: 'fl-long', severity: 'minor', title: 'Long', problem: 'p', recommendation: 'r', nodes: ['a', 'b', 'b'], basis: 'research', measured: true }, flow);
    expect(ff.where).toBe('Home, Plans');
    expect(ff.urls).toEqual(['https://x.test/', 'https://x.test/plans']);
    const pw = { ...newPaywall('saas-3tier'), id: 'p1' };
    const ev = evaluatePaywall({ ...pw, plans: [...pw.plans, ...pw.plans.map((x) => ({ ...x, id: x.id + '2' }))] });
    const neg = ev.decisions.find((x) => x.polarity === 'negative' && !x.ethics)!;
    const pf = fromPaywallDecision(neg, pw)!;
    expect(pf.source.kind).toBe('paywall');
    expect(['major', 'minor', 'info']).toContain(pf.severity);
    expect(fromPaywallDecision(ev.decisions.find((x) => x.polarity === 'positive')!, pw)).toBeNull();
  });
  it('collects findings from the active project only', async () => {
    await addToAudit([await live()]);
    const all = await collectFindings(DEFAULT_PROJECT);
    expect(all.sources.pages).toBe(1);
    expect(all.findings.some((f) => f.source.kind === 'audit')).toBe(true);
    const other = createProject('Empty');
    const none = await collectFindings(other.id);
    expect(none.sources.pages).toBe(0);
    expect(none.findings.filter((f) => f.source.kind === 'audit')).toHaveLength(0);
  });
});

describe('analytics import and opportunity', () => {
  it('reads quoted CSV, separators and comment lines', () => {
    expect(parseCsv('# GA4 export\na,b\n"x, y","1,234"\n')).toEqual([['a', 'b'], ['x, y', '1,234']]);
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(normPath('https://Shop.test/Pricing/?utm=1#top')).toBe('/pricing');
    expect(normPath('pricing/')).toBe('/pricing');
  });
  it('maps common column names, merges duplicate pages and skips totals', () => {
    const r = readPagesCsv('# comment\nPage path and screen class,Views,Active users,Key events\n/pricing,"12,000",9000,420\n/pricing/?ref=a,1000,800,30\n/checkout,3100,2000,610\nTotal,16100,,\n');
    expect(r.rows[0]).toEqual({ path: '/pricing', sessions: 13000, conversions: 450 });
    expect(r.rows).toHaveLength(2);
    expect(r.skipped).toBe(1);
    expect(r.mapping).toContain('traffic from “Views”');
    expect(() => readPagesCsv('name,value\na,1')).toThrow(/No page column/);
    expect(() => readPagesCsv('path,colour\n/a,red')).toThrow(/No traffic column/);
  });
  it('ranks findings by priority × share of sessions, and says when there is no data', () => {
    const set = { id: 'd', name: 'GA4', importedAt: '', mapping: '', skipped: 0, rows: [{ path: '/pricing', sessions: 900, conversions: 27 }, { path: '/about', sessions: 100 }] };
    const ops = opportunities([finding({ key: 'busy', severity: 'minor' }), finding({ key: 'quiet', severity: 'critical', urls: ['https://shop.test/about'] }), finding({ key: 'nodata', severity: 'critical', urls: ['https://shop.test/blog'] })], [set]);
    expect(ops.map((o) => o.finding.key)).toEqual(['busy', 'quiet', 'nodata']);
    expect(ops[0].score).toBe(5.4); // 6 priority × 0.9 share
    expect(ops[0].reach?.rate).toBeCloseTo(0.03);
    expect(ops[0].formula).toContain('90.0% of sessions');
    expect(ops[2].score).toBeNull();
    expect(ops[2].formula).toContain('No traffic data');
  });
});

describe('experiment planning', () => {
  it('matches a standard sample-size calculation and flags long tests', () => {
    // 5% → 5.5% (+10% relative), α 0.05 two-sided, power 0.8: about 31,200 per version.
    const a = advise({ baseline: 0.05, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 200, allocation: 1 }, 'ab');
    expect(a.perVariant).toBeGreaterThan(31000); expect(a.perVariant).toBeLessThan(31500);
    expect(a.days).toBe(Math.ceil(a.total / 200));
    expect(a.notes.some((n) => n.tone === 'bad' && /weeks/.test(n.text))).toBe(true);
    const lift = detectableLift({ baseline: 0.05, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 200, allocation: 1 }, 28)!;
    expect(sampleSize({ baseline: 0.05, mde: lift, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 200, allocation: 1 }).days).toBeLessThanOrEqual(28);
    const short = advise({ baseline: 0.05, mde: 0.5, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 100000, allocation: 1 }, 'ab');
    expect(short.notes[0].text).toMatch(/at least 7 full days/);
    expect(advise({ baseline: 0.05, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 }, 'before-after').notes[0].text).toMatch(/can’t prove/);
  });
  it('reads before/after periods of different sizes without a split check', () => {
    const r = evaluate('before-after', [{ name: 'Before', visitors: 40000, conversions: 1200 }, { name: 'After', visitors: 20000, conversions: 760 }], 0.05, 10000);
    expect(r.verdict.status).toBe('winner');
    expect(r.verdict.message).toMatch(/not that the change caused it/);
    expect(evaluate('ab', [{ name: 'A', visitors: 40000, conversions: 1200 }, { name: 'B', visitors: 20000, conversions: 760 }], 0.05, 10000).verdict.status).toBe('srm');
  });
});

describe('decision ledger', () => {
  it('records decisions with their findings; only an A/B result validates or refutes', () => {
    const dec = addDecision({ title: 'Raise contrast', findings: [finding()] });
    expect(dec.status).toBe('proposed');
    expect(moveDecision(dec.id, 'validated')).toBe(false);
    expect(moveDecision(dec.id, 'accepted', 'Agreed in review')).toBe(true);
    expect(moveDecision(dec.id, 'shipped')).toBe(true);
    const plan = { baseline: 0.03, mde: 0.2, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 };
    const ba = addExperiment({ name: 'Before/after', decisionId: dec.id, hypothesis: { change: '', audience: '', metric: '', expected: '' }, design: 'before-after', plan, arms: [] });
    expect(concludeExperiment(ba.id, { status: 'winner', message: 'Better' })).toBeNull();
    expect(readDecisions()[0].status).toBe('shipped');
    const ab = addExperiment({ name: 'A/B', decisionId: dec.id, hypothesis: { change: '', audience: '', metric: '', expected: '' }, design: 'ab', plan, arms: [] });
    expect(readDecisions()[0].experimentId).toBe(ab.id);
    expect(concludeExperiment(ab.id, { status: 'winner', message: 'B wins' })).toBe('validated');
    const d = readDecisions()[0];
    expect(d.status).toBe('validated');
    expect(d.history.map((h) => h.status)).toEqual(['proposed', 'accepted', 'shipped', 'shipped', 'shipped', 'shipped', 'validated']);
    expect(readExperiments().find((e) => e.id === ab.id)!.status).toBe('done');
    expect(moveDecision(d.id, 'dropped')).toBe(false);
  });
});

describe('Decisions workspace', () => {
  const boot = async () => { await act(async () => { render(<App />); }); };
  const openDecisions = async () => {
    await act(async () => { fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Decisions' })); });
    await screen.findByRole('radiogroup', { name: 'Decisions view' }, { timeout: 8000 });
  };
  it('ranks audit findings, records a decision from the backlog and plans an experiment', async () => {
    await addToAudit([await live()]);
    await boot(); await openDecisions();
    // Wait for a backlog row itself: other collapsed buttons (the sidebar's) appear before the list renders.
    const row = await waitFor(() => { const r = screen.getAllByRole('button', { expanded: false }).find((b) => b.closest('ol')); if (!r) throw new Error('backlog not rendered yet'); return r; }, { timeout: 8000 });
    await act(async () => { fireEvent.click(row); });
    expect(screen.getAllByText(/severity points × 1 confidence/).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make a decision…' })); });
    const dialog = screen.getByRole('dialog', { name: 'Record a decision' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('radio', { name: 'Accepted' })); });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save decision' })); });
    expect(readDecisions()).toHaveLength(1);
    expect(readDecisions()[0].status).toBe('accepted');
    // Now on the Decisions tab.
    expect(within(screen.getByRole('radiogroup', { name: 'Decisions view' })).getByRole('radio', { name: 'Decisions' }).getAttribute('aria-checked')).toBe('true');
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Plan an experiment…' }, { timeout: 5000 })); });
    expect(screen.getByRole('heading', { name: 'Plan an experiment' })).toBeTruthy();
    expect(screen.getByText(/visitors per version/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save plan' })); });
    expect(readExperiments()).toHaveLength(1);
    expect(readExperiments()[0].decisionId).toBe(readDecisions()[0].id);
  });
  it('imports pasted CSV data into the project', async () => {
    await boot(); await openDecisions();
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'Data' })); });
    await act(async () => { fireEvent.change(screen.getByLabelText('…or paste CSV'), { target: { value: 'path,sessions,conversions\n/pricing,1200,40\n/checkout,300,60' } }); });
    expect(screen.getByText(/Read 2 pages with 1,500 sessions/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Import' })); });
    expect(readDatasets()).toHaveLength(1);
    expect(readDatasets()[0].days).toBe(30);
    expect(screen.getByRole('heading', { name: 'Data in this project' })).toBeTruthy();
  });
  it('switching project changes what the Audit lists', async () => {
    await addToAudit([await live()]);
    addDataset({ name: 'x', mapping: '', rows: [], skipped: 0 });
    await boot();
    expect((await screen.findAllByRole('button', { current: 'page' }, { timeout: 8000 })).length).toBeGreaterThan(0);
    // With pages, the page menu and Add page replace the capture column; without, the column is back.
    const hasPages = () => !!screen.queryByRole('button', { name: 'Add page' });
    await act(async () => { fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Page audits' })); });
    await screen.findByRole('button', { name: 'Add page' }, { timeout: 8000 });
    fireEvent.click(screen.getByRole('button', { name: /Northwind|Pricing|Start/ }));
    expect(screen.getAllByRole('menuitem').filter((m) => !/Manage pages/.test(m.textContent ?? '')).length).toBe(1);
    await act(async () => { createProject('Other'); });
    expect(hasPages()).toBe(false);
    expect(screen.getByRole('complementary', { name: 'Capture a page' })).toBeTruthy();
    expect(screen.getByText(/No pages in “Other” yet/)).toBeTruthy();
    await act(async () => { setActiveProject(DEFAULT_PROJECT); });
    expect(hasPages()).toBe(true);
  });
});
