// Real clipboard payloads copied from Figma (from the Grida project's fixtures, Apache-2.0:
// github.com/gridaco/grida/tree/main/fixtures/test-fig/clipboard).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { decodeFigmaClipboard, clipboardToLayers, isFigmaClipboard, pasteToExport } from '../src/live/figmaPaste';
import { exportToCaptures } from '../src/live/figmaImport';

const fx = (n: string) => fs.readFileSync(path.join(__dirname, 'fixtures/figma-clipboard', `${n}.clipboard.html`), 'utf8');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('Figma clipboard', () => {
  it('recognises and decodes a real Figma selection with the schema it carries', () => {
    const html = fx('frame-with-r-g-b-rect');
    expect(isFigmaClipboard(html)).toBe(true);
    expect(isFigmaClipboard('<p>hello</p>')).toBe(false);
    const c = decodeFigmaClipboard(html);
    expect(c.fileKey).toBe('BrJ3xTkG13Gbf5z1dSfAMY');
    expect(c.version).toBeGreaterThan(50);
    expect(c.nodes.some((n) => n.type === 'FRAME')).toBe(true);
  });
  it('rebuilds the frame and its children in order, positioned from the frame’s corner', () => {
    const [f] = clipboardToLayers(decodeFigmaClipboard(fx('frame-with-r-g-b-rect')));
    expect(f).toMatchObject({ name: 'frame', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 100 } });
    expect(f.children!.map((c) => [c.name, c.type, c.absoluteBoundingBox.x, c.fills![0].color])).toEqual([
      ['red', 'RECTANGLE', 0, { r: 1, g: 0, b: 0, a: 1 }], ['green', 'RECTANGLE', 110, { r: 0, g: 1, b: 0, a: 1 }], ['blue', 'RECTANGLE', 220, { r: 0, g: 0, b: 1, a: 1 }],
    ]);
  });
  it('keeps strokes, groups and ellipses', () => {
    const [s] = clipboardToLayers(decodeFigmaClipboard(fx('frame-with-stroke')));
    expect(s.strokes?.length ?? s.children?.some((c) => c.strokes?.length)).toBeTruthy();
    const [g] = clipboardToLayers(decodeFigmaClipboard(fx('group-with-r-g-b-rect')));
    expect(g.children).toHaveLength(3);
    const [e] = clipboardToLayers(decodeFigmaClipboard(fx('ellipse-circle-100x100-black')));
    expect(e).toMatchObject({ type: 'ELLIPSE', absoluteBoundingBox: { width: 100, height: 100 } });
  });
  it('fills an instance from its main component, with the variant and its overrides', () => {
    const roots = clipboardToLayers(decodeFigmaClipboard(fx('component-component-set-component-instance-blue-with-overrides')));
    const inst = roots.find((r) => r.type === 'INSTANCE')!;
    expect(inst.component).toMatchObject({ name: 'color=blue', props: { color: 'blue' } });
    expect(inst.fills![0]).toMatchObject({ opacity: 0.5 });
  });
  it('becomes an audit page like a plugin import, marked as pasted', async () => {
    const { export: ex, frames } = await pasteToExport(fx('frame-with-r-g-b-rect'), { draw: async () => PNG });
    expect(frames).toBe(1);
    expect(ex.via).toBe('paste');
    const [cap] = await exportToCaptures(ex);
    expect(cap.mode).toBe('figma');
    expect(cap.figma!.via).toBe('paste');
    expect(cap.url).toMatch(/^https:\/\/www\.figma\.com\/design\/BrJ3xTkG13Gbf5z1dSfAMY\//);
    expect(cap.shots[0].layers!.children).toHaveLength(3);
  });
  it('says plainly when the data isn’t Figma’s or can’t be read', () => {
    expect(() => decodeFigmaClipboard('<span data-buffer="<!--(figma)aGVsbG8gd29ybGQ=(/figma)-->"></span>')).toThrow(/unknown header/);
    expect(() => decodeFigmaClipboard('<p>no</p>')).toThrow(/doesn’t hold a Figma selection/);
  });
});
