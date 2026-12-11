// From Figma's layers to audit pages: read the scene, fetch what the copy lacks (image bytes, Figma's
// own rendering) when a Figma token is set, render, check the render against Figma's geometry and
// rendering, and keep a report of everything that differs. Nothing in the design is changed.
import { FIGMA_EXPORT_KIND, type ExportFrame, type FigmaExport } from '../live/figmaImport';
import { drawLayers } from '../live/figmaPaste';
import { gaps, missingImages, readScene, walk, type FigNode, type Source } from './scene';
import { toLayerTree } from './render';
import { checkScene, comparePixels, rasterize, type ImportReport } from './validate';
import { asDataUrl, figmaToken, imageFillUrls, renderNodes } from './api';

export interface ImportOpts { source: ImportReport['source']; fileKey: string | null; fileName: string; onProgress?: (m: string) => void;
  /** Figma's own renderings by frame id (plugin), base64 PNG at scale `refScale`. */
  references?: Record<string, string>; refScale?: number;
  /** Without a browser to render in (tests): draws the screenshot with this and skips the checks. */
  draw?: (root: FigNode) => Promise<string> }

const MAX = 24;
/** Fills `img.src` for image paints from a hash → URL map. */
function placeImages(roots: FigNode[], urls: Record<string, string>) {
  for (const r of roots) for (const n of walk(r)) for (const p of [...(n.fills ?? []), ...(n.strokes ?? [])]) if (p.img && !p.img.src && urls[p.img.hash]) p.img.src = urls[p.img.hash];
}

export async function importScene(src: Source, o: ImportOpts): Promise<FigmaExport> {
  const g = gaps();
  const roots = readScene(src, g).slice(0, MAX + 1);
  if (!roots.length) throw new Error('The Figma selection has no visible frames or layers.');
  const frames = roots.slice(0, MAX);
  const token = figmaToken();
  const apiNotes: string[] = [];
  // Image bytes the copy doesn't carry: Figma's API serves them by hash (with the user's token).
  const missing = missingImages(frames);
  if (missing.length && token && o.fileKey) {
    o.onProgress?.(`Fetching ${missing.length} image(s) from Figma…`);
    try {
      const urls = await imageFillUrls(o.fileKey, token);
      const data: Record<string, string> = {};
      await Promise.all(missing.filter((h) => urls[h]).map(async (h) => { data[h] = (await asDataUrl(urls[h])) ?? urls[h]; }));
      placeImages(frames, data);
      if (Object.values(data).some((u) => !u.startsWith('data:'))) apiNotes.push('Some images are linked from Figma rather than stored (their links expire after a while), and are missing from the audit’s screenshot');
    } catch (e) { apiNotes.push(`Images couldn’t be fetched from Figma: ${(e as Error).message}`); }
  }
  // Figma's rendering of each pasted frame, to compare with.
  let refs: Record<string, string | null> = {};
  if (o.references) refs = Object.fromEntries(Object.entries(o.references).map(([k, v]) => [k, `data:image/png;base64,${v}`]));
  else if (token && o.fileKey) {
    o.onProgress?.('Asking Figma to render the frames for comparison…');
    try { const r = await renderNodes(o.fileKey, frames.map((f) => f.id.split('@')[0]), token); for (const [id, url] of Object.entries(r)) refs[id] = url ? (await asDataUrl(url)) ?? url : null; }
    catch (e) { apiNotes.push(`Figma’s rendering couldn’t be fetched: ${(e as Error).message}`); }
  }
  const base = g.list();
  const out: ExportFrame[] = [];
  for (const [i, root] of frames.entries()) {
    o.onProgress?.(`Rendering and checking “${root.name}” (${i + 1} of ${frames.length})…`);
    if (o.draw) { const { renderScene } = await import('./render'); const r = renderScene(root); out.push({ id: root.id, name: root.name, width: Math.round(root.w), height: Math.round(root.h), scale: 1, image: await o.draw(root), tree: { ...toLayerTree(root), absoluteBoundingBox: { x: 0, y: 0, width: root.w, height: root.h } }, scene: root, report: { source: o.source, layers: [...walk(root)].length, fonts: [], text: { glyphs: 0, live: 0 }, images: { used: 0, missing: missingImages([root]).length }, gaps: [...base, ...r.notes.map((k) => ({ kind: k, layers: [] }))], pinned: [], offsets: [], geometry: { checked: 0, within: 0 }, checkedAt: new Date().toISOString() } }); continue; }
    const { rendered, report } = await checkScene(root, { source: o.source, gaps: [...base.filter((x) => x.layers.some((l) => [...walk(root)].some((n) => n.name === l)) || !x.layers.length), ...apiNotes.map((k) => ({ kind: k, layers: [] }))] });
    let image: string;
    try { image = await rasterize(rendered); } catch { image = await drawLayers(toLayerTree(root)); report.gaps.push({ kind: 'The audit’s screenshot was drawn from the layers (this browser couldn’t snapshot the render)', layers: [] }); }
    const ref = refs[root.id];
    if (ref) {
      const from = o.references ? 'plugin' as const : 'api' as const;
      try { const c = await comparePixels(image, ref, rendered.width, rendered.height); report.reference = { from, match: c.match, width: rendered.width, height: rendered.height, diff: c.diff }; }
      catch { report.reference = { from, error: 'Figma’s rendering couldn’t be read by this page for a pixel comparison; it is shown beside the canvas instead.' }; }
    }
    out.push({ id: root.id, name: root.name, width: Math.round(root.w), height: Math.round(root.h), scale: 1, image, tree: { ...toLayerTree(root), absoluteBoundingBox: { x: 0, y: 0, width: root.w, height: root.h } }, scene: root, report, ...(ref ? { reference: ref } : {}) });
  }
  const fonts = [...new Set(out.flatMap((f) => f.report!.fonts.filter((x) => !x.available).map((x) => x.family)))];
  return { kind: FIGMA_EXPORT_KIND, v: 1, file: { name: o.fileName, key: o.fileKey }, page: '', exportedAt: new Date().toISOString(), frames: out, missingFonts: fonts, skipped: roots.length > MAX ? [`More than ${MAX} layers were copied; the first ${MAX} were imported`] : [], nodeLimitHit: false, group: true, via: o.source === 'plugin' ? 'plugin' : 'paste' };
}

/** A plugin frame with its scene: rendered here and checked against Figma's own rendering (the frame image). */
export async function checkPluginFrame(f: ExportFrame): Promise<Pick<ExportFrame, 'report'>> {
  if (!f.scene) return {};
  const { rendered, report } = await checkScene(f.scene, { source: 'plugin', gaps: [] });
  try {
    const ours = await rasterize(rendered);
    const c = await comparePixels(ours, `data:image/png;base64,${f.image}`, rendered.width, rendered.height);
    report.reference = { from: 'plugin', match: c.match, width: rendered.width, height: rendered.height, diff: c.diff };
  } catch { report.reference = { from: 'plugin', error: 'The canvas rendering couldn’t be compared with Figma’s in this browser.' }; }
  return { report };
}
