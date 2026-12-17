import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';
import { readRoute, routeHash, writeRoute } from '../src/lib/route';
import { sanitizeExport, exportToCaptures } from '../src/live/figmaImport';
import { addToAudit } from '../src/audit/pages';
import { figmaExport } from './helpers/figmaExport';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });
const boot = (hash: string) => { localStorage.setItem('conversion-studio/onboarded/v1', '1'); window.history.replaceState(null, '', `/${hash}`); render(<App />); };

describe('a link for every object', () => {
  it('reads and writes #/workspace/id?params, and leaves other hashes alone', () => {
    const r = { mode: 'audit', id: 'fig-a b', params: { size: 'm390', issue: 't-contrast' } };
    expect(readRoute(routeHash(r))).toEqual(r);
    expect(readRoute('#share=abc')).toBeNull();
    window.history.replaceState(null, '', '/#share=abc');
    writeRoute({ mode: 'audit', params: {} });
    expect(window.location.hash).toBe('#share=abc');
  });
  it('opens the workspace in the address', async () => {
    boot('#/reports');
    expect(await screen.findByRole('button', { name: 'Download HTML report' }, { timeout: 8000 })).toBeTruthy();
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Reports' }).getAttribute('aria-current')).toBe('page');
  }, 15000);
  it('opens an audited page at a size with a finding selected, and keeps the address in step', async () => {
    const caps = await exportToCaptures(sanitizeExport(figmaExport()));
    await addToAudit(caps);
    const id = caps[0].id;
    boot(`#/audit/${id}?size=m390&issue=f-detached`);
    const results = await screen.findByRole('complementary', { name: 'Audit results' }, { timeout: 8000 });
    expect(within(results).getAllByText(/buttons aren’t component instances/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Figma frame 390×/)).toBeTruthy();
    expect(window.location.hash).toBe(`#/audit/${id}?size=m390&issue=f-detached`);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: /^Copy link to this finding/ })).toBeTruthy();
  }, 15000);
});
