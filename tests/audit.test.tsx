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
    expect(by('n-mobile')).toMatchObject({ severity: 'critical', devices: ['mobile'], scope: 'viewport' });
    expect(by('a-lang')).toMatchObject({ scope: 'page', devices: ['mobile', 'tablet', 'desktop'] });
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
  it('scores only what was checked; overall is the equal-weight mean of evaluated dimensions', async () => {
    const a = auditPage(await home());
    const scored = a.dimensions.filter((s) => s.score !== null);
    expect(a.dimensions).toHaveLength(12);
    expect(a.overall).toBe(Math.round(scored.reduce((n, s) => n + s.score!, 0) / scored.length));
    for (const d of a.dimensions) {
      if (d.score === null) { expect(d.checks).toBeLessThan(2); expect(d.confidence).toBeNull(); expect(d.reason).toBeTruthy(); }
      else expect(d.checks).toBeGreaterThanOrEqual(2);
    }
    expect(a.dimensions.find((d) => d.id === 'accessibility')!.found).toBeGreaterThan(0);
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
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Page audits' }));
    await screen.findByRole('heading', { name: 'Audit a live page' }, { timeout: 10000 });
    fireEvent.change(screen.getByLabelText('Page address'), { target: { value: '127.0.0.1:8124/index.html' } });
    fireEvent.click(screen.getByRole('button', { name: 'Capture and audit' }));
    const results = await screen.findByRole('complementary', { name: 'Audit results' });
    expect(asked[0].devices.map((x) => x.id)).toEqual(['m375', 'm390', 'm430', 't768', 't1024', 'd1280', 'd1440', 'd1600', 'd1920']);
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
    for (const hd of ['Issue', 'Location', 'Evidence', 'Impact', 'Recommendation', 'Implementation', 'Why this confidence', 'Validation']) expect(within(results).getByRole('heading', { name: hd })).toBeTruthy();
    expect(within(results).getByText(/WCAG 2.2 2.4.7/)).toBeTruthy();
    // Team review: not shared yet, so it says how to start (the thread is the one Decisions shows).
    expect(within(results).getByRole('button', { name: 'share the project' })).toBeTruthy();
    // Markers on the canvas open issues
    const canvas = screen.getByRole('region', { name: 'Captured design' });
    fireEvent.click(within(canvas).getAllByRole('button', { name: /^Critical \d+:/ })[0]);
    expect(within(results).getByRole('heading', { name: 'Issue' })).toBeTruthy();
    // Inspector
    fireEvent.click(within(canvas).getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Inspect elements/ }));
    fireEvent.click(within(canvas).getAllByRole('button', { name: /^Inspect cta:/ })[0]);
    expect(within(results).getByRole('heading', { name: /Main button: “Start free”/ })).toBeTruthy();
    // Scores tab
    fireEvent.click(within(results).getByRole('button', { name: '← All issues' }));
    fireEvent.click(within(results).getByRole('radio', { name: 'Dimensions' }));
    // Twelve dimensions, each with a score or "Not evaluated", the criteria and what is not covered.
    expect(within(results).getAllByRole('listitem').filter((li) => li.querySelector('summary')).length).toBe(12);
    expect(within(results).getByText(/disabled and error states/)).toBeTruthy();
    fireEvent.click(within(results).getByRole('radio', { name: 'By check area' }));
    expect(within(results).getAllByText(/disabled and error states/).length).toBeGreaterThan(0);
    // Zoom
    fireEvent.click(within(canvas).getByRole('button', { name: '100%' }));
    expect(within(canvas).getByText('100%', { selector: 'span' })).toBeTruthy();
    // The page is remembered in the list
    expect(screen.getByRole('button', { name: 'Add page' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Northwind Notes/ }).length).toBeGreaterThan(0);
    window.removeEventListener('message', h);
  });
});

