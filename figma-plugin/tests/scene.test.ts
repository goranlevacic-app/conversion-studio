// The plugin's scene export, against a stand-in for Figma's plugin API, read back by the app's sanitizer
// and renderer.
import { describe, it, expect, beforeAll } from 'vitest';
import { sceneOf } from '../src/scene';
import { sanitizeScene } from '../../src/figma/sanitize';
import { renderScene } from '../../src/figma/render';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const tr = (x: number, y: number) => [[1, 0, x], [0, 1, y]];
beforeAll(() => {
  (globalThis as Record<string, unknown>).figma = {
    mixed: Symbol('mixed'),
    getImageByHash: (h: string) => (h === 'abc' ? { getBytesAsync: async () => PNG } : null),
    base64Encode: (b: Uint8Array) => Buffer.from(b).toString('base64'),
  };
});
const base = (o: Record<string, unknown>) => ({ visible: true, opacity: 1, blendMode: 'PASS_THROUGH', effects: [], strokes: [], ...o });

describe('plugin scene export', () => {
  it('exports transforms relative to the tree parent (groups included), Auto Layout, images, outlines and text', async () => {
    const text = base({ id: '1:5', name: 'Label', type: 'TEXT', absoluteTransform: tr(140, 220), width: 80, height: 20, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, visible: true }], characters: 'Buy now', textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER', textAutoResize: 'WIDTH_AND_HEIGHT', paragraphSpacing: 0, paragraphIndent: 0, hasMissingFont: false, fillGeometry: [{ data: 'M0 0L1 0L1 1Z', windingRule: 'NONZERO' }], layoutGrow: 0, layoutAlign: 'INHERIT', layoutPositioning: 'AUTO', constraints: { horizontal: 'MIN', vertical: 'MIN' },
      getStyledTextSegments: () => [{ start: 0, end: 7, fontName: { family: 'Inter', style: 'Semi Bold' }, fontSize: 16, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, visible: true }], letterSpacing: { value: 0, unit: 'PERCENT' }, lineHeight: { unit: 'AUTO' }, textDecoration: 'NONE', textCase: 'ORIGINAL', hyperlink: null }] });
    const button = base({ id: '1:4', name: 'Button', type: 'FRAME', absoluteTransform: tr(120, 210), width: 120, height: 40, fills: [{ type: 'SOLID', color: { r: 0.3, g: 0.2, b: 0.9 }, visible: true }], cornerRadius: 8, clipsContent: true, layoutMode: 'HORIZONTAL', itemSpacing: 8, paddingTop: 10, paddingRight: 20, paddingBottom: 10, paddingLeft: 20, primaryAxisAlignItems: 'CENTER', counterAxisAlignItems: 'CENTER', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO', layoutWrap: 'NO_WRAP', constraints: { horizontal: 'MIN', vertical: 'MIN' }, children: [text] });
    const icon = base({ id: '1:7', name: 'Icon', type: 'VECTOR', absoluteTransform: tr(30, 40), width: 24, height: 24, fills: [], strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, visible: true }], strokeWeight: 2, strokeAlign: 'CENTER', dashPattern: [], fillGeometry: [], strokeGeometry: [{ data: 'M0 0L24 24L22 24Z', windingRule: 'NONZERO' }], constraints: { horizontal: 'MIN', vertical: 'MIN' } });
    const group = base({ id: '1:6', name: 'Group', type: 'GROUP', absoluteTransform: tr(30, 40), width: 24, height: 24, children: [icon] });
    const hero = base({ id: '1:3', name: 'Hero', type: 'RECTANGLE', absoluteTransform: tr(0, 0), width: 390, height: 200, fills: [{ type: 'IMAGE', imageHash: 'abc', scaleMode: 'FILL', visible: true }], cornerRadius: 0, constraints: { horizontal: 'STRETCH', vertical: 'MIN' } });
    const frame = base({ id: '1:2', name: 'Pricing / Mobile', type: 'FRAME', absoluteTransform: tr(1000, 500), width: 390, height: 844, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, visible: true }], clipsContent: true, layoutMode: 'NONE', children: [] as unknown[] });
    // Children's absolute transforms are in page space.
    for (const n of [hero, group, button]) (n.absoluteTransform as number[][])[0][2] += 1000, (n.absoluteTransform as number[][])[1][2] += 500;
    (icon.absoluteTransform as number[][])[0][2] += 1000; (icon.absoluteTransform as number[][])[1][2] += 500;
    (text.absoluteTransform as number[][])[0][2] += 1000; (text.absoluteTransform as number[][])[1][2] += 500;
    frame.children = [hero, group, button];
    const notes = new Set<string>();
    const s = await sceneOf(frame as unknown as SceneNode, [1, 0, 0, 0, 1, 0], { images: new Map(), notes, budget: { n: 1000 } }, true);
    const n = sanitizeScene(JSON.parse(JSON.stringify(s)), { n: 1000 })!;
    expect(n.m).toEqual([1, 0, 0, 0, 1, 0]);
    const [h, g, b] = n.children!;
    expect(h.fills![0].img!.src).toMatch(/^data:image\/png;base64,/);
    expect(h.constraints).toEqual({ h: 'STRETCH', v: 'MIN' });
    expect(g.m.slice(2, 3).concat(g.m.slice(5))).toEqual([30, 40]);
    expect(g.children![0].m).toEqual([1, 0, 0, 0, 1, 0]); // relative to the group, not the frame
    expect(g.children![0].strokeOutline).toBe('M0 0L24 24L22 24Z');
    expect(b.layout).toMatchObject({ mode: 'HORIZONTAL', gap: 8, pad: [10, 20, 10, 20], primarySizing: 'RESIZE_TO_FIT' });
    const t = b.children![0];
    expect(t.text).toMatchObject({ chars: 'Buy now', align: 'CENTER', auto: 'WIDTH_AND_HEIGHT', base: { family: 'Inter', weight: 600, size: 16 } });
    expect(t.text!.glyphs![0].d).toBe('M0 0L1 0L1 1Z');
    const html = renderScene(n).html;
    expect(html).toContain('display:flex');
    expect(html).toContain('url(&quot;data:image/png;base64,');
    expect(html).toContain('M0 0L24 24L22 24Z');
    expect(html).toContain('class="cs-g"');
  });
  it('refuses unsafe content from outside', () => {
    const n = sanitizeScene({ id: 'x', name: '<b>', type: 'FRAME', m: [1, 0, 0, 0, 1, 0], w: 10, h: 10, fills: [{ t: 'IMAGE', img: { hash: 'h', mode: 'FILL', src: 'javascript:alert(1)' } }], paths: [{ d: 'M0 0"/><script>', rule: 'nonzero' }], text: { chars: 'a', base: { family: 'X";}</style><script>' }, runs: [] } }, { n: 10 })!;
    expect(n.fills![0].img!.src).toBeUndefined();
    expect(n.paths![0].d).toBe('');
    const html = renderScene({ ...n, paths: undefined, type: 'TEXT' }).html;
    expect(html).not.toMatch(/<script/);
    expect(html.split('</style>')).toHaveLength(2); // only the page's own style element closes
  });
});
