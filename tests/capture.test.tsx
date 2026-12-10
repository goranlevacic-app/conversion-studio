import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { act, cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import App from '../src/App';
import m from './fixtures/capture/facts-mobile.json';
import t from './fixtures/capture/facts-tablet.json';
import d from './fixtures/capture/facts-desktop.json';
import { auditDevice, crossDevice } from '../src/live/visual';
import { sanitizeFacts } from '../src/live/facts';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { CaptureStudio } from '../src/components/paywall/CaptureStudio';

// Facts captured by the Reader extension in Chrome from a responsive test page (tests/fixtures/capture).
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); document.documentElement.removeAttribute('data-cs-reader'); });
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const RAW = { url: 'http://127.0.0.1:8124/pricing.html', mode: 'url', shots: [
  { device: 'mobile', width: 390, height: 844, dsf: 2, mobile: true, image: PX, imageW: 656, imageH: 2160, page: { w: 656, h: 2160 }, truncated: false, loaded: true, facts: m },
  { device: 'tablet', width: 768, height: 1024, dsf: 1, mobile: true, image: PX, imageW: 768, imageH: 1712, page: { w: 768, h: 1712 }, truncated: false, loaded: true, facts: t },
  { device: 'desktop', width: 1440, height: 900, dsf: 1, mobile: false, image: PX, imageW: 1440, imageH: 1712, page: { w: 1440, h: 1712 }, truncated: false, loaded: true, facts: d },
] };

describe('device audit of a real capture', () => {
  const audit = (f: unknown, id: string, w: number, h: number, mobile: boolean) => auditDevice(sanitizeFacts(f), { id, width: w, height: h, mobile });
  it('phone: overflow zooms the page out; sizes are judged as seen', () => {
    const a = audit(m, 'mobile', 390, 844, true);
    const ids = a.findings.map((f) => f.id);
    expect(a.findings.find((f) => f.id === 'r-overflow')!.title).toBe('Page is 656px wide on a 390px screen');
    expect(a.zoom).toBeCloseTo(390 / 656, 3);
    expect(a.findings.find((f) => f.id === 'cta-size')).toMatchObject({ tone: 'bad', title: 'Main button is 45×19px' });
    expect(ids).toEqual(expect.arrayContaining(['b-prechecked', 'b-timer', 'b-fineprint', 't-contrast']));
    expect(a.findings.find((f) => f.id === 'b-fineprint')!.detail).not.toMatch(/Start trial/);
    expect(a.elements.find((e) => e.kind === 'cta')!.label).toBe('Start trial'); // the highlighted plan’s button
  });
  it('desktop: three plans, same-looking buttons, every finding located on the page', () => {
    const a = audit(d, 'desktop', 1440, 900, false);
    expect(a.findings.find((f) => f.id === 'p-visible')!.title).toBe('All 3 plans start in the first screen');
    expect(a.findings.find((f) => f.id === 'cta-rivals')!.boxes).toHaveLength(3);
    expect(a.findings.find((f) => f.id === 'cta-fold')!.tone).toBe('good');
    for (const f of a.findings.filter((x) => x.tone !== 'good' && x.id !== 'h-fonts')) expect(f.boxes.length, f.id).toBeGreaterThan(0);
  });
  it('across sizes: the plan hidden on phones', () => {
    const shots = ([['mobile', m, 390, 844, true], ['desktop', d, 1440, 900, false]] as const).map(([id, f, w, h, mob]) => { const facts = sanitizeFacts(f); return { device: id, label: id === 'mobile' ? 'Mobile' : 'Desktop', facts, audit: auditDevice(facts, { id, width: w, height: h, mobile: mob }) }; });
    expect(crossDevice(shots).map((x) => x.title)).toContain('Mobile: Team not shown');
  });
});

describe('the rebuilt original invents nothing', () => {
  it('no discount percentage the page doesn’t state, real features in the table, the page’s own usage claim', async () => {
    const { analyzeFacts, enrichFromFacts } = await import('../src/live/analyze');
    const { answersToPaywall } = await import('../src/paywall/audit');
    const f = sanitizeFacts(d);
    const { answers } = analyzeFacts(f);
    const p = enrichFromFacts(answersToPaywall({ ...answers, comparisonTable: true, socialProof: 'verified' }), f);
    expect(p.pricing.discount.percent).toBe(0); // “Offer ends in …” but no “% off” on the page
    expect(p.features.rows.map((r) => r.label)).toEqual(expect.arrayContaining(['Unlimited projects', 'SSO']));
    expect(p.features.rows.some((r) => /^Feature \d/.test(r.label))).toBe(false);
    expect(p.trust.socialProof.text).toBe('Trusted by 12,000 teams');
  });
});

