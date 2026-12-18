import { describe, it, expect, beforeEach, vi } from 'vitest';

const stored = new Map<string, unknown>();
vi.mock('../src/live/capture', () => ({
  saveCapture: vi.fn(async (c: { id: string }) => { stored.set(c.id, c); return c.id; }),
  deleteCapture: vi.fn(async (id: string) => { stored.delete(id); }),
  loadCapture: vi.fn(async (id: string) => stored.get(id)),
}));

import { readIndex, writeIndex, sessionCaptures, isActive, keepMeta, type PageRef } from '../src/audit/pages';
import { readScreens, writeScreens } from '../src/audit/screens';
import {
  listAnalyses, listDeleted, renameAnalysis, setArchived, duplicateAnalysis, trashAnalyses, restoreAnalyses,
  purgeAnalyses, purgeExpired, queryAnalyses, copyName, pageKeys, readTrash, inTrash, TRASH_DAYS,
} from '../src/audit/library';
import type { ScreenReview } from '../src/audit/screenshot';

const ref = (id: string, extra: Partial<PageRef> = {}): PageRef => ({ captureId: id, url: `https://ex.com/${id}`, title: `Page ${id}`, capturedAt: `2026-12-0${id.length}T10:00:00.000Z`, pageType: 'Landing page', overall: 70, devices: 3, projectId: 'p1', ...extra });
const screen = (id: string, extra: Partial<ScreenReview> = {}): ScreenReview => ({ id, projectId: 'p1', name: `Screen ${id}`, createdAt: '2026-12-05T10:00:00.000Z', thumb: 'data:', facts: {} as ScreenReview['facts'], answers: {}, ...extra });

beforeEach(() => {
  localStorage.clear(); stored.clear(); sessionCaptures.clear();
  writeIndex([ref('a', { overall: 90 }), ref('bb', { overall: 50 }), ref('ccc', { overall: null, source: 'figma' }), ref('x', { projectId: 'p2' })]);
  writeScreens([screen('s1')]);
});

