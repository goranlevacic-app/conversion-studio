import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { sanitizeExport, exportToCaptures, baseName, installFigmaBridge } from '../src/live/figmaImport';
import { auditPage } from '../src/audit/engine';
import { auditReportMarkdown } from '../src/audit/report';
import { figmaExport } from './helpers/figmaExport';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('frames sent from the Figma plugin', () => {
  it('rejects anything that is not a plugin export', () => {
    expect(() => sanitizeExport({ kind: 'other' })).toThrow(/Figma plugin/);
    expect(() => sanitizeExport({ ...figmaExport(), frames: [] })).toThrow(/no frames/);
  });

  it('pairs the same screen at different widths into one page', async () => {
    expect(baseName('Pricing / Mobile')).toBe(baseName('Pricing – Desktop 1440'));
    const caps = await exportToCaptures(sanitizeExport(figmaExport()));
    expect(caps.map((c) => [c.title, c.shots.map((s) => s.device)])).toEqual([['Pricing · Billing app', ['m390', 'd1440']], ['Checkout / Mobile · Billing app', ['m390']]]);
    const [mobile, desktop] = caps[0].shots;
    expect(mobile).toMatchObject({ width: 390, height: 844, imageW: 390, page: { w: 390 }, mobile: true, frameName: 'Pricing / Mobile' });
    expect(desktop.height).toBe(desktop.page.h); // shorter than a screen: the whole frame is the first screen
    expect(caps[0].url).toBe('https://www.figma.com/design/ZNRbUD4MsL4svh5rZMDkP7/?node-id=1-' + (Number(mobile.frameId!.split(':')[1])));
    // Unpaired import keeps every frame separate.
    expect(await exportToCaptures(sanitizeExport(figmaExport()), { group: false })).toHaveLength(3);
  });

  it('reads positions, plans, buttons and the style inventory from the layers', async () => {
    const [cap] = await exportToCaptures(sanitizeExport(figmaExport()));
    const f = cap.shots[1].facts;
    expect(f.cards.map((c) => [c.name, c.price, c.highlighted])).toEqual([['Basic', 9, false], ['Pro', 19, true], ['Team', 49, false]]);
    expect(f.cards.every((c) => c.box && c.box.w > 300)).toBe(true);
    const pro = f.buttons.find((b) => b.label === 'Choose Pro')!;
    expect(pro).toMatchObject({ filled: true, size: 16, bg: 'rgb(79, 70, 229)' });
    expect(pro.x).toBeGreaterThan(500);
    expect(f.texts.find((t) => t.t === 'Choose your plan')).toMatchObject({ font: 'Inter', size: 48, x: 120 });
    expect(f.style!.radii).toEqual(expect.arrayContaining([6, 8]));
    expect(f.inputs).toHaveLength(1);
  });

  it('audits the design: layer checks are measured, code checks are left out and said so', async () => {
    const [cap] = await exportToCaptures(sanitizeExport(figmaExport({ missingFonts: ['Brand Sans Bold'] })));
    const a = auditPage(cap);
    const by = (id: string) => a.issues.find((i) => i.id === id);
    expect(by('f-detached')).toMatchObject({ category: 'components', measured: true, basis: 'convention' });
    expect(by('f-detached')!.title).toMatch(/1 of 3 buttons/);
    expect(by('f-fonts')).toMatchObject({ severity: 'major', category: 'typography' });
    expect(a.passes.some((p) => p.id === 'f-autolayout')).toBe(true);
    expect(by('a-lang')).toBeUndefined(); // no page code in a design
    expect(a.scores.find((s) => s.id === 'performance')!.score).toBeNull();
    expect(a.limits[0]).toMatch(/Figma design/);
    expect(a.pageType).toBe('pricing');
    expect(a.issues.some((i) => /contrast/i.test(i.title))).toBe(true); // the 11px grey fine print
    expect(auditReportMarkdown(a, cap)).toMatch(/Figma design: Billing app \/ Page 1/);
  });

  it('arrives by postMessage, asks first, then becomes an audit page with layers to inspect', async () => {
    installFigmaBridge();
    const replies: { type: string; count?: number }[] = [];
    const source = { postMessage: (m: { type: string }) => replies.push(m) } as unknown as Window;
    render(<App />);
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-figma-hello' }, source })); });
    expect(replies).toEqual([{ type: 'cs-figma-ready' }]);
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-figma-export', payload: figmaExport() }, source })); });
    const dialog = await screen.findByRole('dialog', { name: 'Import frames from Figma?' });
    expect(within(dialog).getByText('Pricing / Desktop')).toBeTruthy();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Import and audit' })); });
    expect(replies[replies.length - 1]).toEqual({ type: 'cs-figma-received', count: 2 });
    expect(await screen.findByText(/Figma frame \d+×/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Layers' }));
    fireEvent.click(screen.getByRole('button', { name: /^Plan card Pro/ }));
    const props = screen.getByRole('region', { name: 'Layer properties' });
    expect(within(props).getByText('vertical, gap 12')).toBeTruthy();
    expect(within(props).getByRole('link', { name: 'Open in Figma' }).getAttribute('href')).toMatch(/figma\.com\/design\/ZNRbUD4MsL4svh5rZMDkP7/);
    fireEvent.click(screen.getByRole('button', { name: 'Expand Plan card Pro' }));
    fireEvent.click(screen.getByRole('button', { name: /^Button, Auto Layout, prototype link/ }));
    expect(within(screen.getByRole('region', { name: 'Layer properties' })).getByText(/on click → navigate to “Checkout \/ Mobile”/)).toBeTruthy();
  });
});
