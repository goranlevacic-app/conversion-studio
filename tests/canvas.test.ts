import { describe, it, expect, beforeEach } from 'vitest';
import { apply, undo, redo, canUndo, canRedo, effective, changeList, canvasCss, toEdits, handoffCss, live, emptyDoc, loadDoc, saveDoc, saveVersion, restoreVersion, type Op } from '../src/canvas/model';
import { roleOf, checksFor, findingsOn, layerLabel, lineStats, toHex, type Measures } from '../src/canvas/measure';
import { prepareHtml, layersToSnapshot } from '../src/canvas/snapshot';
import { figmaEdits } from '../src/canvas/figma';
import { snapshotOf } from '../src/live/capture';
import type { Issue } from '../src/audit/engine';
import type { LayerNode } from '../src/live/capture';

const style = (el: string, prop: string, value: string, before: string): Op => ({ el, kind: 'style', prop, value, before });
const map = ['html', 'html > body:nth-of-type(1)', '#cta', 'html > body:nth-of-type(1) > p:nth-of-type(1)'];

describe('canvas change model', () => {
  it('undo and redo move a cursor; a new edit drops the redo tail', () => {
    let d = apply(emptyDoc(), [style('2', 'color', 'red', 'blue')]);
    d = apply(d, [style('3', 'font-size', '18px', '16px')]);
    expect(live(d)).toHaveLength(2);
    d = undo(d); expect(live(d)).toHaveLength(1); expect(canRedo(d)).toBe(true);
    d = redo(d); expect(live(d)).toHaveLength(2);
    d = undo(undo(d)); expect(canUndo(d)).toBe(false);
    d = apply(d, [style('2', 'padding-top', '8px', '4px')]);
    expect(d.ops).toHaveLength(1); expect(canRedo(d)).toBe(false);
  });
  it('one action is one undo step, however many operations it made', () => {
    let d = apply(emptyDoc(), [style('2', 'color', 'red', 'blue')]);
    d = apply(d, [style('2', 'position', 'relative', 'static'), style('2', 'left', '1px', 'auto')]);
    d = undo(d); expect(live(d).map((o) => (o.kind === 'style' ? o.prop : o.kind))).toEqual(['color']);
    d = redo(d); expect(live(d)).toHaveLength(3);
  });
  it('typing into one field keeps a single operation with the first before value', () => {
    let d = apply(emptyDoc(), [style('2', 'font-size', '1px', '16px')]);
    d = apply(d, [style('2', 'font-size', '18px', '1px')]);
    expect(d.ops).toEqual([{ ...style('2', 'font-size', '18px', '16px'), step: 1 }]);
    d = apply(d, [style('2', 'font-size', '16px', '18px')]);
    expect(d.ops).toHaveLength(0);
  });
  it('the change list keeps first before and last after, and leaves out changes put back', () => {
    const ops: Op[] = [style('2', 'color', 'red', 'blue'), style('3', 'color', 'green', 'black'), style('2', 'color', 'navy', 'red'), style('3', 'color', 'black', 'green'), { el: '3', kind: 'hide' }];
    const rows = changeList(ops, map);
    expect(rows).toEqual([
      { el: '2', selector: '#cta', prop: 'color', before: 'blue', after: 'navy' },
      { el: '3', selector: map[3], prop: 'visibility', before: 'shown', after: 'hidden' },
    ]);
  });
  it('derives canvas CSS, live-page edits and hand-off CSS from the same operations', () => {
    const ops: Op[] = [style('2', 'min-height', '44px', '30px'), { el: '3', kind: 'text', value: 'New copy', before: 'Old' }, { el: '3', kind: 'duplicate' }];
    const eff = effective(ops);
    expect(canvasCss(eff)).toBe('[data-cs-id="2"] { min-height: 44px !important; }');
    expect(toEdits(ops, map)).toEqual([{ sel: '#cta', styles: { 'min-height': '44px' } }, { sel: map[3], styles: {}, text: 'New copy', duplicate: true }]);
    const css = handoffCss(ops, map, 'https://x.test/');
    expect(css).toContain('#cta {\n  min-height: 44px !important;\n}');
    expect(css).toContain('text changed to “New copy”');
    expect(css).toContain('duplicated on the canvas');
  });
  it('elements without a selector are left out of live edits', () => {
    expect(toEdits([style('99', 'color', 'red', 'blue')], map)).toEqual([]);
  });
});

