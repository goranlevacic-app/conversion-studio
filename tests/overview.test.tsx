import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { sanitizeExport, exportToCaptures } from '../src/live/figmaImport';
import { addToAudit } from '../src/audit/pages';
import { auditPage } from '../src/audit/engine';
import { figmaExport } from './helpers/figmaExport';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });
const boot = async () => {
  localStorage.setItem('conversion-studio/onboarded/v1', '1');
  localStorage.setItem('conversion-studio/view/v1', 'home');
  await act(async () => { render(<App />); });
};

describe('Overview', () => {
  it('starts an empty project with the three steps instead of figures', async () => {
    await boot();
    expect(await screen.findByRole('heading', { name: /Nothing in “My first project” yet/ }, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText('Open findings')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Decisions →' }));
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Decisions' }).getAttribute('aria-current')).toBe('page');
  }, 15000);

  it('counts the project’s own pages and findings, ranks what to fix, and opens a finding in the Audit', async () => {
    const caps = await exportToCaptures(sanitizeExport(figmaExport()));
    await addToAudit(caps);
    const open = caps.flatMap((c) => auditPage(c).issues).filter((i) => i.severity !== 'info');
    await boot();
    const stat = (await screen.findByText('Pages audited', {}, { timeout: 8000 })).parentElement!;
    expect(stat.textContent).toContain(String(caps.length));
    // Open findings: the same count the audit gives (none decided yet), never a placeholder.
    await screen.findByText(new RegExp(`^${open.filter((i) => i.severity === 'critical').length} critical · `), {}, { timeout: 8000 });
    // Fix these first: up to three, each saying why it is there; the rest of the backlog follows.
    const fix = screen.getByRole('region', { name: 'Fix these first' });
    const rows = within(fix).getAllByRole('button').filter((b) => b.closest('ol'));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(3);
    expect(rows[0].textContent).toMatch(/Critical|Major|Minor/);
    expect(screen.getByRole('region', { name: 'Next in the backlog' })).toBeTruthy();
    // No goal yet: the Overview asks for one.
    expect(screen.getByRole('region', { name: 'What is this project for?' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Recent activity' })).getAllByRole('button').filter((b) => /^Audited /.test(b.textContent ?? '')).length).toBe(caps.length);
    await act(async () => { fireEvent.click(rows[0]); });
    expect(window.location.hash).toMatch(/^#\/audit\/[^?]+\?issue=/);
    expect(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Page audits' }).getAttribute('aria-current')).toBe('page');
  }, 20000);
});
