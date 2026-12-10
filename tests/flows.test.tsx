import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { sanitizeExport, exportToCaptures } from '../src/live/figmaImport';
import { flowFromFigma, flowFromPages, type Flow } from '../src/flows/model';
import { analyzeFlow, KLM } from '../src/flows/analyze';
import { flowReportMarkdown } from '../src/flows/report';
import { addToAudit } from '../src/audit/pages';
import { sanitizeFacts, type PageFacts } from '../src/live/facts';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { figmaExport } from './helpers/figmaExport';
import pd from './fixtures/audit/pricing-desktop.json';
import d from './fixtures/audit/desktop.json';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });

const facts = (texts: string[], extra: Partial<PageFacts> = {}): PageFacts => sanitizeFacts({ v: 1, source: { kind: 'web', title: 't' }, capturedAt: '2026-12-01', viewport: { w: 1440, h: 900 }, texts: texts.map((t, i) => ({ t, y: i * 40 })), buttons: [], inputs: [], checkboxes: [], cards: [], tables: 0, images: 0, iframes: 0, ...extra });

describe('flows from a Figma prototype', () => {
  it('follows prototype links between phone frames and checks the route', async () => {
    const caps = await exportToCaptures(sanitizeExport(figmaExport()));
    const flow = flowFromFigma(caps, { name: 'Prototype' });
    expect(flow.nodes.map((n) => [n.title, n.role])).toEqual([['Pricing / Mobile', 'plans'], ['Checkout / Mobile', 'payment']]);
    expect(flow.edges).toEqual([{ from: flow.nodes[0].id, to: '1:72', label: 'Choose Pro', kind: 'navigate' }]);
    expect(flow.start).toBe(flow.nodes[0].id); // the prototype's starting point
    expect(flow.goal).toBe('1:72');
    const map = new Map(caps.flatMap((c) => c.shots.filter((s) => s.width === 390).map((s) => [s.frameId!, { facts: s.facts, fold: s.height }] as const)));
    const a = analyzeFlow(flow, map);
    expect(a.path).toHaveLength(2);
    expect(a.issues.map((i) => i.id)).toEqual(expect.arrayContaining(['fl-state-error', 'fl-state-success']));
    expect(a.paywall).toMatchObject({ index: 1, of: 2, accountFirst: false });
    // Pricing step: one email field (22 chars typed) on top of the click: M P B + field (P B H M) + 22 K.
    const s0 = a.steps[0];
    expect(s0.fields).toBe(1);
    expect(s0.seconds).toBeCloseTo(KLM.M + KLM.P + KLM.B + KLM.P + KLM.B + KLM.H + KLM.M + 22 * KLM.K + (s0.scroll ? KLM.S : 0), 1);
    expect(flowReportMarkdown(flow, a)).toMatch(/Keystroke-Level Model estimate/);
  });
});