describe('canvas storage and versions', () => {
  beforeEach(() => localStorage.clear());
  it('survives a reload and drops malformed operations', () => {
    const d = apply(emptyDoc(), [style('2', 'color', 'red', 'blue')]);
    saveDoc('cap-1', saveVersion(d, 'Bigger button'));
    const raw = JSON.parse(localStorage.getItem('conversion-studio/canvas/v1')!);
    raw['cap-1'].ops.push({ el: 2, kind: 'style' }, { el: '2', kind: 'run-script' });
    localStorage.setItem('conversion-studio/canvas/v1', JSON.stringify(raw));
    const back = loadDoc('cap-1');
    expect(back.ops.map(({ step: _s, ...o }) => o)).toEqual([style('2', 'color', 'red', 'blue')]); expect(back.cursor).toBe(1);
    expect(back.versions.map((v) => v.name)).toEqual(['Bigger button']);
    expect(loadDoc('other').ops).toEqual([]);
  });
  it('restoring a version replaces the operations; an empty doc is removed from storage', () => {
    let d = apply(emptyDoc(), [style('2', 'color', 'red', 'blue')]);
    d = saveVersion(d, 'A');
    d = apply(d, [style('3', 'color', 'green', 'black')]);
    d = restoreVersion(d, d.versions[0]);
    expect(live(d).map(({ step: _s, ...o }) => o)).toEqual([style('2', 'color', 'red', 'blue')]);
    saveDoc('cap-2', emptyDoc());
    expect(localStorage.getItem('conversion-studio/canvas/v1')).toBe('{}');
  });
});

describe('snapshots', () => {
  it('cleans anything that could run or navigate and adds the edit style element', () => {
    const html = prepareHtml('<html><head><meta http-equiv="refresh" content="0;url=https://evil.test"><script>alert(1)</script></head><body><a data-cs-id="1" href="javascript:alert(1)" onclick="x()">Hi</a><iframe data-cs-id="2" width="200" height="100" src="https://x.test"></iframe><noscript>n</noscript></body></html>');
    expect(html).not.toMatch(/<script|onclick|javascript:|http-equiv|<iframe|<noscript/);
    expect(html).toContain('id="cs-canvas-edits"');
    expect(html).toContain('data-cs-id="2"');
  });
  it('accepts the extension’s snapshot shape and reports its errors', () => {
    expect(snapshotOf({ html: '<html></html>', map: ['html', 7] }, 1440)).toMatchObject({ html: '<html></html>', map: ['html', ''], width: 1440 });
    expect(snapshotOf({ error: 'too large' }, 1440)).toEqual({ error: 'too large' });
    expect(snapshotOf(null, 1440)).toBeUndefined();
  });
  it('rebuilds a Figma frame as positioned boxes, children relative to their parent', () => {
    const root: LayerNode = { id: '1:1', name: 'Paywall', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 844 }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], children: [
      { id: '1:2', name: 'Card', type: 'FRAME', absoluteBoundingBox: { x: 20, y: 100, width: 350, height: 200 }, cornerRadius: 12, children: [
        { id: '1:3', name: 'Title', type: 'TEXT', characters: 'Go <Pro>', style: { fontSize: 24, fontWeight: 700 }, absoluteBoundingBox: { x: 36, y: 116, width: 200, height: 30 }, fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }] },
      ] },
      { id: '1:4', name: 'Hidden', type: 'FRAME', visible: false, absoluteBoundingBox: { x: 0, y: 0, width: 10, height: 10 } },
    ] };
    const s = layersToSnapshot(root);
    expect(s.map).toEqual(['1:1', '1:2', '1:3']);
    expect(s.width).toBe(390);
    expect(s.html).toContain('left:16px;top:16px');
    expect(s.html).toContain('Go &lt;Pro&gt;');
    expect(s.html).toContain('border-radius:12px');
  });
});

