// Reading Figma's own clipboard data into the full scene, and rendering it, on real payloads copied from
// figma.com (fixtures: see tests/fixtures/figma-clipboard/NOTICE.md).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeFigmaClipboard } from '../src/live/figmaPaste';
import { readScene, gaps, walk, blobToPath, type FigNode } from '../src/figma/scene';
import { renderScene, toLayerTree, expectedBoxes, cssPaint } from '../src/figma/render';

const fx = (n: string) => readFileSync(`tests/fixtures/figma-clipboard/${n}.clipboard.html`, 'utf8');
const scene = (n: string) => { const c = decodeFigmaClipboard(fx(n)); const g = gaps(); return { roots: readScene({ nodes: c.nodes as never, blobs: c.blobs }, g), gaps: g.list() }; };
const find = (r: FigNode, name: string) => [...walk(r)].find((n) => n.name === name)!;
const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('Figma scene from the clipboard', () => {
  it('reads text with Figma’s own line layout and glyph outlines (em units, y up) in layer coordinates', () => {
    const { roots } = scene('figma-cleared-text-style');
    const t = [...walk(roots[0])].find((n) => n.text)!;
    expect(t.text!.chars).toBe('Day');
    // Inside nested instances whose text style was swapped and then detached: Figma's derived layout says 40px Bold, upper case.
    expect(t.text!.base).toMatchObject({ family: 'Inter', style: 'Bold', size: 40, case: 'UPPER' });
    expect(t.text!.baselines).toEqual([expect.objectContaining({ first: 0, end: 3, lh: 60, y: 44.545 })]);
    const v = nums(t.text!.glyphs![0].d), xs = v.filter((_, i) => i % 2 === 0), ys = v.filter((_, i) => i % 2 === 1);
    // "DAY" at 40px: within the 87.4px line width, cap height (0.727em) above the baseline at y 44.545.
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0); expect(Math.max(...xs)).toBeLessThanOrEqual(87.5);
    expect(Math.min(...ys)).toBeCloseTo(44.545 - 0.727 * 40, 0); expect(Math.max(...ys)).toBeCloseTo(44.545, 0);
  });
  it('reads a vector network into regions with their own fills and winding rules', () => {
    const { roots } = scene('figma-vector-region-fills');
    const v = roots[0];
    expect(v.type).toBe('VECTOR');
    expect(v.paths!.length).toBeGreaterThan(1);
    expect(v.paths!.some((p) => p.fills?.[0]?.c?.[0] === 1)).toBe(true); // the red region
    expect(v.paths!.some((p) => p.fills && p.fills.length === 0)).toBe(true); // a region filled with nothing
    for (const p of v.paths!) { const n = nums(p.d); expect(Math.max(...n)).toBeLessThanOrEqual(300.01); expect(Math.min(...n)).toBeGreaterThanOrEqual(-0.01); }
  });
  it('places group children relative to the group and fills instances from their main component with overrides', () => {
    const g = scene('group-with-r-g-b-rect').roots[0];
    expect(g.type).toBe('GROUP');
    expect(g.children!.map((c) => c.m[2])).toEqual([0, 110, 220]);
    const inst = scene('component-component-set-component-instance-blue-with-overrides').roots.find((r) => r.type === 'INSTANCE')!;
    expect(inst.component).toMatchObject({ name: 'color=blue', props: { color: 'blue' }, set: 'components-set' });
    expect(inst.fills![0]).toMatchObject({ t: 'SOLID', o: 0.5 });
  });
  it('reads a whole document: Auto Layout, instance overrides, vectors, images not in the copy', () => {
    const { roots, gaps: gl } = scene('openpencil-demo');
    expect(roots).toHaveLength(8);
    const all = roots.flatMap((r) => [...walk(r)]);
    expect(all.filter((n) => n.layout).length).toBeGreaterThan(50);
    expect(all.filter((n) => n.type === 'VECTOR' && n.paths?.length).length).toBeGreaterThan(20);
    expect(all.filter((n) => n.text?.glyphs?.length).length).toBeGreaterThan(30);
    expect(all.some((n) => n.text?.chars === 'Press preview')).toBe(true); // a text override on an instance
    expect(gl.map((x) => x.kind)).toContain('Image not included in the copy');
    // Text whose override has no layout data of its own isn't drawn with stale outlines.
    expect(all.filter((n) => n.text?.chars === 'Press preview').every((n) => !n.text!.glyphs)).toBe(true);
  });
  it('renders editable HTML: one element per layer, flexbox for Auto Layout, SVG for vectors, glyphs over live text', () => {
    const r = scene('openpencil-demo').roots[0];
    const out = renderScene(r);
    expect(out.map.length).toBe([...walk(r)].length);
    expect(out.html).toContain('display:flex');
    expect(out.html).toMatch(/<svg data-cs-id="\d+" data-name="[^"]*" data-type="VECTOR"/);
    expect(out.html).toContain('class="cs-g"');
    expect(out.html).toContain('-webkit-text-fill-color:transparent');
    const doc = new DOMParser().parseFromString(out.html, 'text/html');
    expect(doc.querySelectorAll('[data-cs-id]').length).toBe(out.map.length);
    // The audit's layer tree keeps the boxes Figma computed.
    const tree = toLayerTree(r), exp = expectedBoxes(r);
    const hero = find(r, 'Hero');
    const findL = (n: typeof tree, id: string): typeof tree | undefined => (n.id === id ? n : n.children?.map((c) => findL(c, id)).find(Boolean));
    expect(findL(tree, hero.id)!.absoluteBoundingBox).toMatchObject({ x: exp.get(hero.id)!.x, y: exp.get(hero.id)!.y, width: hero.w });
  });
  it('turns gradient transforms into exact CSS', () => {
    // Default Figma linear gradient (left to right): identity transform.
    expect(cssPaint({ t: 'GRADIENT_LINEAR', m: [1, 0, 0, 0, 1, 0], stops: [[0, 1, 0, 0, 1], [1, 0, 0, 1, 1]] }, 200, 100, [])).toBe('linear-gradient(90deg,rgba(255,0,0,1) 0px,rgba(0,0,255,1) 200px)');
    // Top to bottom.
    expect(cssPaint({ t: 'GRADIENT_LINEAR', m: [0, 1, 0, -1, 0, 1], stops: [[0, 1, 0, 0, 1], [1, 0, 0, 1, 1]] }, 200, 100, [])).toBe('linear-gradient(180deg,rgba(255,0,0,1) 0px,rgba(0,0,255,1) 100px)');
    expect(blobToPath(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('M0 0Z');
  });
});

// Regressions found on a real Figma file (a product page with nested component instances).
const G = (l: number) => ({ sessionID: 1, localID: l });
const rec = (l: number, parent: number | null, o: Record<string, unknown>) => ({ guid: G(l), ...(parent !== null ? { parentIndex: { guid: G(parent), position: String.fromCharCode(33 + l) } } : {}), visible: true, opacity: 1, ...o });
const doc = (recs: Record<string, unknown>[]) => readScene({ nodes: [rec(0, null, { type: 'DOCUMENT' }), rec(1, 0, { type: 'CANVAS', name: 'Page' }), ...recs] as never, blobs: [] });
const T = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
describe('Figma scene: layout and component regressions', () => {
  it('hides hidden Auto Layout frames (display:none comes last)', () => {
    const [r] = doc([rec(2, 1, { type: 'FRAME', name: 'Root', size: { x: 100, y: 100 }, transform: T(0, 0) }), rec(3, 2, { type: 'FRAME', name: 'Alt', visible: false, size: { x: 50, y: 20 }, transform: T(0, 0), stackMode: 'HORIZONTAL' })]);
    const style = /data-name="Alt"[^>]*style="([^"]*)"/.exec(renderScene(r).html)![1];
    expect(style.split(';').pop()).toBe('display:none');
  });
  it('reads missing right/bottom padding as 0, an unset counter gap as the gap, and Figma’s auto spacing as space-between', () => {
    const [r] = doc([rec(2, 1, { type: 'FRAME', name: 'Root', size: { x: 300, y: 100 }, transform: T(0, 0), stackMode: 'HORIZONTAL', stackHorizontalPadding: 12, stackVerticalPadding: 16, stackSpacing: 8, stackWrap: 'WRAP', stackCounterSpacing: NaN, stackPrimaryAlignItems: 'SPACE_EVENLY' }),
      rec(3, 2, { type: 'FRAME', name: 'A', size: { x: 50, y: 20 }, transform: T(12, 16) }), rec(4, 2, { type: 'FRAME', name: 'B', size: { x: 50, y: 20 }, transform: T(238, 16) })]);
    expect(r.layout).toMatchObject({ pad: [16, 0, 0, 12], counterGap: 8 });
    const style = /data-name="Root"[^>]*style="([^"]*)"/.exec(renderScene(r).html)![1];
    expect(style).toContain('justify-content:space-between');
    const one = renderScene({ ...r, children: [r.children![0]] }).html;
    expect(/data-name="Root"[^>]*style="([^"]*)"/.exec(one)![1]).toContain('justify-content:center'); // one item: centred
  });
  it('writes negative gaps as margins and rotated or mirrored layers as a CSS matrix without a second translation', () => {
    const [r] = doc([rec(2, 1, { type: 'FRAME', name: 'Root', size: { x: 100, y: 100 }, transform: T(0, 0), stackMode: 'VERTICAL', stackSpacing: -2 }),
      rec(3, 2, { type: 'FRAME', name: 'A', size: { x: 50, y: 20 }, transform: T(0, 0) }), rec(4, 2, { type: 'FRAME', name: 'B', size: { x: 50, y: 20 }, transform: T(0, 18) }),
      rec(5, 1, { type: 'FRAME', name: 'Flip', size: { x: 70, y: 60 }, transform: { m00: -1, m01: 0, m02: 70, m10: 0, m11: 1, m12: 0 } }), rec(6, 5, { type: 'ROUNDED_RECTANGLE', name: 'Img', size: { x: 70, y: 60 }, transform: { m00: -1, m01: 0, m02: 70, m10: 0, m11: 1, m12: 0 } })]);
    const html = renderScene(r).html;
    expect(/data-name="B"[^>]*style="([^"]*)"/.exec(html)![1]).toContain('margin-top:-2px');
    expect(/data-name="A"[^>]*style="([^"]*)"/.exec(html)![1]).not.toContain('margin-top');
    const [f] = doc([rec(5, 1, { type: 'FRAME', name: 'Flip', size: { x: 100, y: 60 }, transform: T(0, 0) }), rec(6, 5, { type: 'ROUNDED_RECTANGLE', name: 'Img', size: { x: 70, y: 60 }, transform: { m00: -1, m01: 0, m02: 70, m10: 0, m11: 1, m12: 0 } })]);
    const st = /data-name="Img"[^>]*style="([^"]*)"/.exec(renderScene(f).html)![1];
    expect(st).toContain('left:70px'); expect(st).toContain('transform:matrix(-1,0,0,1,0,0)');
  });
  it('applies component properties in both value formats, and an outer instance’s overrides over a nested one’s', () => {
    const [r] = doc([
      rec(2, 1, { type: 'FRAME', name: 'Root', size: { x: 200, y: 100 }, transform: T(0, 0) }),
      rec(3, 2, { type: 'INSTANCE', name: 'Btn', size: { x: 100, y: 40 }, transform: T(0, 0), symbolData: { symbolID: G(10), symbolOverrides: [] },
        componentPropAssignments: [{ defID: G(90), value: {}, varValue: { value: { textDataValue: { characters: 'Build-&-Price' } } } }, { defID: G(91), value: {}, varValue: { value: { boolValue: false } } }] }),
      rec(4, 2, { type: 'INSTANCE', name: 'Old', size: { x: 100, y: 40 }, transform: T(0, 50), symbolData: { symbolID: G(10), symbolOverrides: [] }, componentPropAssignments: [{ defID: G(90), value: { textValue: { characters: 'Learn more' } } }] }),
      rec(10, 1, { type: 'SYMBOL', name: 'Button', size: { x: 100, y: 40 }, transform: T(500, 0), componentPropDefs: [{ id: G(90), initialValue: { textValue: { characters: 'Text' } } }, { id: G(91), initialValue: { boolValue: true } }] }),
      rec(11, 10, { type: 'TEXT', name: 'Label', size: { x: 60, y: 20 }, transform: T(10, 10), textData: { characters: 'Text' }, componentPropRefs: [{ defID: G(90), componentPropNodeField: 'TEXT_DATA' }] }),
      rec(12, 10, { type: 'FRAME', name: 'Icon', size: { x: 10, y: 10 }, transform: T(80, 10), componentPropRefs: [{ defID: G(91), componentPropNodeField: 'VISIBLE' }] }),
    ]);
    const [btn, old] = r.children!;
    expect(btn.children!.map((c) => [c.name, c.text?.chars, c.visible])).toEqual([['Label', 'Build-&-Price', undefined], ['Icon', undefined, false]]);
    expect(old.children!.map((c) => [c.text?.chars, c.visible])).toEqual([['Learn more', undefined], [undefined, undefined]]); // default: visible
  });
  it('keeps the size Figma gave a hugging frame with nothing in it, and counts strokes that take space', () => {
    const [r] = doc([rec(2, 1, { type: 'FRAME', name: 'Root', size: { x: 300, y: 459 }, transform: T(0, 0), stackMode: 'HORIZONTAL', stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' }),
      rec(3, 2, { type: 'FRAME', name: 'Gone', visible: false, size: { x: 50, y: 20 }, transform: T(0, 0) })]);
    expect(/data-name="Root"[^>]*style="([^"]*)"/.exec(renderScene(r).html)![1]).toContain('height:459px');
    const [b] = doc([rec(2, 1, { type: 'FRAME', name: 'Box', size: { x: 300, y: 58 }, transform: T(0, 0), stackMode: 'HORIZONTAL', stackHorizontalPadding: 8, stackVerticalPadding: 8, stackPaddingRight: 8, stackPaddingBottom: 8, bordersTakeSpace: true, strokeWeight: 1, strokeAlign: 'INSIDE', strokePaints: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }] })]);
    expect(/data-name="Box"[^>]*style="([^"]*)"/.exec(renderScene(b).html)![1]).toContain('padding:9px 9px 9px 9px');
  });
});