describe('flow checks', () => {
  const n = (id: string, role: Flow['nodes'][number]['role'] = 'other') => ({ id, title: id, role });
  const flow: Flow = { id: 'f', name: 'Shop', source: 'crawl', createdAt: '', start: 'home', goal: 'done', notes: [],
    nodes: [n('home'), n('signup', 'details'), n('interstitial'), n('plans', 'plans'), n('pay', 'payment'), n('done', 'confirmation'), n('blog')],
    edges: [['home', 'signup'], ['signup', 'interstitial'], ['interstitial', 'plans'], ['plans', 'pay'], ['pay', 'done'], ['home', 'blog']].map(([from, to]) => ({ from, to, label: `to ${to}`, kind: 'link' as const })) };
  const m = new Map<string, { facts: PageFacts; fold: number }>([
    ['home', { facts: facts(['Invoices that get paid on time, every time you send them.', 'Automatic reminders and card payments built into every invoice.']), fold: 900 }],
    ['signup', { facts: facts(['Create your account'], { inputs: [{ type: 'email', label: 'Email', required: true }, { type: 'password', label: 'Password', required: true }, { type: 'text', label: 'Company', required: false }, { type: 'tel', label: 'Phone', required: false }] }), fold: 900 }],
    ['interstitial', { facts: facts(['Great, one more step']), fold: 900 }],
    ['plans', { facts: facts(['Plans', '$9/mo'], { cards: [{ name: 'Basic', price: 9, currency: '$', texts: [], highlighted: true, cta: 'Choose' }] }), fold: 900 }],
    ['pay', { facts: facts(['Pay'], { inputs: [{ type: 'card', label: 'Card number', required: true }] }), fold: 900 }],
    ['done', { facts: facts(['Thank you']), fold: 900 }],
    ['blog', { facts: facts(['Blog post']), fold: 900 }],
  ]);
  it('finds the route, dead ends, pass-through steps and an account wall before prices', () => {
    const a = analyzeFlow(flow, m);
    expect(a.path).toEqual(['home', 'signup', 'interstitial', 'plans', 'pay', 'done']);
    expect(a.deadEnds).toEqual(['blog']);
    expect(a.passThrough).toEqual(['interstitial']);
    expect(a.issues.find((i) => i.id === 'fl-account-first')).toMatchObject({ severity: 'major', basis: 'research' });
    expect(a.paywall).toMatchObject({ index: 4, accountFirst: true, valueBefore: true });
    expect(a.optimised.steps.map((s) => s.node)).not.toContain('interstitial');
    expect(a.optimised.changes).toEqual(expect.arrayContaining(['Skip “interstitial” (pass-through)', '“signup”: defer 2 optional fields', 'Move account creation after the plans (order change, same steps)']));
    expect(a.optimised.totals.seconds).toBeLessThan(a.totals.seconds);
  });
  it('reports a missing route', () => {
    const a = analyzeFlow({ ...flow, edges: flow.edges.filter((e) => e.to !== 'pay') }, m);
    expect(a.path).toBeNull();
    expect(a.issues[0].id).toBe('fl-nopath');
  });
});

describe('flows from captured pages', () => {
  it('connects pages through the links they contain', async () => {
    const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const home = await toCapture({ url: (d as { facts: { source: { url: string } } }).facts.source.url, shots: [{ ...(d as object), image: PX }] }, DEVICE_SIZES);
    const pricing = await toCapture({ url: (pd as { facts: { source: { url: string } } }).facts.source.url, shots: [{ ...(pd as object), image: PX }] }, DEVICE_SIZES);
    const flow = flowFromPages([home, pricing], { name: 'Test site', source: 'crawl' });
    expect(flow.nodes.map((x) => x.role)).toEqual(['other', 'plans']);
    expect(flow.edges.some((e) => e.from === flow.nodes[0].id && e.to === flow.nodes[1].id)).toBe(true);
    expect(flow.goal).toBe(flow.nodes[1].id);
  });
});

describe('Flows workspace', () => {
  it('maps a Figma prototype from audit pages and shows route, issues and the optimised route', async () => {
    const caps = await exportToCaptures(sanitizeExport(figmaExport()));
    await addToAudit(caps);
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'User flows' }));
    const source = await screen.findByRole('radiogroup', { name: 'Source' }, { timeout: 8000 });
    await act(async () => { fireEvent.click(within(source).getByText('Figma')); });
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Map prototype' })); });
    const diagram = await screen.findByRole('group', { name: 'Flow diagram with 2 screens' });
    expect(within(diagram).getByRole('button', { name: /Pricing \/ Mobile, Plans \/ paywall, start/ })).toBeTruthy();
    const results = screen.getByRole('complementary', { name: 'Flow results' });
    expect(within(results).getByText('No error state designed')).toBeTruthy();
    fireEvent.click(within(results).getByRole('radio', { name: 'Steps' }));
    expect(within(results).getByText(/Next: “Choose Pro”/)).toBeTruthy();
    fireEvent.click(within(diagram).getByRole('button', { name: /Checkout \/ Mobile/ }));
    expect(within(results).getByText('Reached from (1)')).toBeTruthy();
  }, 20000);
});
