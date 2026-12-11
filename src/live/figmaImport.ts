// Frames sent by the Conversion Studio Figma plugin ("Send to audit") become audit pages.
// Figma renders each frame itself (exportAsync), so fonts, images, effects and vectors are exactly
// as designed; the layer tree carries text styles, colours, Auto Layout, constraints, component
// variants and prototype links. Facts for the audit engine are read from that tree.
// Transport: the plugin opens the app (#figma-import) and knocks with postMessage until the app
// answers; or the user downloads a .csfigma.json file and imports it here.
import { DEVICE_SIZES, type Capture, type Shot, type LayerNode, type FigmaMeta } from './capture';
import type { FigNode } from '../figma/scene';
import type { ImportReport } from '../figma/validate';
import { sanitizeScene } from '../figma/sanitize';
import { figmaToFacts, type FNode } from './figma';
import { sanitizeFacts } from './facts';

export const FIGMA_EXPORT_KIND = 'conversion-studio/figma-export';
export const FIGMA_IMPORT_HASH = '#figma-import';
export const FIGMA_IMPORT_EVENT = 'cs:figma-import';
export const FIGMA_PLUGIN_ZIP = 'conversion-studio-figma-plugin.zip';
export const IMAGE_ONLY = 'That’s an image, not Figma layers. A picture alone can’t be audited here: copy the frames themselves in Figma (Ctrl/⌘ C) and paste, or use the plugin.';

export interface ExportFrame { id: string; name: string; width: number; height: number; scale: number; image: string; tree: LayerNode; startingPoint?: string;
  /** The full scene (src/figma/scene.ts) for the canvas, with the import report and Figma's own rendering when there is one. */
  scene?: FigNode; report?: ImportReport; reference?: string }
export interface FigmaExport { kind: typeof FIGMA_EXPORT_KIND; v: 1; file: { name: string; key: string | null }; page: string; exportedAt: string; frames: ExportFrame[]; missingFonts: string[]; skipped: string[]; nodeLimitHit: boolean; group?: boolean;
  /** How it arrived: the plugin renders frames in Figma; a paste is decoded from the clipboard and drawn here. */
  via?: 'plugin' | 'paste';
  /** A paste's clipboard HTML. */
  paste?: string }

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const MAX_FRAMES = 24, MAX_NODES = 40000;

function cleanNode(v: unknown, budget: { n: number }, depth = 0): LayerNode | null {
  const o = v as Record<string, unknown>;
  if (!o || typeof o !== 'object' || depth > 60 || --budget.n < 0) return null;
  const b = o.absoluteBoundingBox as Record<string, unknown> | undefined;
  const node: LayerNode = { id: str(o.id, 60), name: str(o.name, 160), type: str(o.type, 30), absoluteBoundingBox: { x: num(b?.x), y: num(b?.y), width: num(b?.width), height: num(b?.height) } };
  if (o.visible === false) node.visible = false;
  if (typeof o.opacity === 'number') node.opacity = o.opacity;
  if (typeof o.characters === 'string') node.characters = o.characters.slice(0, 4000);
  const st = o.style as Record<string, unknown> | undefined;
  if (st && typeof st === 'object') node.style = { fontSize: num(st.fontSize, undefined as unknown as number), fontWeight: num(st.fontWeight, undefined as unknown as number), fontFamily: str(st.fontFamily, 80) || undefined, lineHeightPx: typeof st.lineHeightPx === 'number' ? st.lineHeightPx : undefined, letterSpacing: typeof st.letterSpacing === 'number' ? st.letterSpacing : undefined, textAlignHorizontal: str(st.textAlignHorizontal, 20) || undefined };
  const paint = (p: unknown) => (Array.isArray(p) ? p.slice(0, 8).filter((x) => x && typeof x === 'object').map((x) => { const f = x as Record<string, unknown>; const c = f.color as Record<string, unknown> | undefined; return { type: str(f.type, 30), visible: f.visible !== false, opacity: typeof f.opacity === 'number' ? f.opacity : undefined, color: c && typeof c === 'object' ? { r: num(c.r), g: num(c.g), b: num(c.b), a: num(c.a, 1) } : undefined }; }) : undefined);
  node.fills = paint(o.fills); node.strokes = paint(o.strokes);
  if (typeof o.strokeWeight === 'number') node.strokeWeight = o.strokeWeight;
  if (typeof o.cornerRadius === 'number') node.cornerRadius = o.cornerRadius;
  if (Array.isArray(o.effects)) node.effects = o.effects.slice(0, 8).map((e) => str(e, 30));
  const l = o.layout as Record<string, unknown> | undefined;
  if (l && typeof l === 'object') node.layout = { mode: str(l.mode, 20), gap: num(l.gap), padding: Array.isArray(l.padding) && l.padding.length === 4 ? (l.padding.map((x) => num(x)) as [number, number, number, number]) : undefined, primary: str(l.primary, 30) || undefined, counter: str(l.counter, 30) || undefined, wrap: l.wrap === true, sizing: Array.isArray(l.sizing) ? [str(l.sizing[0], 20), str(l.sizing[1], 20)] : undefined };
  const c = o.constraints as Record<string, unknown> | undefined;
  if (c && typeof c === 'object') node.constraints = { horizontal: str(c.horizontal, 20), vertical: str(c.vertical, 20) };
  if (typeof o.componentId === 'string') node.componentId = o.componentId.slice(0, 80);
  const cm = o.component as Record<string, unknown> | undefined;
  if (cm && typeof cm === 'object') { const props: Record<string, string> = {}; for (const [k, v] of Object.entries((cm.props as Record<string, unknown>) ?? {}).slice(0, 20)) props[k.slice(0, 40)] = str(v, 80); node.component = { name: str(cm.name, 120), set: str(cm.set, 120) || undefined, props }; }
  if (Array.isArray(o.interactions)) node.interactions = o.interactions.slice(0, 12).map((it) => { const r = it as Record<string, unknown>; return { trigger: { type: str((r.trigger as Record<string, unknown>)?.type, 40) || 'ON_CLICK' }, actions: (Array.isArray(r.actions) ? r.actions : []).slice(0, 6).map((a) => { const x = a as Record<string, unknown>; return x && typeof x === 'object' ? { type: str(x.type, 20), destinationId: typeof x.destinationId === 'string' ? x.destinationId : null, navigation: str(x.navigation, 30) || undefined, url: str(x.url, 500) || undefined } : null; }) }; });
  if (Array.isArray(o.children)) { const kids = o.children.map((k) => cleanNode(k, budget, depth + 1)).filter(Boolean) as LayerNode[]; if (kids.length) node.children = kids; }
  return node;
}

