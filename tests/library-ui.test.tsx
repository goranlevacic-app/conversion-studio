import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup } from '@testing-library/react';

vi.mock('../src/live/capture', () => ({
  saveCapture: vi.fn(async () => 'x'), deleteCapture: vi.fn(async () => undefined), loadCapture: vi.fn(async () => undefined),
}));

import { writeIndex, readIndex, type PageRef } from '../src/audit/pages';
import { writeScreens } from '../src/audit/screens';
import { readTrash } from '../src/audit/library';
import { LibraryWorkspace } from '../src/components/library/LibraryWorkspace';
import { Notices } from '../src/components/ui';

const ref = (id: string, title: string, overall: number | null, at: string): PageRef => ({ captureId: id, url: `https://ex.com/${id}`, title, capturedAt: at, pageType: 'Landing page', overall, devices: 3 });

function setup() {
  render(<><LibraryWorkspace onAnalyze={() => {}} /><Notices /></>);
}

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  writeIndex([ref('a', 'Home', 91, '2026-12-03T10:00:00Z'), ref('b', 'Pricing', 52, '2026-12-02T10:00:00Z'), ref('c', 'Checkout', 70, '2026-12-01T10:00:00Z')]);
  writeScreens([{ id: 's1', name: 'Mobile app', createdAt: '2026-12-04T10:00:00Z', thumb: '', facts: {} as never, answers: {} }]);
});

const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].querySelector('button, span.font-medium')?.textContent);

describe('Analyses library', () => {
  it('lists, searches and filters by score', () => {
    setup();
    expect(screen.getByRole('radio', { name: 'Saved (4)' })).toBeTruthy();
    expect(names()).toEqual(['Mobile app', 'Home', 'Pricing', 'Checkout']);
    fireEvent.change(screen.getByLabelText('Search analyses'), { target: { value: 'pric' } });
    expect(names()).toEqual(['Pricing']);
    fireEvent.change(screen.getByLabelText('Search analyses'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Score'), { target: { value: 'poor' } });
    expect(names()).toEqual(['Pricing']);
  });

  it('renames from the row menu and confirms it', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Home' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
    const dlg = screen.getByRole('dialog', { name: 'Rename analysis' });
    fireEvent.change(within(dlg).getByLabelText('Name'), { target: { value: 'Home, before redesign' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Rename' }));
    expect(readIndex().find((p) => p.captureId === 'a')!.title).toBe('Home, before redesign');
    expect(screen.getByText('Renamed to “Home, before redesign”')).toBeTruthy();
  });

  it('deletes a selection after confirming, and Undo brings it back', () => {
    setup();
    fireEvent.click(screen.getByLabelText('Select Pricing'));
    fireEvent.click(screen.getByLabelText('Select Checkout'));
    const bar = screen.getByRole('toolbar', { name: 'Selected analyses' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Delete…' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete 2 analyses?' });
    expect(dlg.textContent).toMatch(/restore them for 30 days/);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Delete' }));
    expect(readTrash()).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Recently deleted (2)' })).toBeTruthy();
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
    expect(readTrash()).toHaveLength(0);
    expect(readIndex()).toHaveLength(3);
  });

  it('archives, then restores and deletes forever from Recently deleted', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Checkout' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Archive/ }));
    expect(screen.getByRole('radio', { name: 'Archived (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Home' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Recently deleted (1)' }));
    expect(screen.getByText('30 days left')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Home' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete forever…' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete “Home” forever?' });
    expect(dlg.textContent).toMatch(/can’t be undone/);
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Delete forever' })); });
    expect(readTrash()).toHaveLength(0);
    expect(readIndex().map((p) => p.captureId)).not.toContain('a');
  });
});
