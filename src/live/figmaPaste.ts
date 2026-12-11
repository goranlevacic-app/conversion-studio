// Pasting from Figma. When you copy a selection in Figma (Ctrl/Cmd+C), the clipboard's HTML carries two
// base64 blocks: (figmeta) with the file key, and (figma) with the selection in Figma's own binary
// format ("fig-kiwi": a short header, then a compressed Kiwi schema and a compressed message). The
// schema travels with the data, so the message is decoded with it rather than with a copy kept here.
// The format is undocumented: a Figma update can change it, and then the plugin is the way in.
// A paste carries no rendered pixels: image fills are only references, so the screenshot for the audit
// is drawn here from the layers and is marked as an approximation.
import { compileSchema, decodeBinarySchema } from 'kiwi-schema';
import { inflateSync } from 'fflate';
import { decompress as zstd } from 'fzstd';
import type { LayerNode } from './capture';
import type { FigmaExport } from './figmaImport';

export interface FigmaClipboard { fileKey: string | null; version: number; nodes: KNode[]; blobs: Uint8Array[]; meta: Record<string, unknown> }
type Guid = { sessionID: number; localID: number };
type Paint = { type: string; color?: { r: number; g: number; b: number; a: number }; opacity?: number; visible?: boolean };
type Num = { value: number; units: string };
/** The fields of Figma's NodeChange this module reads (names as in the clipboard's own schema). */
export interface KNode {
  guid?: Guid; parentIndex?: { guid: Guid; position: string }; type?: string; name?: string; visible?: boolean; opacity?: number;
  size?: { x: number; y: number }; transform?: { m00: number; m01: number; m02: number; m10: number; m11: number; m12: number };
  fillPaints?: Paint[]; strokePaints?: Paint[]; strokeWeight?: number; cornerRadius?: number; effects?: { type: string; visible?: boolean }[];
  textData?: { characters?: string }; fontSize?: number; fontName?: { family: string; style: string }; lineHeight?: Num; letterSpacing?: Num; textAlignHorizontal?: string;
  stackMode?: string; stackSpacing?: number; stackHorizontalPadding?: number; stackVerticalPadding?: number; stackPaddingRight?: number; stackPaddingBottom?: number; stackWrap?: string;
  symbolData?: { symbolID?: Guid; symbolOverrides?: (KNode & { guidPath?: { guids: Guid[] } })[] };
  variantPropSpecs?: { value: string }[];
  prototypeInteractions?: { event?: { interactionType?: string }; actions?: { transitionNodeID?: Guid; navigationType?: string; connectionURL?: string }[] }[];
  internalOnly?: boolean;
}

