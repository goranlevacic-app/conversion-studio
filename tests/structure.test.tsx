// "Later" structure items: one main switch, single Learn, version history, cloud sync, light theme.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { navigate } from '../src/components/shell/Nav';
import { newPaywall } from '../src/paywall/templates';
import { autoSnapshot, saveVersion, listVersions, changedAreas, AUTO_EVERY_MS, HISTORY_KEY } from '../src/lib/history';
import { createGist, unlock, syncNow, push, changePassphrase, migrateFromPlaintext, readState, localHash, NeedsPassphrase, LegacyPlaintext, SYNC_FILE } from '../src/lib/sync';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); document.documentElement.className = ''; });
const boot = () => { localStorage.setItem('conversion-studio/onboarded/v1', '1'); render(<App />); };

describe('one main switch', () => {
  it('groups the workspaces by what people do, with the paywall studio under one entry and a drawer on phones', () => {
    boot();
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0];
    expect(within(nav).getAllByRole('group').map((g) => [g.getAttribute('aria-label'), within(g).getAllByRole('button').map((b) => b.textContent)])).toEqual([
      ['Overview', ['Overview']], ['Review', ['Page audits', 'Analyses', 'User flows', 'Compare']], ['Decide and prove', ['Decisions', 'Prove', 'Reports']], ['Tools', ['Paywall & Checkout', 'CTA Studio', 'Design System']],
    ]);
    expect(within(nav).getByRole('button', { name: 'Learn' })).toBeTruthy();
    expect(within(screen.getByRole('radiogroup', { name: 'Paywall & Checkout' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Design', 'Strategy', 'Compare', 'Test']);
    expect(within(nav).getByRole('button', { name: 'Paywall & Checkout' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(within(screen.getByRole('banner')).getByRole('heading', { level: 1 }).textContent).toMatch(/Paywall & Checkout$/);
    // Phones: the same navigation opens from the menu button and closes after choosing.
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Open menu' }));
    const drawer = screen.getAllByRole('navigation', { name: 'Main' })[1];
    fireEvent.click(within(drawer).getByRole('button', { name: 'Overview' }));
    expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(1);
    expect(within(nav).getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
  });
  it('puts the analysis actions under the project: one click opens the Audit ready for an address or a Figma design', async () => {
    boot();
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0];
    expect(within(nav).getByRole('button', { name: /^Project: / })).toBeTruthy();
    await act(async () => { fireEvent.click(within(nav).getByRole('button', { name: 'Analyze a page (live website)' })); });
    const url = await screen.findByLabelText('Page address', {}, { timeout: 8000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 120)); });
    expect(document.activeElement).toBe(url);
    expect(within(nav).getByRole('button', { name: 'Analyze a page (live website)' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'Page audits' }).getAttribute('aria-current')).toBe('page');
    await act(async () => { fireEvent.click(within(nav).getByRole('button', { name: 'Figma: analyze a design' })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
    expect(document.activeElement?.textContent).toBe('Import from Figma');
    // Leaving the Audit clears the highlight; on phones the same actions are in the drawer.
    fireEvent.click(within(nav).getByRole('button', { name: 'Reports' }));
    expect(within(nav).getByRole('button', { name: 'Figma: analyze a design' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[1]).getByRole('button', { name: 'Analyze a page (live website)' })).toBeTruthy();
  }, 20000);
  it('collapses the sidebar to icons that keep their names, and remembers it', () => {
    boot();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: /^Analyze live website/ })).toBeTruthy();
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Design System' })).toBeTruthy();
    expect(localStorage.getItem('conversion-studio/sidebar/v1')).toBe('collapsed');
    cleanup(); boot();
    expect(screen.getByRole('button', { name: 'Expand sidebar' }).getAttribute('aria-expanded')).toBe('false');
  });
  it('remembers the old “CTA studio” view as Buttons, and puts its project menu in the top bar', async () => {
    localStorage.setItem('conversion-studio/view/v1', 'cta');
    boot();
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'CTA Studio' }).getAttribute('aria-current')).toBe('page');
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
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Learn' }).getAttribute('aria-current')).toBe('page');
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

describe('cloud sync (GitHub gist), end-to-end encrypted', () => {
  type Call = { url: string; method: string; body?: any };
  let calls: Call[]; let gists: Record<string, { content: string; updated_at: string }>; let seq: number;
  const mockGitHub = () => {
    calls = []; gists = {}; seq = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input), method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      if ((init?.headers as Record<string, string>)?.Authorization !== 'Bearer good') return new Response('', { status: 401 });
      const id = url.match(/gists\/([^/?]+)/)?.[1] ?? `g${++seq}`;
      if (method === 'DELETE') { delete gists[id]; return new Response(null, { status: 204 }); }
      if (method === 'POST' || method === 'PATCH') gists[id] = { content: body.files[SYNC_FILE].content, updated_at: new Date(Date.UTC(2030, 0, 1, 0, 0, ++seq)).toISOString() };
      const g = gists[id]; if (!g) return new Response('', { status: 404 });
      return new Response(JSON.stringify({ id, updated_at: g.updated_at, files: { [SYNC_FILE]: { content: g.content, truncated: false } } }), { status: 200 });
    });
  };
  const write = (k: string, v: string) => localStorage.setItem(k, v);
  const PASS = 'correct horse battery staple';

  it('uploads only ciphertext: no data, device name or token readable in the gist', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', '{"name":"Secret launch pricing"}');
    const { id, keys } = await createGist('good', PASS);
    const uploaded = calls[0].body.files[SYNC_FILE].content as string;
    expect(calls[0].body.public).toBe(false);
    expect(uploaded).not.toMatch(/Secret launch pricing|paywalls|good|Linux|Mac|Windows|Browser/);
    const env = JSON.parse(uploaded);
    expect(env).toMatchObject({ format: 'conversion-studio/sync-e2e', kdf: { alg: 'PBKDF2-SHA256', iter: 600000 }, enc: { alg: 'AES-256-GCM' } });
    expect(keys.salt).toBe(env.kdf.salt);
    expect(JSON.stringify(gists[id])).not.toContain(PASS);
  }, 20000);

  it('another device needs the right passphrase; tampering is detected', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', 'v1');
    const { id } = await createGist('good', PASS);
    await expect(unlock('good', id, 'wrong passphrase here')).rejects.toBeInstanceOf(NeedsPassphrase);
    const keys = await unlock('good', id, PASS);
    const env = JSON.parse(gists[id].content); const ct = env.ct as string;
    env.ct = (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1);
    gists[id] = { ...gists[id], content: JSON.stringify(env), updated_at: '2031-01-01T00:00:00Z' };
    await expect(syncNow({ token: 'good', gistId: id, auto: true, keys })).rejects.toBeInstanceOf(NeedsPassphrase);
  }, 30000);

  it('uploads local changes, downloads remote ones, and asks when both changed', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', 'v1');
    const { id, keys } = await createGist('good', PASS);
    const cfg = { token: 'good', gistId: id, auto: true, keys };
    expect((await syncNow(cfg)).kind).toBe('up-to-date');
    write('conversion-studio/paywalls/v1', 'v2-local');
    expect((await syncNow(cfg)).kind).toBe('pushed');
    // another device (same key) uploads v3
    const st = readState();
    write('conversion-studio/paywalls/v1', 'v3-remote'); await push(cfg);
    write('conversion-studio/paywalls/v1', 'v2-local');
    localStorage.setItem('cs-sync/state/v1', JSON.stringify(st)); // this device hasn't seen v3
    expect((await syncNow(cfg, { allowPull: false })).kind).toBe('remote-newer');
    expect((await syncNow(cfg)).kind).toBe('pulled');
    expect(localStorage.getItem('conversion-studio/paywalls/v1')).toBe('v3-remote');
    expect(readState().localHash).toBe(localHash());
    // both change → conflict, nothing overwritten
    const st2 = readState();
    write('conversion-studio/paywalls/v1', 'v4-remote'); await push(cfg);
    localStorage.setItem('cs-sync/state/v1', JSON.stringify(st2));
    write('conversion-studio/paywalls/v1', 'v4-local');
    expect((await syncNow(cfg)).kind).toBe('conflict');
    expect(localStorage.getItem('conversion-studio/paywalls/v1')).toBe('v4-local');
  }, 30000);

  it('changing the passphrase locks out devices with the old key', async () => {
    mockGitHub();
    write('conversion-studio/paywalls/v1', 'v1');
    const { id, keys } = await createGist('good', PASS);
    const old = { token: 'good', gistId: id, auto: true, keys };
    await changePassphrase(old, 'a completely different phrase');
    await expect(syncNow(old)).rejects.toBeInstanceOf(NeedsPassphrase);
    expect((await unlock('good', id, 'a completely different phrase')).salt).not.toBe(keys.salt);
  }, 30000);

  it('refuses to sync into an old unencrypted gist, and moves it to an encrypted one, deleting the old', async () => {
    mockGitHub();
    gists.legacy = { content: JSON.stringify({ data: { 'conversion-studio/paywalls/v1': 'plain' }, createdAt: '' }), updated_at: '2029-01-01T00:00:00Z' };
    const cfg = { token: 'good', gistId: 'legacy', auto: true };
    await expect(unlock('good', 'legacy', PASS)).rejects.toBeInstanceOf(LegacyPlaintext);
    const next = await migrateFromPlaintext(cfg, PASS);
    expect(next.gistId).not.toBe('legacy');
    expect(gists.legacy).toBeUndefined();
    expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/gists/legacy'))).toBe(true);
    expect(JSON.parse(gists[next.gistId!].content).format).toBe('conversion-studio/sync-e2e');
  }, 20000);

  it('explains a rejected token', async () => {
    mockGitHub();
    await expect(createGist('bad', PASS)).rejects.toThrow(/rejected the token/);
  }, 20000);
});

describe('Phase 0: no single conversion number', () => {
  it('shows quality by area instead, in the studio and in exports', async () => {
    const { DIMS } = await import('../src/paywall/scoring');
    const { paywallReport } = await import('../src/paywall/export');
    expect(DIMS.some((d) => d.id === 'conversion')).toBe(false);
    expect(paywallReport(newPaywall('saas-tiers'))).not.toMatch(/conversion potential/i);
    boot();
    expect(screen.queryByText(/conversion potential/i)).toBeNull();
    expect(screen.getByRole('region', { name: 'Quality by area' })).toBeTruthy();
  });
});
