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