/** Validates a plugin export (from postMessage or a file). Throws with a readable message. */
export function sanitizeExport(input: unknown): FigmaExport {
  const o = input as Record<string, unknown>;
  if (!o || typeof o !== 'object' || o.kind !== FIGMA_EXPORT_KIND) throw new Error('This isn’t a Conversion Studio export from the Figma plugin.');
  const budget = { n: MAX_NODES };
  const frames: ExportFrame[] = [];
  for (const f of (Array.isArray(o.frames) ? o.frames : []).slice(0, MAX_FRAMES)) {
    const r = f as Record<string, unknown>;
    if (typeof r?.image !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(r.image.slice(0, 200))) continue;
    const tree = cleanNode(r.tree, budget);
    if (!tree) continue;
    const scene = r.scene !== undefined ? sanitizeScene(r.scene, budget) : null;
    frames.push({ id: str(r.id, 60), name: str(r.name, 160) || 'Frame', width: Math.max(1, Math.round(num(r.width, 1))), height: Math.max(1, Math.round(num(r.height, 1))), scale: Math.min(4, Math.max(0.1, num(r.scale, 1))), image: r.image, tree, startingPoint: str(r.startingPoint, 120) || undefined, ...(scene ? { scene } : {}) });
  }
  if (!frames.length) throw new Error('The export has no frames.');
  const file = (o.file ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 40).map((x) => str(x, 200)).filter(Boolean) : []);
  return { kind: FIGMA_EXPORT_KIND, v: 1, file: { name: str(file.name, 160) || 'Figma file', key: typeof file.key === 'string' && /^[\w-]{6,64}$/.test(file.key) ? file.key : null }, page: str(o.page, 160), exportedAt: str(o.exportedAt, 40), frames, missingFonts: list(o.missingFonts), skipped: list(o.skipped), nodeLimitHit: o.nodeLimitHit === true, group: o.group !== false };
}

