import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import App from '../src/App';
import m from './fixtures/audit/mobile.json';
import t from './fixtures/audit/tablet.json';
import d from './fixtures/audit/desktop.json';
import pm from './fixtures/audit/pricing-mobile.json';
import pd from './fixtures/audit/pricing-desktop.json';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { auditPage, detectPageType } from '../src/audit/engine';
import { auditReportMarkdown, auditIssuesCsv, priority } from '../src/audit/report';
import { sanitizeFacts } from '../src/live/facts';

// Captured by Reader extension 2.2 in Chrome from a test site with known flaws (tests/fixtures/audit).
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); document.documentElement.removeAttribute('data-cs-reader'); });
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
type Raw = { facts: { source: { url: string } } };
const cap = (shots: Raw[]) => toCapture({ url: shots[0].facts.source.url, shots: shots.map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
const home = () => cap([m, t, d] as unknown as Raw[]);

describe('audit engine on a captured page with known flaws', () => {
  it('finds every planted problem, located and labelled measured or judged', async () => {
    const a = auditPage(await home());
    const by = (id: string) => a.issues.find((i) => i.id === id);
    expect(by('a-lang')).toMatchObject({ category: 'accessibility', measured: true, basis: 'standard' });
    expect(by('a-alt')!.boxes.desktop).toHaveLength(1);
    expect(by('a-unnamed')).toMatchObject({ severity: 'critical' });
    expect(by('a-labels')!.problem).toMatch(/Placeholder/);
    expect(by('a-headings')!.title).toBe('Heading levels skip (h1→h4)');
    expect(by('kb-focus')!.title).toBe('7 of 24 focus stops show no focus indicator');
    expect(by('kb-order')!.problem).toMatch(/Compare/);
    expect(by('n-mobile')).toMatchObject({ severity: 'critical', devices: ['mobile'] });
    expect(by('n-items')).toMatchObject({ measured: false, title: '9 items in the main navigation' });
    expect(by('c-links')!.title).toMatch(/Read more/);
    expect(by('comp-buttons')!.title).toBe('6 different button styles');
    expect(by('col-semantic')!.title).toMatch(/Book a demo/);
    expect(by('ux-dialog')!.severity).toBe('major');
    expect(by('p-weight')!.title).toMatch(/^Page downloads 5\.\d MB$/);
    expect(by('p-tbt')!.severity).toBe('minor');
    expect(a.passes.map((p) => p.id)).toEqual(expect.arrayContaining(['p-cls', 'p-lcp', 'kb-reach']));
    for (const i of a.issues) { expect(i.estimate).toMatch(/^Estimate: /); expect(i.recommendation.length).toBeGreaterThan(5); }
  });
  it('scores only what was checked; overall is the mean of scored categories', async () => {
    const a = auditPage(await home());
    const scored = a.scores.filter((s) => s.score !== null);
    expect(a.overall).toBe(Math.round(scored.reduce((n, s) => n + s.score!, 0) / scored.length));
    expect(a.scores.find((s) => s.id === 'accessibility')!.score).toBeLessThan(50);
    expect(a.scores.every((s) => s.score === null || (s.score >= 0 && s.score <= 100))).toBe(true);
  });
  it('detects a pricing page and runs the paywall module without duplicating measured findings', async () => {
    const a = auditPage(await cap([pm, pd] as unknown as Raw[]));
    expect(a.pageType).toBe('pricing');
    expect(a.specialised!.kind).toBe('paywall');
    const mod = a.issues.filter((i) => i.module === 'Paywall Studio');
    expect(mod.length).toBeGreaterThan(0);
    expect(mod.some((i) => /contrast|pre-?selected|countdown/i.test(i.title))).toBe(false);
    expect(a.issues.find((i) => i.id === 'b-prechecked')!.severity).toBe('critical');
  });
  it('page types', () => {
    const base = sanitizeFacts({ v: 1, source: { kind: 'web', title: 'x' }, texts: [{ t: 'Sign in to continue' }], inputs: [{ type: 'password', label: 'Password' }] });
    expect(detectPageType(base, 'https://a.co/login').type).toBe('login');
    expect(detectPageType({ ...base, texts: [{ t: 'Create your account' }] }, 'https://a.co/join').type).toBe('registration');
    expect(detectPageType({ ...base, inputs: [{ type: 'card', label: 'Card number', required: true }] }, 'https://a.co/pay').type).toBe('checkout');
  });
  it('report and CSV carry every issue with evidence, basis and the estimate label', async () => {
    const c = await home(); const a = auditPage(c);
    const md = auditReportMarkdown(a, c);
    expect(md).toMatch(/^# Design & UX audit: Northwind Notes/);
    expect(md).toContain('## Prioritised roadmap');
    expect(md).toContain('Hover, pressed, disabled and error states'); // what a capture can’t show is stated
    expect((md.match(/^### \d+\./gm) ?? []).length).toBe(a.issues.length);
    expect(md).toContain('## Limits of this audit');
    const rows = auditIssuesCsv(a).split('\n');
    expect(rows).toHaveLength(a.issues.length + 1);
    expect(rows[0]).toContain('Expected improvement (estimate)');
    expect(priority({ severity: 'critical', impact: 'high', effort: 'low' } as never)).toBeGreaterThan(priority({ severity: 'minor', impact: 'low', effort: 'high' } as never));
  });
});

describe('audit workspace', () => {
  it('Audit → address → capture → scores, filters, issue detail, markers, inspector, export', async () => {
    document.documentElement.setAttribute('data-cs-reader', '2.2.0');
    const asked: { devices: { id: string }[] }[] = [];
    const h = (e: MessageEvent) => { const msg = e.data; if (msg?.type !== 'cs-reader-capture') return; asked.push(msg); setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-response', id: msg.id, url: 'http://127.0.0.1:8124/index.html', mode: 'url', shots: [m, t, d].map((s) => ({ ...(s as object), image: PX })) }, source: window })), 0); };
    window.addEventListener('message', h);
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getAllByRole('radio', { name: 'Audit' })[0]);
    await screen.findByRole('heading', { name: 'Audit a live page' });
    fireEvent.change(screen.getByLabelText('Page address'), { target: { value: '127.0.0.1:8124/index.html' } });
    fireEvent.click(screen.getByRole('button', { name: 'Capture and audit' }));
    const results = await screen.findByRole('complementary', { name: 'Audit results' });
    expect(asked[0].devices.map((x) => x.id)).toEqual(['mobile', 'tablet', 'desktop']);
    expect(within(results).getByText('Overall design quality')).toBeTruthy();
    // Filters
    const catSel = within(results).getByLabelText('Category') as HTMLSelectElement;
    fireEvent.change(catSel, { target: { value: 'performance' } });
    expect(within(results).getByText(/^Page downloads 5\.\d MB$/)).toBeTruthy();
    expect(within(results).queryByText(/focus stops/)).toBeNull();
    fireEvent.change(within(results).getByLabelText('Category'), { target: { value: 'all' } });
    fireEvent.change(within(results).getByLabelText('Finding type'), { target: { value: 'heuristic' } });
    expect(within(results).queryByText('Page language isn’t set')).toBeNull();
    fireEvent.change(within(results).getByLabelText('Finding type'), { target: { value: 'all' } });
    // Issue detail with all fields
    fireEvent.click(within(results).getByRole('button', { name: /focus stops show no focus indicator/ }));
    for (const hd of ['Problem', 'Where', 'Evidence', 'Recommendation', 'Basis', 'Effort', 'Impact', 'Expected improvement']) expect(within(results).getByRole('heading', { name: hd })).toBeTruthy();
    expect(within(results).getByText(/WCAG 2.2 2.4.7/)).toBeTruthy();
    // Markers on the canvas open issues
    const canvas = screen.getByRole('region', { name: 'Captured design' });
    fireEvent.click(within(canvas).getAllByRole('button', { name: /^Critical \d+:/ })[0]);
    expect(within(results).getByRole('heading', { name: 'Problem' })).toBeTruthy();
    // Inspector
    fireEvent.click(within(canvas).getByLabelText('Inspect'));
    fireEvent.click(within(canvas).getAllByRole('button', { name: /^Inspect cta:/ })[0]);
    expect(within(results).getByRole('heading', { name: /Main button: “Start free”/ })).toBeTruthy();
    // Scores tab
    fireEvent.click(within(results).getByRole('button', { name: '← All issues' }));
    fireEvent.click(within(results).getByRole('radio', { name: 'Scores' }));
    expect(within(results).getByText(/Hover, pressed, disabled and error states/)).toBeTruthy();
    // Zoom
    fireEvent.click(within(canvas).getByRole('button', { name: '100%' }));
    expect(within(canvas).getByText('100%', { selector: 'span' })).toBeTruthy();
    // The page is remembered in the list
    expect(screen.getByRole('complementary', { name: 'Audited pages' }).textContent).toMatch(/Northwind Notes/);
    window.removeEventListener('message', h);
  });
});