describe('analysis library', () => {
  it('lists page audits, Figma audits and screenshot reviews of one project', () => {
    const l = listAnalyses('p1');
    expect(l.map((a) => a.id).sort()).toEqual(['a', 'bb', 'ccc', 's1']);
    expect(l.find((a) => a.id === 'ccc')!.kind).toBe('figma');
    expect(l.find((a) => a.id === 's1')!.score).toBeNull();
  });

  it('renames, keeps the page title, and a blank name restores it', () => {
    renameAnalysis('a', '  Home   before redesign ');
    let p = readIndex().find((r) => r.captureId === 'a')!;
    expect(p.title).toBe('Home before redesign');
    expect(p.pageTitle).toBe('Page a');
    renameAnalysis('a', '');
    p = readIndex().find((r) => r.captureId === 'a')!;
    expect(p.title).toBe('Page a');
    expect(p.pageTitle).toBeUndefined();
    expect(renameAnalysis('s1', 'Checkout app')).toBe(true);
    expect(readScreens()[0].name).toBe('Checkout app');
    expect(renameAnalysis('nope', 'x')).toBe(false);
  });

  it('keeps a name and archive when the same capture is listed again', () => {
    const old = { ...ref('a'), title: 'Mine', pageTitle: 'Page a', archived: true };
    const fresh = keepMeta(ref('a'), old);
    expect(fresh.title).toBe('Mine');
    expect(fresh.archived).toBe(true);
  });

  it('archives and unarchives; archived analyses are not active', () => {
    expect(setArchived(['a', 's1'], true)).toBe(2);
    expect(isActive(readIndex().find((r) => r.captureId === 'a')!)).toBe(false);
    expect(readScreens()[0].archived).toBe(true);
    expect(setArchived(['a'], true)).toBe(0);
    setArchived(['a', 's1'], false);
    expect(readIndex().find((r) => r.captureId === 'a')!.archived).toBeUndefined();
  });

  it('deletes to Recently deleted, restores in place, and undo leaves nothing behind', () => {
    localStorage.setItem('conversion-studio/intel/context/v1/a', '{"goal":"x"}');
    expect(trashAnalyses(['a', 's1'])).toBe(2);
    expect(listAnalyses('p1').map((x) => x.id)).not.toContain('a');
    expect(listDeleted('p1').map((x) => x.id).sort()).toEqual(['a', 's1']);
    expect(inTrash('a')).toBe(true);
    // Edits stay while it is in Recently deleted.
    expect(localStorage.getItem('conversion-studio/intel/context/v1/a')).not.toBeNull();
    expect(restoreAnalyses(['a', 's1'])).toBe(2);
    expect(readTrash()).toHaveLength(0);
    expect(listAnalyses('p1').map((x) => x.id).sort()).toEqual(['a', 'bb', 'ccc', 's1']);
  });

  it('deletes forever: capture, edits and cached summary', async () => {
    stored.set('a', { id: 'a' });
    localStorage.setItem('conversion-studio/intel/context/v1/a', '{}');
    localStorage.setItem('conversion-studio/intel/intended/v1/a:d1440', '[]');
    localStorage.setItem('conversion-studio/intel/context/v1/ab', 'other page');
    localStorage.setItem('conversion-studio/cloud/pages/v1', JSON.stringify({ a: {}, bb: {} }));
    trashAnalyses(['a']);
    expect(await purgeAnalyses(['a'])).toBe(1);
    expect(stored.has('a')).toBe(false);
    expect(pageKeys('a')).toEqual([]);
    expect(localStorage.getItem('conversion-studio/intel/context/v1/ab')).toBe('other page');
    expect(Object.keys(JSON.parse(localStorage.getItem('conversion-studio/cloud/pages/v1')!))).toEqual(['bb']);
    expect(listDeleted('p1')).toHaveLength(0);
  });

  it('removes what has been deleted for more than 30 days', async () => {
    trashAnalyses(['a'], new Date(Date.now() - (TRASH_DAYS + 1) * 86_400_000).toISOString());
    trashAnalyses(['bb']);
    expect(listDeleted('p1').find((d) => d.id === 'bb')!.daysLeft).toBe(TRASH_DAYS);
    expect(await purgeExpired()).toBe(1);
    expect(listDeleted('p1').map((d) => d.id)).toEqual(['bb']);
  });

  it('duplicates a page audit with its capture and edits, as an active copy', async () => {
    sessionCaptures.set('a', { id: 'a', url: 'https://ex.com/a', title: 'Page a', shots: [{ device: 'd1440' }] } as never);
    localStorage.setItem('conversion-studio/intel/tokens/v1/a', '{"t":1}');
    setArchived(['a'], true);
    const nid = await duplicateAnalysis('a');
    const copy = readIndex().find((r) => r.captureId === nid)!;
    expect(copy.title).toBe('Page a (copy)');
    expect(copy.archived).toBeUndefined();
    expect((stored.get(nid) as { id: string; shots: unknown[] }).shots).toHaveLength(1);
    expect(localStorage.getItem(`conversion-studio/intel/tokens/v1/${nid}`)).toBe('{"t":1}');
    const again = await duplicateAnalysis('a');
    expect(readIndex().find((r) => r.captureId === again)!.title).toBe('Page a (copy 2)');
  });

  it('refuses to duplicate a page whose capture is not in this browser', async () => {
    await expect(duplicateAnalysis('bb')).rejects.toThrow(/isn’t stored/);
  });

  it('duplicates a screenshot review', async () => {
    const nid = await duplicateAnalysis('s1');
    expect(readScreens().find((s) => s.id === nid)!.name).toBe('Screen s1 (copy)');
  });

  it('searches, filters by type and score band, and sorts', () => {
    const l = listAnalyses('p1');
    expect(queryAnalyses(l, { text: 'ex.com/bb' }).map((a) => a.id)).toEqual(['bb']);
    expect(queryAnalyses(l, { kind: 'screen' }).map((a) => a.id)).toEqual(['s1']);
    expect(queryAnalyses(l, { band: 'good' }).map((a) => a.id)).toEqual(['a']);
    expect(queryAnalyses(l, { band: 'none' }).map((a) => a.id).sort()).toEqual(['ccc', 's1']);
    expect(queryAnalyses(l, { sort: 'score-low' }).map((a) => a.id).slice(0, 2)).toEqual(['bb', 'a']);
    expect(queryAnalyses(l, { sort: 'name' })[0].name).toBe('Page a');
  });

  it('names copies without clashing', () => {
    expect(copyName('Home', new Set())).toBe('Home (copy)');
    expect(copyName('Home (copy)', new Set(['Home (copy)']))).toBe('Home (copy 2)');
  });
});