describe('capture studio', () => {
  it('switches devices, shows markers, explains findings, inspects elements, compares and creates', async () => {
    const cap = await toCapture(RAW, DEVICE_SIZES);
    let created: { name: string; live?: { captureId?: string } } | null = null;
    render(<CaptureStudio capture={cap} onClose={() => {}} onCreate={(p) => { created = p; }} />);
    const dlg = screen.getByRole('dialog', { name: /Production capture: Acme Pricing/ });
    expect(within(dlg).getByRole('img', { name: 'The page as captured at 1440×900' })).toBeTruthy();
    // Markers are numbered and open their finding
    fireEvent.click(within(dlg).getAllByRole('button', { name: /^Problem 1:/ })[0]);
    expect(within(dlg).getByRole('heading', { name: /Assessment/ })).toBeTruthy();
    expect(within(dlg).getByText(/Its effect on conversion hasn’t been measured/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: '← All findings' }));
    // Phone
    fireEvent.click(within(dlg).getByRole('radio', { name: /Mobile 390/ }));
    expect(within(dlg).getByText(/zoomed out to 59%/)).toBeTruthy();
    expect(within(dlg).getByText('Page is 656px wide on a 390px screen')).toBeTruthy();
    expect(within(dlg).getByText('Mobile 390: Team not shown')).toBeTruthy();
    // Inspect the main button
    fireEvent.click(within(dlg).getByLabelText('Inspect elements'));
    fireEvent.click(within(dlg).getByRole('button', { name: 'Inspect cta: Start trial' }));
    expect(within(dlg).getByRole('heading', { name: /Main button: “Start trial”/ })).toBeTruthy();
    expect(within(dlg).getByText('Main button is 45×19px')).toBeTruthy();
    // Side by side
    fireEvent.click(within(dlg).getByRole('radio', { name: 'Side by side' }));
    expect(within(dlg).getAllByRole('img').length).toBe(3);
    // Original vs optimised: removing all recommendations makes both scores equal
    fireEvent.click(within(dlg).getByRole('radio', { name: 'Original vs optimised' }));
    const overall = () => within(dlg).getByRole('row', { name: /Overall UX score/ }).textContent!;
    expect(within(dlg).getByText(/not measured results/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Remove all' }));
    expect(overall()).not.toMatch(/\(/);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Apply all' }));
    expect(overall()).toMatch(/\(\+\d+\)/);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Create optimised as design' }));
    expect(created!.name).toMatch(/\(optimised\)$/);
    expect(created!.live!.captureId).toBe(cap.id);
  });
});

describe('in the app with Reader extension 2', () => {
  it('address → sizes → Analyze page → capture studio → design with the capture on the Score tab', async () => {
    document.documentElement.setAttribute('data-cs-reader', '2.0.0');
    const asked: unknown[] = [];
    const h = (e: MessageEvent) => { const msg = e.data; if (msg?.type !== 'cs-reader-capture') return; asked.push(msg); setTimeout(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-progress', id: msg.id, text: 'Capturing mobile (390×844), 1 of 2…' }, source: window })); window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-response', id: msg.id, ...RAW, shots: RAW.shots.filter((s) => msg.devices.some((x: { id: string }) => x.id === ({ mobile: 'm390', tablet: 't768', desktop: 'd1440' } as Record<string, string>)[s.device])) }, source: window })); }, 0); };
    window.addEventListener('message', h);
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Import a live page or Figma frame/ }));
    const d0 = screen.getByRole('dialog', { name: 'Import a live design' });
    expect(within(d0).getByText(/Reader extension 2.0.0 is installed/)).toBeTruthy();
    fireEvent.click(within(d0).getByLabelText(/Tablet 768/));
    fireEvent.change(within(d0).getByLabelText('Page address'), { target: { value: '127.0.0.1:8124/pricing.html' } });
    fireEvent.click(within(d0).getByRole('button', { name: 'Analyze page' }));
    const dlg = await screen.findByRole('dialog', { name: /Production capture: Acme Pricing/ });
    expect((asked[0] as { devices: { id: string }[] }).devices.map((x) => x.id)).toEqual(['m390', 'd1440']); // quick set minus tablet
    expect(within(dlg).getAllByRole('radio', { name: /^(Mobile|Tablet|Desktop) \d+$/ }).map((r) => r.textContent)).toEqual(['Mobile 390', 'Desktop 1440']);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Create design and score it' }));
    expect(await screen.findByText('Production capture')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the capture with annotations' })).toBeTruthy();
    window.removeEventListener('message', h);
  });
  it('a tab sent from the extension’s toolbar button opens the Audit and is captured only after confirming', async () => {
    document.documentElement.setAttribute('data-cs-reader', '2.1.0');
    const asked: { type: string; tabId?: number }[] = [];
    const h = (e: MessageEvent) => { const msg = e.data; if (!msg?.type?.startsWith('cs-reader-') || msg.type === 'cs-reader-response' || msg.type === 'cs-reader-progress') return; asked.push(msg); const reply = msg.type === 'cs-reader-tabs' ? { tabs: [{ id: 42, title: 'Acme Pricing', url: 'https://acme.test/pricing' }] } : { ...RAW, mode: 'tab' }; setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-response', id: msg.id, ...reply }, source: window })), 0); };
    window.addEventListener('message', h);
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    window.history.replaceState(null, '', '/#capture-tab=42');
    render(<App />);
    const offer = await screen.findByRole('group', { name: 'Audit the open tab' }, { timeout: 8000 });
    expect(within(offer).getByText('Acme Pricing')).toBeTruthy();
    expect(window.location.hash).toBe('#/audit'); // the hand-off hash is replaced by the Audit's own address
    expect(asked.map((x) => x.type)).toEqual(['cs-reader-tabs']); // nothing captured yet
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Page audits' }).getAttribute('aria-current')).toBe('page');
    await act(async () => { fireEvent.click(within(offer).getByRole('button', { name: 'Capture and audit' })); });
    expect(asked[1]).toMatchObject({ type: 'cs-reader-capture', tabId: 42 });
    expect((await screen.findAllByText(/Captured from an open tab without reloading/, {}, { timeout: 8000 })).length).toBeGreaterThan(0);
    window.removeEventListener('message', h);
  }, 25000);
});
