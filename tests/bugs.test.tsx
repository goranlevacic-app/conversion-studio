// Regression tests for the bugs found in the November 2026 audit.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, act, renderHook, within } from '@testing-library/react';
import App from '../src/App';
import { usePaywalls } from '../src/lib/paywallStore';
import { strategyOf, newPersona } from '../src/paywall/strategy';
import { persist, makeBackup, parseBackup, restoreBackup, SAVE_FAILED } from '../src/lib/persist';
import { PaywallPreview } from '../src/components/paywall/PaywallPreview';
import { newPaywall } from '../src/paywall/templates';
// Read as raw text through Vite, so no Node types are needed in the browser tsconfig.
import indexHtml from '../index.html?raw';

// jsdom has no ResizeObserver; the studio canvas uses it to fit the preview.
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('undo never loses Strategy work', () => {
  it('records Strategy edits as their own undo steps', () => {
    localStorage.clear();
    const { result } = renderHook(() => usePaywalls());
    const id = result.current.active.id;
    act(() => result.current.update((p) => ({ ...p, copy: { ...p.copy, headline: 'Edited headline' } })));
    act(() => result.current.updateById(id, (p) => ({ ...p, strategy: { ...strategyOf(p), personas: [newPersona('x')] } })));
    // First undo removes only the persona; the headline edit stays.
    act(() => result.current.undo());
    expect(result.current.active.strategy?.personas ?? []).toHaveLength(0);
    expect(result.current.active.copy.headline).toBe('Edited headline');
    // Redo brings the persona back.
    act(() => result.current.redo());
    expect(result.current.active.strategy!.personas).toHaveLength(1);
  });
  it('Ctrl+Z in Strategy undoes the last strategy step, not older design edits plus everything after', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: 'Strategy' }));
    fireEvent.click(await screen.findByRole('button', { name: /Add persona/ }, { timeout: 4000 }));
    fireEvent.click(screen.getByRole('button', { name: /Add persona/ }));
    expect(screen.getAllByRole('region', { name: 'New persona' })).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getAllByRole('region', { name: 'New persona' })).toHaveLength(1);
  });
  it('Ctrl+Z does nothing in Test, where it would change a design you can’t see', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: 'Strategy' }));
    fireEvent.click(await screen.findByRole('button', { name: /Add persona/ }, { timeout: 4000 }));
    fireEvent.click(screen.getByRole('radio', { name: 'Test' }));
    await screen.findByRole('heading', { name: 'Test with people' }, { timeout: 4000 });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Strategy' }));
    expect(await screen.findAllByRole('region', { name: 'New persona' })).toHaveLength(1);
  });
});

describe('comparison table ticks', () => {
  it('keeps the tick inline so the centred cell centres it', () => {
    render(<PaywallPreview paywall={newPaywall('saas-3tier')} device="desktop" annotate={false} />);
    const tick = within(screen.getByRole('table')).getAllByRole('img', { name: 'Included' })[0] as HTMLElement;
    expect(tick.style.display).toBe('inline-flex');
    expect(tick.closest('td')!.style.textAlign).toBe('center');
  });
});

describe('saving failures are reported, and data can be backed up', () => {
  it('reports a full storage instead of failing silently, and shows a banner', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    const seen: string[] = [];
    window.addEventListener(SAVE_FAILED, (e) => seen.push((e as CustomEvent).detail.reason));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    act(() => { expect(persist('conversion-studio/x', '1')).toBe(false); });
    expect(seen).toEqual(['quota']);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/aren’t being saved.*storage is full/);
    expect(within(alert).getByRole('button', { name: 'Back up now' })).toBeTruthy();
  });
  it('backs up and restores only this app’s data', () => {
    localStorage.setItem('conversion-studio/paywalls/v1', '{"a":1}');
    localStorage.setItem('cta-lab/projects/v1', '[]');
    localStorage.setItem('other-site', 'keep');
    const b = makeBackup();
    expect(Object.keys(b.data).sort()).toEqual(['conversion-studio/paywalls/v1', 'cta-lab/projects/v1']);
    localStorage.setItem('conversion-studio/paywalls/v1', 'changed');
    localStorage.setItem('conversion-studio/studies/v1', 'new');
    restoreBackup(parseBackup(JSON.stringify(b)));
    expect(localStorage.getItem('conversion-studio/paywalls/v1')).toBe('{"a":1}');
    expect(localStorage.getItem('conversion-studio/studies/v1')).toBeNull();
    expect(localStorage.getItem('other-site')).toBe('keep');
  });
  it('rejects files that aren’t backups or contain foreign keys', () => {
    expect(() => parseBackup('nope')).toThrow(/valid JSON/);
    expect(() => parseBackup('{"format":"x"}')).toThrow(/isn’t a Conversion Studio backup/);
    expect(() => parseBackup(JSON.stringify({ format: 'conversion-studio/backup', version: 1, createdAt: '', data: { 'evil-key': 'x' } }))).toThrow(/unexpected data/);
  });
  it('Settings offers backup and restore', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Back up everything' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore from backup…' })).toBeTruthy();
  });
});

describe('site icon', () => {
  it('index.html declares an inline icon, so browsers stop requesting a missing favicon.ico', () => {
    expect(indexHtml).toMatch(/<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
  });
});
