import { describe, it, expect } from 'vitest';
import { contrastFix, ratio, nearestPx, fixFor } from '../src/canvas/fixes';
import { combineVersions, addIteration, emptyDoc, type Op } from '../src/canvas/model';
import type { Measures } from '../src/canvas/measure';
import { parseColor } from '../src/live/analyze';

const rgb = (c: string) => { const p = parseColor(c)!; return [p.r, p.g, p.b] as [number, number, number]; };
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

describe('one-click fixes', () => {
  it('finds the closest colour of the same hue that reaches the ratio', () => {
    const v = contrastFix('rgb(158, 163, 173)', 'rgb(255, 255, 255)', 4.5)!;
    expect(ratio(hexRgb(v), rgb('rgb(255,255,255)'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hexRgb(v), rgb('rgb(255,255,255)'))).toBeLessThan(4.8);
    // On a dark background it goes lighter.
    const w = contrastFix('rgb(60, 60, 200)', 'rgb(10, 10, 20)', 4.5)!;
    expect(ratio(hexRgb(w), [10, 10, 20])).toBeGreaterThanOrEqual(4.5);
    expect(hexRgb(w)[2]).toBeGreaterThan(hexRgb(w)[0]);
    // A mid-grey background can't reach 7:1 with a lighter colour; a darker one is tried instead.
    expect(contrastFix('rgb(120,120,120)', 'rgb(128,128,128)', 21)).toBeNull();
  });
  it('snaps sizes to values the page already uses', () => {
    expect(nearestPx(16, [['14px', 9], ['18px', 4], ['24px', 2]], true)).toBe('18px');
    expect(nearestPx(16, [['15px', 9], ['17px', 4]])).toBe('15px');
    expect(nearestPx(16)).toBe('16px');
  });
  const m: Measures = { role: 'button', name: 'Buy', tag: 'a', box: { x: 0, y: 0, w: 80, h: 20 }, font: { size: 13, weight: 400, lineHeight: 1.1, family: 'Inter' }, color: 'rgb(150,150,150)', bg: 'rgb(255,255,255)', contrast: 2.9, large: false, padding: '', margin: '', radius: '', shadow: '', display: 'inline', gap: '', lines: { lines: 4, perLine: 95 } };
  const chk = (id: string) => ({ id, label: id, value: '', pass: false, kind: 'standard' as const, basis: '' });
  it('gives a CSS fix for measured checks and says when only markup can fix it', () => {
    expect(fixFor(chk('target-touch'), m, { bodySize: 16 })).toMatchObject({ styles: { 'min-height': '44px', 'min-width': '44px', display: 'inline-flex' } });
    expect(fixFor(chk('measure'), m, { bodySize: 16 })).toMatchObject({ styles: { 'max-width': '66ch' } });
    expect(fixFor(chk('leading'), m, { bodySize: 16 })).toMatchObject({ styles: { 'line-height': '1.5' } });
    expect(fixFor(chk('contrast'), m, { bodySize: 16 })).toMatchObject({ styles: { color: expect.stringMatching(/^#/) } });
    expect(fixFor(chk('contrast'), { ...m, bg: null }, { bodySize: 16 })).toMatchObject({ none: expect.stringMatching(/image or gradient/) });
    expect(fixFor(chk('label'), m, { bodySize: 16 })).toMatchObject({ none: expect.stringMatching(/markup/) });
  });
});

describe('versions and iterations', () => {
  const s = (el: string, prop: string, value: string): Op => ({ el, kind: 'style', prop, value, before: 'x' });
  it('combines versions in order, the later winning, and counts the conflicts', () => {
    const a = { name: 'A', at: '', ops: [s('1', 'color', 'red'), s('2', 'font-size', '18px')] };
    const b = { name: 'B', at: '', ops: [s('1', 'color', 'blue'), s('3', 'padding-top', '8px')] };
    const c = { name: 'C', at: '', ops: [s('2', 'font-size', '18px')] };
    const r = combineVersions([a, b, c]);
    expect(r.conflicts).toBe(1);
    expect(r.ops).toHaveLength(5);
    expect(r.ops.every((o) => o.step === 1)).toBe(true);
  });
  it('keeps the last 50 measured iterations', () => {
    let d = emptyDoc();
    for (let i = 0; i < 55; i++) d = addIteration(d, { at: String(i), label: `v${i}`, captureId: `c${i}`, changes: i, overall: 70, dims: {}, issues: 3, critical: 0 });
    expect(d.iterations).toHaveLength(50);
    expect(d.iterations![0].label).toBe('v5');
  });
});