const B64 = /\((figmeta|figma)\)([A-Za-z0-9+/=\s]+)\(\/\1\)/g;
const bytes = (b64: string) => { const s = atob(b64.replace(/\s+/g, '')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

/** True when clipboard HTML looks like a Figma selection. */
export const isFigmaClipboard = (html: string | null | undefined) => !!html && html.includes('(figma)') && html.includes('(/figma)');

/** Decodes the selection in a Figma clipboard. Throws with a readable message when it can't. */
export function decodeFigmaClipboard(html: string): FigmaClipboard {
  let meta: Record<string, unknown> = {}, data: Uint8Array | null = null;
  for (const m of html.matchAll(B64)) {
    if (m[1] === 'figmeta') { try { meta = JSON.parse(new TextDecoder().decode(bytes(m[2]))); } catch { /* optional */ } }
    else data = bytes(m[2]);
  }
  if (!data) throw new Error('The clipboard doesn’t hold a Figma selection.');
  return decodeKiwi(data, meta);
}

/** Figma's binary container (clipboard data, or canvas.fig inside a .fig file): "fig-…" header, version, then schema and message chunks. */
export function decodeKiwi(data: Uint8Array, meta: Record<string, unknown> = {}): FigmaClipboard {
  const prelude = new TextDecoder().decode(data.slice(0, 8));
  if (!/^fig-/.test(prelude)) throw new Error('The Figma clipboard data has an unknown header; Figma may have changed its format. Use the plugin instead.');
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const version = dv.getUint32(8, true);
  const chunks: Uint8Array[] = [];
  for (let off = 12; off + 4 <= data.length;) { const n = dv.getUint32(off, true); off += 4; chunks.push(data.subarray(off, off + n)); off += n; }
  if (chunks.length < 2) throw new Error('The Figma clipboard data is incomplete.');
  const unpack = (c: Uint8Array) => (c[0] === 0x28 && c[1] === 0xb5 && c[2] === 0x2f && c[3] === 0xfd ? zstd(c) : inflateSync(c));
  let msg: { type?: string; nodeChanges?: KNode[]; blobs?: { bytes: Uint8Array }[]; pasteFileKey?: string };
  try { msg = compileSchema(decodeBinarySchema(unpack(chunks[0]))).decodeMessage(unpack(chunks[1])) as typeof msg; }
  catch (e) { throw new Error(`Couldn’t decode the Figma clipboard (format ${version}): ${(e as Error).message}. Use the plugin instead.`); }
  const key = typeof meta.fileKey === 'string' ? meta.fileKey : msg.pasteFileKey;
  return { fileKey: typeof key === 'string' && /^[\w-]{6,64}$/.test(key) ? key : null, version, nodes: msg.nodeChanges ?? [], blobs: (msg.blobs ?? []).map((b) => b.bytes).filter((b): b is Uint8Array => b instanceof Uint8Array), meta };
}

const gid = (g?: Guid) => (g ? `${g.sessionID}:${g.localID}` : '');
const WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
const weightOf = (style = '') => WEIGHT.find(([r]) => r.test(style))?.[1] ?? 400;
const TYPE: Record<string, string> = { ROUNDED_RECTANGLE: 'RECTANGLE', SYMBOL: 'COMPONENT', REGULAR_POLYGON: 'POLYGON' };
const paints = (p?: Paint[]) => (p ?? []).map((x) => ({ type: x.type, ...(x.visible === false ? { visible: false } : {}), ...(x.opacity !== undefined && x.opacity !== 1 ? { opacity: x.opacity } : {}), ...(x.color ? { color: x.color } : {}) }));

/** The pasted top-level layers (frames, groups, components, elements) as layer trees, positioned from 0,0. */
export function clipboardToLayers(c: FigmaClipboard): LayerNode[] {
  const byId = new Map(c.nodes.filter((n) => n.guid).map((n) => [gid(n.guid), n]));
  const kids = new Map<string, KNode[]>();
  for (const n of c.nodes) { const p = gid(n.parentIndex?.guid); if (p) { const l = kids.get(p) ?? []; l.push(n); kids.set(p, l); } }
  for (const l of kids.values()) l.sort((a, b) => ((a.parentIndex?.position ?? '') < (b.parentIndex?.position ?? '') ? -1 : 1));
  const canvases = c.nodes.filter((n) => n.type === 'CANVAS' && !n.internalOnly);
  const roots = canvases.flatMap((cv) => kids.get(gid(cv.guid)) ?? []);
  const build = (n: KNode, ox: number, oy: number, overrides: Map<string, KNode>, depth: number): LayerNode | null => {
    if (depth > 60) return null;
    const ov = overrides.get(gid(n.guid)); const k: KNode = ov ? { ...n, ...ov } : n;
    const t = k.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
    const x = ox + t.m02, y = oy + t.m12, w = k.size?.x ?? 0, h = k.size?.y ?? 0;
    const type = TYPE[k.type ?? ''] ?? k.type ?? 'FRAME';
    const node: LayerNode = { id: gid(k.guid), name: k.name ?? type, type, absoluteBoundingBox: { x, y, width: w, height: h } };
    if (k.visible === false) node.visible = false;
    if (k.opacity !== undefined && k.opacity < 1) node.opacity = k.opacity;
    if (k.fillPaints?.length) node.fills = paints(k.fillPaints);
    if (k.strokePaints?.length) { node.strokes = paints(k.strokePaints); node.strokeWeight = k.strokeWeight ?? 1; }
    if (k.cornerRadius) node.cornerRadius = k.cornerRadius;
    const fx = (k.effects ?? []).filter((e) => e.visible !== false).map((e) => e.type);
    if (fx.length) node.effects = fx;
    if (type === 'TEXT') {
      const size = k.fontSize ?? 16;
      node.characters = (k.textData?.characters ?? '').slice(0, 4000);
      const lh = k.lineHeight, ls = k.letterSpacing;
      node.style = {
        fontSize: size, fontWeight: weightOf(k.fontName?.style), ...(k.fontName?.family ? { fontFamily: k.fontName.family } : {}),
        ...(lh && lh.units !== 'PERCENT' || (lh && lh.value !== 100) ? { lineHeightPx: lh!.units === 'PIXELS' ? lh!.value : lh!.units === 'PERCENT' ? (lh!.value / 100) * size : lh!.value * size } : {}),
        ...(ls && ls.value ? { letterSpacing: ls.units === 'PERCENT' ? (ls.value / 100) * size : ls.value } : {}),
        ...(k.textAlignHorizontal ? { textAlignHorizontal: k.textAlignHorizontal } : {}),
      };
    }
    if (k.stackMode && k.stackMode !== 'NONE') {
      const left = k.stackHorizontalPadding ?? 0, top = k.stackVerticalPadding ?? 0;
      node.layout = { mode: k.stackMode, gap: k.stackSpacing ?? 0, padding: [top, k.stackPaddingRight ?? left, k.stackPaddingBottom ?? top, left], ...(k.stackWrap === 'WRAP' ? { wrap: true } : {}) };
    }
    const inter = (k.prototypeInteractions ?? []).map((i) => ({ trigger: { type: i.event?.interactionType ?? 'ON_CLICK' }, actions: (i.actions ?? []).map((a) => (a.transitionNodeID || a.connectionURL ? { type: a.connectionURL ? 'URL' : 'NODE', destinationId: a.transitionNodeID ? gid(a.transitionNodeID) : null, ...(a.navigationType ? { navigation: a.navigationType } : {}), ...(a.connectionURL ? { url: a.connectionURL } : {}) } : null)) })).filter((i) => i.actions.some(Boolean));
    if (inter.length) node.interactions = inter;
    // Components and instances: an instance's contents come from its main component, with its overrides.
    let children = kids.get(gid(k.guid)) ?? [];
    let childOverrides = overrides;
    if (type === 'INSTANCE' && k.symbolData?.symbolID) {
      const main = byId.get(gid(k.symbolData.symbolID));
      if (main) {
        node.componentId = gid(main.guid);
        const set = main.parentIndex ? byId.get(gid(main.parentIndex.guid)) : undefined;
        node.component = { name: main.name ?? 'Component', ...(set && set.type === 'SYMBOL' ? { set: set.name } : {}), ...(main.variantPropSpecs?.length ? { props: Object.fromEntries((main.name ?? '').split(',').map((p) => p.split('=').map((s) => s.trim())).filter((p) => p.length === 2)) } : {}) };
        if (!children.length) {
          children = kids.get(gid(main.guid)) ?? [];
          childOverrides = new Map(overrides);
          for (const o of k.symbolData.symbolOverrides ?? []) { const g = o.guidPath?.guids ?? [], last = g[g.length - 1]; if (last) { const { guidPath: _g, ...rest } = o; childOverrides.set(gid(last), rest as KNode); } }
        }
      }
    }
    if (type === 'COMPONENT') node.component = { name: k.name ?? 'Component' };
    const kidsOut = children.map((ch) => build(ch, x, y, childOverrides, depth + 1)).filter((v): v is LayerNode => !!v);
    if (kidsOut.length) node.children = kidsOut;
    return node;
  };
  return roots.map((r) => {
    const n = build(r, 0, 0, new Map(), 0);
    if (!n) return null;
    // Place the pasted layer at 0,0: positions inside are relative to it, as in a plugin export.
    const dx = n.absoluteBoundingBox.x, dy = n.absoluteBoundingBox.y;
    const shift = (l: LayerNode): LayerNode => ({ ...l, absoluteBoundingBox: { ...l.absoluteBoundingBox, x: l.absoluteBoundingBox.x - dx, y: l.absoluteBoundingBox.y - dy }, ...(l.children ? { children: l.children.map(shift) } : {}) });
    return shift(n);
  }).filter((n): n is LayerNode => !!n && n.absoluteBoundingBox.width > 0 && n.absoluteBoundingBox.height > 0);
}

// ---------------------------------------------------------------- drawing the layers

const css = (p?: { color?: { r: number; g: number; b: number; a: number }; opacity?: number }) => (p?.color ? `rgba(${Math.round(p.color.r * 255)},${Math.round(p.color.g * 255)},${Math.round(p.color.b * 255)},${(p.color.a ?? 1) * (p.opacity ?? 1)})` : 'transparent');
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); if (r > 0 && 'roundRect' in g) (g as CanvasRenderingContext2D).roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else g.rect(x, y, w, h); }
function wrap(g: Ctx, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) { const t = line + word; if (line && g.measureText(t).width > width + 0.5) { out.push(line.trimEnd()); line = word.trimStart(); } else line = t; }
    out.push(line);
  }
  return out;
}
/** Draws the layer tree (rectangles, ellipses, fills, strokes, radii, text) to a PNG, as base64. */
export async function drawLayers(root: LayerNode, scale = 1): Promise<string> {
  const W = Math.ceil(root.absoluteBoundingBox.width), H = Math.ceil(Math.min(root.absoluteBoundingBox.height, 12000));
  const can = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W * scale, H * scale) : Object.assign(document.createElement('canvas'), { width: W * scale, height: H * scale });
  const g = can.getContext('2d') as Ctx | null; if (!g) throw new Error('This browser can’t draw the pasted design.');
  g.scale(scale, scale); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const draw = (n: LayerNode, alpha: number) => {
    if (n.visible === false) return;
    const a = alpha * (n.opacity ?? 1), b = n.absoluteBoundingBox;
    g.globalAlpha = a;
    const r = n.type === 'ELLIPSE' ? Math.min(b.width, b.height) / 2 : n.cornerRadius ?? 0;
    if (n.type !== 'TEXT') {
      for (const f of (n.fills ?? []).filter((f) => f.visible !== false)) {
        if (f.type === 'SOLID') g.fillStyle = css(f);
        else if (f.type === 'IMAGE') { g.fillStyle = '#e5e7eb'; }
        else g.fillStyle = '#d1d5db';
        if (n.type === 'ELLIPSE') { g.beginPath(); g.ellipse(b.x + b.width / 2, b.y + b.height / 2, b.width / 2, b.height / 2, 0, 0, Math.PI * 2); } else roundRect(g, b.x, b.y, b.width, b.height, r);
        g.fill();
        if (f.type === 'IMAGE') { g.strokeStyle = '#9ca3af'; g.lineWidth = 1; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.width, b.y + b.height); g.moveTo(b.x + b.width, b.y); g.lineTo(b.x, b.y + b.height); g.stroke(); }
      }
      const s = (n.strokes ?? []).find((x) => x.visible !== false && x.type === 'SOLID');
      if (s && n.strokeWeight) { g.strokeStyle = css(s); g.lineWidth = n.strokeWeight; const k = n.strokeWeight / 2; if (n.type === 'ELLIPSE') { g.beginPath(); g.ellipse(b.x + b.width / 2, b.y + b.height / 2, b.width / 2 - k, b.height / 2 - k, 0, 0, Math.PI * 2); } else roundRect(g, b.x + k, b.y + k, b.width - 2 * k, b.height - 2 * k, Math.max(0, r - k)); g.stroke(); }
    } else if (n.characters) {
      const st = n.style ?? {}, size = st.fontSize ?? 16, lh = st.lineHeightPx ?? size * 1.2;
      const fill = (n.fills ?? []).find((f) => f.visible !== false && f.type === 'SOLID');
      g.fillStyle = fill ? css(fill) : '#000';
      g.font = `${st.fontWeight ?? 400} ${size}px ${st.fontFamily ? `"${st.fontFamily.replace(/"/g, '')}", ` : ''}system-ui, sans-serif`;
      g.textBaseline = 'alphabetic';
      const align = ({ CENTER: 'center', RIGHT: 'right' } as Record<string, CanvasTextAlign>)[st.textAlignHorizontal ?? ''] ?? 'left';
      g.textAlign = align;
      const ax = align === 'center' ? b.x + b.width / 2 : align === 'right' ? b.x + b.width : b.x;
      wrap(g, n.characters, b.width).forEach((line, i) => g.fillText(line, ax, b.y + i * lh + (lh + size * 0.7) / 2));
    }
    for (const c of n.children ?? []) draw(c, a);
  };
  draw(root, 1);
  const blob = 'convertToBlob' in can ? await (can as OffscreenCanvas).convertToBlob({ type: 'image/png' }) : await new Promise<Blob>((res, rej) => (can as HTMLCanvasElement).toBlob((x) => (x ? res(x) : rej(new Error('Drawing failed'))), 'image/png'));
  const u = new Uint8Array(await blob.arrayBuffer()); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}


