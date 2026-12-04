import { describe, it, expect, afterEach } from 'vitest';
import { compareRuns, regressions, isDue, nextDue, runOf, type MonitorRun, type Monitor } from '../src/monitor/model';
import { addMonitor, readMonitors, addRun, deviceId } from '../src/monitor/store';
import { auditPage } from '../src/audit/engine';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

afterEach(() => localStorage.clear());
const run = (o: Partial<MonitorRun> = {}): MonitorRun => ({ at: '2026-12-01T10:00:00Z', overall: 80, scores: { colour: 90, accessibility: 85 }, counts: { critical: 0, major: 1, minor: 2, info: 0 }, issues: [{ id: 'a', severity: 'major', title: 'Old problem', category: 'ux' }], perf: { lcp: 1800, cls: 0.02, tbt: 100 }, ...o });

describe('continuous audit', () => {
  it('flags measured regressions between two runs and lists what was fixed', () => {
    const cur = run({ at: '2026-12-02T10:00:00Z', overall: 70, scores: { colour: 60, accessibility: 84 }, issues: [{ id: 'b', severity: 'critical', title: 'Main button has no name', category: 'accessibility' }, { id: 'c', severity: 'minor', title: 'Small', category: 'ux' }], perf: { lcp: 3000, cls: 0.12, tbt: 150 } });
    const ch = compareRuns(run(), cur, { colour: 'Colour' });
    expect(ch.map((c) => c.text)).toEqual([
      'New critical problem: Main button has no name',
      'Colour fell from 90 to 60',
      'Page score fell from 80 to 70',
      'Largest contentful paint slower: 1.8 s → 3.0 s (narrowest size)',
      'Layout shift up: 0.02 → 0.12',
      'Resolved: Old problem',
    ]);
    expect(regressions(ch)).toHaveLength(5);
    expect(ch[1].severity).toBe('critical'); // 30 points
    // Small movements are not regressions.
    expect(regressions(compareRuns(run(), run({ overall: 77, scores: { colour: 82, accessibility: 85 }, perf: { lcp: 2100, cls: 0.04, tbt: 250 } })))).toEqual([]);
  });
  it('is due after its period, unless paused', () => {
    const mon: Monitor = { id: 'm', url: 'https://x.test', title: 'X', sizes: [], every: 'daily', runner: 'r', createdAt: '', runs: [] };
    expect(isDue(mon)).toBe(true);
    const ran = { ...mon, runs: [run({ at: new Date(Date.now() - 3600_000).toISOString() })] };
    expect(isDue(ran)).toBe(false);
    expect(nextDue(ran)).toBeGreaterThan(Date.now());
    expect(isDue({ ...ran, every: 'daily' }, Date.now() + 24 * 3600_000)).toBe(true);
    expect(isDue({ ...mon, paused: true })).toBe(false);
    // A failed run doesn't push the next one back.
    expect(isDue({ ...ran, runs: [run({ at: new Date(Date.now() - 2 * 86400_000).toISOString() }), run({ at: new Date().toISOString(), error: 'x' })] })).toBe(true);
  });
  it('summarises a capture into a run and keeps the latest 30', async () => {
    const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const cap = await toCapture({ url: 'https://shop.test/', shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
    const r = runOf(cap, auditPage(cap));
    expect(r.issues.length).toBeGreaterThan(5);
    expect(r.captureId).toBe(cap.id);
    const mon = addMonitor({ url: cap.url, title: 'Shop', sizes: ['m390'], every: 'weekly' });
    expect(mon.runner).toBe(deviceId());
    for (let i = 0; i < 35; i++) addRun(mon.id, { ...r, at: new Date(Date.UTC(2026, 0, i + 1)).toISOString() }, i === 34 ? 2 : 0);
    const saved = readMonitors()[0];
    expect(saved.runs).toHaveLength(30);
    expect(saved.unseen).toBe(2);
  });
});