describe('nine viewport sizes (real capture of a responsive landing page)', () => {
  const files = import.meta.glob('./fixtures/viewports/*.json', { eager: true, import: 'default' });
  const nine = () => toCapture({ url: 'http://127.0.0.1:8124/landing.html', shots: Object.values(files).map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
  it('each size rendered at its own width, with a score and its own findings', async () => {
    const c = await nine();
    expect(c.shots.map((s) => s.width).sort((a, b) => a - b)).toEqual([375, 390, 430, 768, 1024, 1280, 1440, 1600, 1920]);
    expect(c.shots.every((s) => s.facts.viewport!.w === s.width)).toBe(true); // real layout width, not a scaled screenshot
    const a = auditPage(c);
    expect(a.viewports).toHaveLength(9);
    expect(a.viewports.every((v) => v.score !== null && v.ctaInFirstScreen === true)).toBe(true);
    const by = (id: string) => a.issues.find((i) => i.id === id)!;
    expect(by('r-whitespace').devices.sort()).toEqual(['d1600', 'd1920']);
    expect(by('r-whitespace').evidence.join(' ')).toMatch(/Desktop 1920: content spans 760px of 1920px \(40%\)/);
    expect(by('r-headline').devices.sort()).toEqual(['m375', 'm390', 'm430']);
    expect(by('r-hidden').evidence.join(' ')).toMatch(/Customer stories/);
    expect(by('r-order').evidence[0]).toMatch(/Simple pricing → Features/); // visual order, not source order
    expect(a.issues.some((i) => i.id === 'n-mobile')).toBe(false); // the menu button replaces the links
    expect(a.issues.some((i) => i.id === 't-leading')).toBe(false); // headlines aren’t paragraphs
    const wide = a.viewports.find((v) => v.device === 'd1920')!;
    expect(wide.usedWidth).toBe(40);
  });
  it('the workspace switches between all sizes, compares at one scale and lists per-size scores', async () => {
    const c = await nine();
    document.documentElement.setAttribute('data-cs-reader', '2.3.0');
    const asked: { type: string; device?: { width: number } }[] = [];
    const h = (e: MessageEvent) => { const msg = e.data; if (!msg?.type?.startsWith('cs-reader-') || /response|progress/.test(msg.type)) return; asked.push(msg); const reply = msg.type === 'cs-reader-live' ? { ok: true, scale: 0.685 } : { url: c.url, mode: 'url', shots: Object.values(files).map((s) => ({ ...(s as object), image: PX })) }; setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-response', id: msg.id, ...reply }, source: window })), 0); };
    window.addEventListener('message', h);
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Page audits' }));
    fireEvent.change(await screen.findByLabelText('Page address', undefined, { timeout: 10000 }), { target: { value: '127.0.0.1:8124/landing.html' } });
    fireEvent.click(screen.getByRole('button', { name: 'Capture and audit' }));
    const results = await screen.findByRole('complementary', { name: 'Audit results' });
    const sw = screen.getByRole('radiogroup', { name: 'Viewport size' });
    expect(within(sw).getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? r.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^Mobile 375 · score at this size \d+$/), expect.stringMatching(/^Desktop 1920 · score at this size \d+$/), 'Side by side']));
    fireEvent.click(within(sw).getByRole('radio', { name: /^Desktop 1920/ }));
    expect(screen.getByText(/rendered at 1920×1080/)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The page as captured at 1920×1080' })).toBeTruthy();
    // Live test at this size
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Test live at this size/ }));
    expect(await screen.findByText(/Opened at 1920×1080, shown at 69% to fit your screen/)).toBeTruthy();
    expect(asked.find((x) => x.type === 'cs-reader-live')!.device!.width).toBe(1920);
    // Sizes tab and the filter for this size
    fireEvent.click(within(results).getByRole('radio', { name: 'Sizes (9)' }));
    const table = within(results).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(10);
    fireEvent.click(within(table).getByRole('button', { name: 'Mobile 375' }));
    expect((within(results).getByLabelText('Only issues at this size') as HTMLInputElement).checked).toBe(true);
    expect(within(results).getByText('Headline wraps onto many lines on phones')).toBeTruthy();
    expect(within(results).queryByText('Wide screens leave most of the width empty')).toBeNull();
    // Scores for this size only
    fireEvent.click(within(results).getByRole('radio', { name: 'Dimensions' }));
    fireEvent.click(within(results).getByRole('radio', { name: 'By check area' }));
    fireEvent.click(within(results).getByRole('radio', { name: 'Mobile 375' }));
    // Side by side at one scale
    fireEvent.click(within(sw).getByRole('radio', { name: 'Side by side' }));
    expect(screen.getAllByRole('region', { name: / capture$/ })).toHaveLength(9);
    expect(screen.getByText(/Same scale for all/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Desktop 1600'));
    expect(screen.getAllByRole('region', { name: / capture$/ })).toHaveLength(8);
    window.removeEventListener('message', h);
  });
});
