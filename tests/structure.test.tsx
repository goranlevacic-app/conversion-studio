// "Later" structure items: one main switch, single Learn, version history, cloud sync, light theme.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { navigate } from '../src/components/shell/Nav';
import { newPaywall } from '../src/paywall/templates';
import { autoSnapshot, saveVersion, listVersions, changedAreas, AUTO_EVERY_MS, HISTORY_KEY } from '../src/lib/history';
import { saveConfig, createGist, syncNow, readState, localHash, SYNC_FILE } from '../src/lib/sync';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); document.documentElement.className = ''; });
const boot = () => { localStorage.setItem('conversion-studio/onboarded/v1', '1'); render(<App />); };

describe('one main switch', () => {
  it('has six workspaces in the top bar and a bottom tab bar, with no left rail', () => {
    boot();
    const sw = screen.getByRole('radiogroup', { name: 'Workspace' });
    expect(within(sw).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Design', 'Strategy', 'Compare', 'Test', 'Buttons', 'Learn']);
    const tabs = screen.getByRole('navigation', { name: 'Workspaces' });
    expect(within(tabs).getAllByRole('button')).toHaveLength(6);
    expect(within(tabs).getByRole('button', { name: 'Design' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByRole('banner')).toHaveLength(1);
  });
  it('remembers the old “CTA studio” view as Buttons, and puts its project menu in the top bar', async () => {
    localStorage.setItem('conversion-studio/view/v1', 'cta');
    boot();
    expect(screen.getByRole('radio', { name: 'Buttons' }).getAttribute('aria-checked')).toBe('true');
    const header = screen.getByRole('banner');
    expect(await within(header).findByText('My first CTA project', {}, { timeout: 4000 })).toBeTruthy();
  });
  it('the paywall controls live in the top bar; device controls sit above the preview', () => {
    boot();
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(within(header).queryByRole('radiogroup', { name: 'Device' })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Preview' })).getByRole('radiogroup', { name: 'Device' })).toBeTruthy();
  });
  it('links from the behaviour lab land in the single Learn area, on the exercises', async () => {
    boot();
    act(() => navigate('learn', 'exercises'));
    expect((await screen.findByRole('radio', { name: 'Try it yourself' }, { timeout: 4000 })).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Learn' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('light theme', () => {
  it('Settings switches to light and remembers it', () => {
    boot();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.classList.contains('theme-light')).toBe(true);
    expect(localStorage.getItem('conversion-studio/theme/v1')).toBe('light');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.classList.contains('theme-light')).toBe(false);
  });
});

describe('version history', () => {
  it('autosaves at most every 10 minutes and only when something changed', () => {
    const p = newPaywall('saas-3tier');
    const t0 = 1_000_000;
    expect(autoSnapshot(p, t0)!.label).toBe('First saved state');
    expect(autoSnapshot(p, t0 + AUTO_EVERY_MS * 2)).toBeNull(); // unchanged
    const q = { ...p, copy: { ...p.copy, headline: 'New headline' } };
    expect(autoSnapshot(q, t0 + 1000)).toBeNull(); // too soon
    expect(autoSnapshot(q, t0 + AUTO_EVERY_MS + 1)!.label).toBe('Autosave');
    saveVersion(q, 'Before pricing test');
    const list = listVersions(p.id);
    expect(list.map((x) => x.label)).toEqual(['Before pricing test', 'Autosave', 'First saved state']);
    expect(changedAreas(list[2].design, list[1].design)).toEqual(['Copy']);
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY)!)[p.id]).toHaveLength(3);
  });
  it('can be opened from the design menu, saves a named version and restores it', () => {
    boot();
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Save version/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Save the current design as a version'), { target: { value: 'Original' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save version/ }));
    expect(within(dialog).getByText('Original')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    // change the headline, then restore
    fireEvent.click(screen.getByRole('button', { name: /^Copy/ }));
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Version history/ }));
    const d2 = screen.getByRole('dialog');
    const row = within(d2).getByText('Original').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Restore' }));
    fireEvent.click(within(within(d2).getByRole('alertdialog')).getByRole('button', { name: 'Restore' }));
    expect(screen.getByTestId('paywall-preview').textContent).not.toContain('Changed');
    expect(within(d2).getByText('Before restoring')).toBeTruthy();
  });
});

describe('cloud sync (GitHub gist)', () => {
  type Call = { url: string; method: string; body?: any };
  let calls: Call[]; let remote: { content: string; updated_at: string } | null;
  const mockGitHub = () => {
    calls = []; remote = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input), method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      if ((init?.headers as Record<string, string>)?.Authorization !== 'Bearer good') return new Response('', { status: 401 });
      if (method === 'POST' || method === 'PATCH') remote = { content: body.files[SYNC_FILE].content, updated_at: new Date(Date.now() + calls.length * 1000).toISOString() };
      return new Response(JSON.stringify({ id: 'gist1', updated_at: remote?.updated_at, files: remote ? { [SYNC_FILE]: { content: remote.content, truncated: false } } : {} }), { status: 200 });
    });
  };
  const write = (k: string, v: string) => localStorage.setItem(k, v);

  it('creates a secret gist without ever uploading the token', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', '{"a":1}');
    saveConfig({ token: 'good', gistId: null, auto: true });
    const id = await createGist('good');
    expect(id).toBe('gist1');
    expect(calls[0].body.public).toBe(false);
    expect(calls[0].body.files[SYNC_FILE].content).not.toContain('good');
    expect(JSON.parse(calls[0].body.files[SYNC_FILE].content).data['conversion-studio/paywalls/v1']).toBe('{"a":1}');
  });
  it('uploads local changes, downloads remote ones, and asks when both changed', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', 'v1');
    const cfg = { token: 'good', gistId: 'gist1', auto: true };
    await createGist('good');
    expect((await syncNow(cfg)).kind).toBe('up-to-date');
    write('conversion-studio/paywalls/v1', 'v2-local');
    expect((await syncNow(cfg)).kind).toBe('pushed');
    expect(JSON.parse(remote!.content).data['conversion-studio/paywalls/v1']).toBe('v2-local');
    // another device uploads
    remote = { content: JSON.stringify({ data: { 'conversion-studio/paywalls/v1': 'v3-remote' }, createdAt: '' }), updated_at: '2099-01-01T00:00:00Z' };
    expect((await syncNow(cfg, { allowPull: false })).kind).toBe('remote-newer');
    expect((await syncNow(cfg)).kind).toBe('pulled');
    expect(localStorage.getItem('conversion-studio/paywalls/v1')).toBe('v3-remote');
    expect(readState().localHash).toBe(localHash());
    // both change → conflict, nothing overwritten
    write('conversion-studio/paywalls/v1', 'v4-local');
    remote = { content: JSON.stringify({ data: { 'conversion-studio/paywalls/v1': 'v4-remote' }, createdAt: '' }), updated_at: '2099-02-01T00:00:00Z' };
    const r = await syncNow(cfg);
    expect(r.kind).toBe('conflict');
    expect(localStorage.getItem('conversion-studio/paywalls/v1')).toBe('v4-local');
  });
  it('explains a rejected token', async () => {
    mockGitHub();
    await expect(createGist('bad')).rejects.toThrow(/rejected the token/);
  });
});
