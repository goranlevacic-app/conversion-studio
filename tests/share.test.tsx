import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { FakeServer } from './fakeRemote';
import { setRemote } from '../src/cloud/session';
import { addDecision } from '../src/decisions/store';
import { syncOf } from '../src/cloud/sync';
import { activeProjectId } from '../src/project/store';
import { ReportView, reportToken } from '../src/components/cloud/ReportView';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); localStorage.clear(); setRemote(null, null); });

// Share is one click from every workspace (top bar); the project menu opens the same panel.
const openShare = async () => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Share(d)?$/ })); });
  return screen.getByRole('dialog', { name: /^Share and sync/ });
};

describe('team sharing', () => {
  it('compares team sharing, device sync and report links in one panel, from the top bar or the project menu', async () => {
    await act(async () => { render(<App />); });
    let dlg = await openShare();
    const table = within(dlg).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Compare', 'Share with your team', 'Sync your devices', 'Report link']);
    expect(table.textContent).toMatch(/except page captures/);
    await act(async () => { fireEvent.click(within(dlg).getByRole('radio', { name: 'Sync your devices' })); });
    expect((await within(dlg).findAllByText(/GitHub/, undefined, { timeout: 8000 })).length).toBeGreaterThan(1);
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: /Close/ })); });
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^Project: / })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Share or sync|Share and sync/ })); });
    dlg = screen.getByRole('dialog', { name: /^Share and sync/ });
    expect(within(dlg).getByRole('table')).toBeTruthy();
  }, 15000);
  it('explains what is needed when no cloud is set up', async () => {
    await act(async () => { render(<App />); });
    const dlg = await openShare();
    expect(within(dlg).getByText(/isn’t connected to one yet/)).toBeTruthy();
    fireEvent.click(within(dlg).getByText('Use your own Supabase project'));
    fireEvent.change(within(dlg).getByLabelText('Project URL'), { target: { value: 'https://abc.supabase.co' } });
    fireEvent.change(within(dlg).getByLabelText('Anon or publishable key'), { target: { value: 'sb_secret_nope' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Connect' }));
    expect(within(dlg).getByRole('alert').textContent).toMatch(/secret key/);
  });

  it('saves a project to the cloud, invites a teammate, and comments on a decision', async () => {
    const server = new FakeServer();
    const ana = server.user('ana@x.test');
    setRemote(server.as(ana), ana);
    addDecision({ title: 'Raise contrast', findings: [] });
    await act(async () => { render(<App />); });
    const dlg = await openShare();
    expect(within(dlg).getByText('ana@x.test')).toBeTruthy();
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Save to the cloud and share' })); });
    const cloudId = syncOf(activeProjectId())!.cloudId;
    expect(server.projects.get(cloudId)!.name).toBe('My first project');
    expect([...server.items.values()].map((r) => r.kind)).toContain('decision');
    expect(await within(dlg).findByText('ana@x.test (you)')).toBeTruthy();
    await act(async () => { fireEvent.change(within(dlg).getByLabelText('Invite by email'), { target: { value: 'Ben@X.test' } }); });
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Invite' })); });
    expect(server.invites.map((i) => [i.email, i.role])).toEqual([['ben@x.test', 'editor']]);
    expect(await within(dlg).findByText(/ben@x.test · invited as editor/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Close' }));

    await act(async () => { fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Decisions' })); });
    const view = await screen.findByRole('radiogroup', { name: 'Decisions view' }, { timeout: 8000 });
    await act(async () => { fireEvent.click(within(view).getByRole('radio', { name: 'Decisions' })); });
    await screen.findByText('Raise contrast', undefined, { timeout: 8000 });
    const box = await screen.findByLabelText('Add a comment');
    await act(async () => { fireEvent.change(box, { target: { value: 'Do we have traffic data for this page?' } }); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Comment' })); });
    expect(server.comments.map((c) => [c.target_kind, c.body])).toEqual([['decision', 'Do we have traffic data for this page?']]);
    expect(await screen.findByText('Do we have traffic data for this page?')).toBeTruthy();
    expect(screen.getByText('1 comment')).toBeTruthy();
  }, 20000);
});

describe('published report links', () => {
  it('recognises report links and explains when the cloud is missing', async () => {
    expect(reportToken('#/r/' + 'a'.repeat(64))).toBe('a'.repeat(64));
    expect(reportToken('#/audit/x')).toBeNull();
    expect(reportToken('#/r/<script>')).toBeNull();
    await act(async () => { render(<ReportView token={'a'.repeat(64)} />); });
    expect(screen.getByRole('alert').textContent).toMatch(/isn’t connected/);
  });
});