function pngBlob(b64: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (!(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) throw new Error('A frame image isn’t a PNG.');
  return new Blob([bytes], { type: 'image/png' });
}

/** Size words in frame names, so "Pricing / Mobile" and "Pricing – Desktop 1440" pair up. */
const SIZE_WORDS = /\b(mobile|phone|iphone|android|tablet|ipad|desktop|laptop|web|small|medium|large|sm|md|lg|xl|\d{3,4}\s?(px|w)?)\b/gi;
export const baseName = (name: string) => name.replace(SIZE_WORDS, '').replace(/[\s/–—\-|·:,()[\]]+$/g, '').replace(/^[\s/–—\-|·:,()[\]]+/g, '').replace(/\s*[/–—\-|·]\s*[/–—\-|·]\s*/g, ' / ').trim().toLowerCase() || name.toLowerCase();

/** The viewport a frame stands for: a preset of the same width, else a typical screen for its width. The first-screen line is drawn at its height. */
function viewportFor(width: number, height: number) {
  const p = DEVICE_SIZES.find((d) => d.width === width);
  if (p) return { device: p.id, height: Math.min(height, p.height), mobile: p.mobile, assumed: height > p.height };
  const h = width < 600 ? 844 : width < 1100 ? 1024 : 900;
  return { device: `custom-${width}x${Math.min(height, h)}`, height: Math.min(height, h), mobile: width < 1024, assumed: height > h };
}

export function frameUrl(key: string | null, file: string, nodeId: string) {
  return key ? `https://www.figma.com/design/${key}/?node-id=${encodeURIComponent(nodeId.replace(/:/g, '-'))}` : `figma:${file}`;
}

/** One audit page per frame, or per group of same-named frames at different widths. */
export async function exportToCaptures(ex: FigmaExport, opts: { group?: boolean } = {}): Promise<Capture[]> {
  const group = opts.group ?? ex.group ?? true;
  const groups = new Map<string, ExportFrame[]>();
  for (const f of ex.frames) {
    const k = group ? baseName(f.name) : f.id;
    const g = groups.get(k) ?? [];
    // A second frame at a width already in the group is a different screen, not another size.
    if (g.some((x) => x.width === f.width)) groups.set(`${k}#${f.id}`, [f]); else { g.push(f); groups.set(k, g); }
  }
  const out: Capture[] = [];
  let i = 0;
  for (const frames of groups.values()) {
    const shots: Shot[] = [];
    let assumed = false;
    for (const f of [...frames].sort((a, b) => a.width - b.width)) {
      if (f.scene && !f.report && typeof document !== 'undefined') { try { const { checkPluginFrame } = await import('../figma/importer'); Object.assign(f, await checkPluginFrame(f)); } catch { /* the import works without the check */ } }
      const vp = viewportFor(f.width, f.height);
      assumed ||= vp.assumed;
      const tree = { ...f.tree, absoluteBoundingBox: { ...f.tree.absoluteBoundingBox, x: 0, y: 0 } };
      const facts = sanitizeFacts({ ...figmaToFacts(tree as unknown as FNode, { fileName: ex.file.name, url: frameUrl(ex.file.key, ex.file.name, f.id), fold: vp.height }), viewport: { w: f.width, h: vp.height }, page: { w: f.width, h: f.height } });
      shots.push({ device: vp.device, width: f.width, height: vp.height, dsf: f.scale, mobile: vp.mobile, image: pngBlob(f.image), imageW: f.width, imageH: f.height, page: { w: f.width, h: f.height }, truncated: false, loaded: true, facts, layers: f.tree, frameId: f.id, frameName: f.name, ...(f.scene ? { scene: f.scene } : {}), ...(f.report ? { fidelity: f.report } : {}), ...(f.reference ? { reference: f.reference } : {}) });
    }
    const first = frames[0];
    const meta: FigmaMeta = { ...(ex.via === 'paste' ? { via: 'paste' as const, ...(ex.paste && ex.paste.length < 40_000_000 ? { paste: ex.paste } : {}) } : {}), fileName: ex.file.name, fileKey: ex.file.key, page: ex.page, missingFonts: ex.missingFonts, skipped: ex.skipped, nodeLimitHit: ex.nodeLimitHit, foldAssumed: assumed, frames: frames.map((f) => ({ id: f.id, name: f.name, startingPoint: f.startingPoint })), allFrames: ex.frames.map((f) => ({ id: f.id, name: f.name })) };
    const title = frames.length > 1 ? first.name.replace(SIZE_WORDS, '').replace(/[\s/–—\-|·:,]+$/g, '').trim() || first.name : first.name;
    out.push({ id: `fig-${Date.now().toString(36)}-${i++}`, url: frameUrl(ex.file.key, ex.file.name, first.id), title: `${title} · ${ex.file.name}`.slice(0, 140), capturedAt: ex.exportedAt || new Date().toISOString(), mode: 'figma', shots, failed: [], figma: meta });
  }
  return out;
}

// ---- transport: the plugin's tab knocks until the app answers, then hands over the export.
let pending: { data: FigmaExport; reply: (m: unknown) => void } | null = null;
export const takePendingFigma = () => { const p = pending; pending = null; return p; };
/** Offers an export to the app as if the plugin had sent it (used by paste): the Audit asks before importing. */
export function offerFigma(data: FigmaExport) { pending = { data, reply: () => undefined }; window.dispatchEvent(new CustomEvent(FIGMA_IMPORT_EVENT)); }
let installed = false;
export function installFigmaBridge() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('message', (ev: MessageEvent) => {
    const d = ev.data as { type?: string; payload?: unknown } | null;
    if (!d || typeof d !== 'object' || !ev.source) return;
    const src = ev.source as Window;
    const reply = (m: unknown) => { try { src.postMessage(m, '*'); } catch { /* window gone */ } };
    if (d.type === 'cs-figma-hello') { reply({ type: 'cs-figma-ready' }); return; }
    if (d.type !== 'cs-figma-export') return;
    try {
      pending = { data: sanitizeExport(d.payload), reply };
      window.dispatchEvent(new CustomEvent(FIGMA_IMPORT_EVENT));
    } catch (e) { reply({ type: 'cs-figma-declined', error: (e as Error).message }); }
  });
}