/** A Figma paste as a plugin-style export (so it imports, audits and opens on the canvas the same way).
 *  The layers are read in full (src/figma/scene.ts), rendered, checked against Figma's geometry and,
 *  with a Figma token, against Figma's own rendering (src/figma/importer.ts). */
export async function pasteToExport(html: string, opts: { onProgress?: (m: string) => void; draw?: (root: import('../figma/scene').FigNode) => Promise<string> } = {}): Promise<{ export: FigmaExport; frames: number; version: number }> {
  const clip = decodeFigmaClipboard(html);
  const { importScene } = await import('../figma/importer');
  const ex = await importScene({ nodes: clip.nodes, blobs: clip.blobs }, { source: 'paste', fileKey: clip.fileKey, fileName: 'Pasted from Figma', onProgress: opts.onProgress, draw: opts.draw });
  return { export: { ...ex, paste: html }, frames: ex.frames.length, version: clip.version };
}

/** A .fig file saved from Figma (File → Save local copy): its pages, and the images it carries, by hash. */
export async function figFileToExport(file: ArrayBuffer, name: string, opts: { onProgress?: (m: string) => void } = {}): Promise<{ export: FigmaExport; frames: number }> {
  const { unzipSync } = await import('fflate');
  const u8 = new Uint8Array(file);
  let canvas: Uint8Array | undefined; const images = new Map<string, string>();
  if (u8[0] === 0x50 && u8[1] === 0x4b) {
    const z = unzipSync(u8, { filter: (f) => f.name === 'canvas.fig' || f.name.startsWith('images/') });
    canvas = z['canvas.fig'];
    const { bytesToDataUrl } = await import('../figma/scene');
    for (const [k, v] of Object.entries(z)) if (k.startsWith('images/') && v.length && v.length < 30_000_000) images.set(k.slice(7), bytesToDataUrl(v));
  } else canvas = u8; // a bare canvas.fig
  if (!canvas) throw new Error('This file has no Figma document in it (canvas.fig). Save it from Figma with File → Save local copy.');
  const doc = decodeKiwi(canvas);
  const { importScene } = await import('../figma/importer');
  const ex = await importScene({ nodes: doc.nodes, blobs: doc.blobs, images }, { source: 'file', fileKey: null, fileName: name.replace(/\.fig$/i, ''), onProgress: opts.onProgress });
  return { export: ex, frames: ex.frames.length };
}