describe('component measurements', () => {
  const el = (h: string) => { document.body.innerHTML = h; return document.body.firstElementChild!; };
  it('names roles from tags and ARIA', () => {
    expect(roleOf(el('<a href="/x">Go</a>'))).toBe('link');
    expect(roleOf(el('<div role="button">Go</div>'))).toBe('button');
    expect(roleOf(el('<input type="submit">'))).toBe('button');
    expect(roleOf(el('<input type="email">'))).toBe('field');
    expect(roleOf(el('<h2>Plans</h2>'))).toBe('heading');
    expect(roleOf(el('<div>Some words</div>'))).toBe('text');
    expect(roleOf(el('<section><div></div></section>'))).toBe('section');
    expect(layerLabel(el('<button id="buy" class="btn primary">Buy now</button>'))).toBe('button#buy “Buy now”');
    expect(layerLabel(el('<div class="card big"><span>x</span></div>'))).toBe('div.card');
  });
  const base: Measures = { role: 'button', name: 'Buy', tag: 'button', box: { x: 0, y: 0, w: 120, h: 32 }, font: { size: 14, weight: 600, lineHeight: null, family: 'Inter' }, color: 'rgb(255,255,255)', bg: 'rgb(37,99,235)', contrast: 5.2, large: false, padding: '', margin: '', radius: '', shadow: '', display: '', gap: '', lines: null };
  it('checks a button against WCAG thresholds and the touch guideline on phones only', () => {
    const c = checksFor(base, { mobile: true, bodySize: 16 });
    expect(c.find((x) => x.id === 'contrast')).toMatchObject({ pass: true, kind: 'standard' });
    expect(c.find((x) => x.id === 'target-min')).toMatchObject({ pass: true });
    expect(c.find((x) => x.id === 'target-touch')).toMatchObject({ pass: false, kind: 'guideline' });
    expect(checksFor(base, { mobile: false, bodySize: 16 }).some((x) => x.id === 'target-touch')).toBe(false);
    expect(checksFor({ ...base, box: { x: 0, y: 0, w: 20, h: 20 }, contrast: 2.1 }, { mobile: false, bodySize: 16 }).filter((x) => x.pass === false).map((x) => x.id)).toEqual(['contrast', 'target-min']);
  });
  it('large text needs 3:1; unknown backgrounds are not guessed', () => {
    expect(checksFor({ ...base, role: 'heading', contrast: 3.4, large: true, font: { ...base.font, size: 28 } }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'contrast')!.pass).toBe(true);
    expect(checksFor({ ...base, contrast: null, bgNote: 'An image is behind it' }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'contrast')).toMatchObject({ pass: null, value: 'Not measurable' });
  });
  it('line length uses a borderline band rather than a hard line', () => {
    const t = (perLine: number) => checksFor({ ...base, role: 'text', lines: { lines: 4, perLine }, font: { ...base.font, lineHeight: 1.5 } }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'measure')!.pass;
    expect([t(60), t(82), t(110), t(20)]).toEqual([true, null, false, false]);
  });
  it('fields without labels and images without alt fail', () => {
    expect(checksFor({ ...base, role: 'field', label: false }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'label')!.pass).toBe(false);
    expect(checksFor({ ...base, role: 'image', alt: null, contrast: null }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'alt')!.pass).toBe(false);
    expect(checksFor({ ...base, role: 'image', alt: '', contrast: null }, { mobile: false, bodySize: 16 }).find((x) => x.id === 'alt')!.pass).toBe(true);
  });
  it('findings on an element: contained, containing, or mostly overlapping boxes at the same size', () => {
    const issue = (id: string, b: { x: number; y: number; w: number; h: number }) => ({ id, boxes: { d1440: [b] } }) as unknown as Issue;
    const issues = [issue('in', { x: 10, y: 10, w: 20, h: 10 }), issue('around', { x: 0, y: 0, w: 500, h: 500 }), issue('edge', { x: 95, y: 0, w: 100, h: 40 }), issue('far', { x: 900, y: 900, w: 10, h: 10 })];
    expect(findingsOn({ x: 0, y: 0, w: 100, h: 40 }, issues, 'd1440').map((i) => i.id)).toEqual(['in', 'around']);
    expect(findingsOn({ x: 0, y: 0, w: 100, h: 40 }, issues, 'm390')).toEqual([]);
  });
  it('line stats need enough text; colours convert to hex', () => {
    expect(lineStats(el('<p>short</p>'), document)).toBeNull();
    expect(toHex('rgb(37, 99, 235)')).toBe('#2563eb');
    expect(toHex('rgba(0, 0, 0, 0.5)')).toBe('#000000');
    expect(toHex('transparent')).toBeNull();
  });
});

describe('canvas edits back to Figma', () => {
  const root: LayerNode = { id: '1:1', name: 'Frame', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 800 }, children: [
    { id: '1:2', name: 'Title', type: 'TEXT', characters: 'Hi', absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 20 } },
    { id: '1:3', name: 'Stack', type: 'FRAME', layout: { mode: 'VERTICAL', gap: 6, padding: [8, 8, 8, 8] }, absoluteBoundingBox: { x: 0, y: 40, width: 390, height: 200 } },
  ] };
  const fmap = ['1:1', '1:2', '1:3'];
  it('turns supported changes into plugin fixes and the rest into notes', () => {
    const ops: Op[] = [style('1', 'color', 'rgb(17, 24, 39)', 'rgb(150, 150, 150)'), style('1', 'font-size', '18px', '14px'), style('2', 'gap', '8px', '6px'), style('2', 'padding-top', '16px', '8px'), style('2', 'border-radius', '8px', '0px'), { el: '1', kind: 'text', value: 'Hello', before: 'Hi' }];
    const { fixes, notes } = figmaEdits(ops, fmap, root);
    expect(fixes.map((f) => f.op)).toEqual(['textColor', 'fontSize', 'spacing']);
    expect(fixes[0]).toMatchObject({ nodeId: '1:2', value: { r: 0.0667, g: 0.0941, b: 0.1529 } });
    expect(fixes[2]).toMatchObject({ nodeId: '1:3', value: { gap: 8, padding: [16, 8, 8, 8] } });
    expect(notes).toEqual(['**Stack**: border-radius 0px → 8px', '**Title**: text “Hi” → “Hello”']);
  });
});
