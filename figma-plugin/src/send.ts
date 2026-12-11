// "Send to Conversion Studio": Figma renders each chosen frame (exportAsync, so typography, effects,
// images and vectors are exactly as in Figma) and the layer tree goes along for analysis and
// inspection: text styles, fills, Auto Layout, constraints, component variants and prototype links.
// The layer tree uses the REST API's shape so the app reads it with the same code as a Figma link.

export const EXPORT_KIND = 'conversion-studio/figma-export';
export interface ExportLink { to: string | null; kind: string; trigger: string; url?: string }
export interface ExportNode {
  id: string; name: string; type: string; visible?: boolean; opacity?: number;
  absoluteBoundingBox: { x: number; y: number; width: number; height: number };
  characters?: string; style?: { fontSize?: number; fontWeight?: number; fontFamily?: string; lineHeightPx?: number; letterSpacing?: number; textAlignHorizontal?: string };
  fills?: { type: string; visible?: boolean; opacity?: number; color?: { r: number; g: number; b: number; a: number } }[];
  strokes?: { type: string; visible?: boolean; color?: { r: number; g: number; b: number; a: number } }[]; strokeWeight?: number;
  cornerRadius?: number; effects?: string[];
  layout?: { mode: string; gap?: number; padding?: [number, number, number, number]; primary?: string; counter?: string; wrap?: boolean; sizing?: [string, string] };
  constraints?: { horizontal: string; vertical: string };
  componentId?: string; component?: { name: string; set?: string; props?: Record<string, string> };
  interactions?: { trigger: { type: string }; actions: ({ type: string; destinationId?: string | null; navigation?: string; url?: string } | null)[] }[];
  children?: ExportNode[];
}
export interface ExportFrame { id: string; name: string; width: number; height: number; scale: number; image: string; tree: ExportNode; startingPoint?: string; scene?: SNode }
export interface ExportPayload { kind: typeof EXPORT_KIND; v: 1; file: { name: string; key: string | null }; page: string; exportedAt: string; frames: ExportFrame[]; missingFonts: string[]; skipped: string[]; nodeLimitHit: boolean }

import { sceneOf, type SNode } from './scene';

const WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
const weightOf = (style: string) => WEIGHT.find(([re]) => re.test(style))?.[1] ?? 400;
const SCREEN = ['FRAME', 'COMPONENT', 'INSTANCE', 'COMPONENT_SET'];

/** The frames to send: the selection (sections expand into their frames), else every top-level frame on the page. */
export function framesToSend(selection: readonly SceneNode[], page: PageNode): FrameNode[] {
  const out: SceneNode[] = [];
  const take = (n: SceneNode) => { if (n.type === 'SECTION') n.children.forEach(take); else if (SCREEN.includes(n.type) && 'width' in n && n.height >= 120) out.push(n); };
  (selection.length ? selection : page.children).forEach(take);
  return out.slice(0, 24) as FrameNode[];
}

export async function exportForAudit(frames: FrameNode[], onProgress?: (t: string) => void): Promise<ExportPayload> {
  const missing = new Set<string>(), skipped: string[] = [];
  let budget = 4000 * Math.max(1, frames.length), limitHit = false;
  const notes = new Set<string>();
  const sceneOpts = { images: new Map<string, string | null>(), notes, budget: { n: 20000 * Math.max(1, frames.length) } };
  const starts = new Map((figma.currentPage.flowStartingPoints ?? []).map((f) => [f.nodeId, f.name]));

  async function node(n: SceneNode, ox: number, oy: number): Promise<ExportNode | null> {
    if (--budget < 0) { limitHit = true; return null; }
    const b = n.absoluteBoundingBox ?? { x: ox, y: oy, width: 'width' in n ? n.width : 0, height: 'height' in n ? n.height : 0 };
    const out: ExportNode = { id: n.id, name: n.name, type: n.type, visible: n.visible, absoluteBoundingBox: { x: Math.round(b.x - ox), y: Math.round(b.y - oy), width: Math.round(b.width), height: Math.round(b.height) } };
    if ('opacity' in n && n.opacity !== 1) out.opacity = n.opacity;
    const paints = (p: unknown) => (Array.isArray(p) ? (p as Paint[]).map((f) => ({ type: f.type, visible: f.visible, opacity: f.opacity, ...(f.type === 'SOLID' ? { color: { ...f.color, a: 1 } } : {}) })) : undefined);
    if ('fills' in n && n.fills !== figma.mixed) out.fills = paints(n.fills);
    if ('strokes' in n) { out.strokes = paints(n.strokes); if (typeof n.strokeWeight === 'number' && n.strokes.length) out.strokeWeight = n.strokeWeight; }
    if ('cornerRadius' in n && typeof n.cornerRadius === 'number' && n.cornerRadius) out.cornerRadius = n.cornerRadius;
    if ('effects' in n && n.effects.length) out.effects = n.effects.filter((e) => e.visible).map((e) => e.type);
    if ('constraints' in n) out.constraints = { horizontal: n.constraints.horizontal, vertical: n.constraints.vertical };
    if ('layoutMode' in n && n.layoutMode !== 'NONE') out.layout = { mode: n.layoutMode, gap: n.itemSpacing, padding: [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft], primary: n.primaryAxisAlignItems, counter: n.counterAxisAlignItems, wrap: 'layoutWrap' in n ? n.layoutWrap === 'WRAP' : undefined, sizing: [n.primaryAxisSizingMode, n.counterAxisSizingMode] };
    if (n.type === 'TEXT') {
      out.characters = n.characters;
      if (n.hasMissingFont) missing.add(typeof n.fontName === 'symbol' ? 'mixed fonts' : `${n.fontName.family} ${n.fontName.style}`);
      const fn = n.fontName !== figma.mixed ? n.fontName : null;
      const lh = n.lineHeight !== figma.mixed && n.lineHeight.unit === 'PIXELS' ? n.lineHeight.value : n.lineHeight !== figma.mixed && n.lineHeight.unit === 'PERCENT' && typeof n.fontSize === 'number' ? (n.lineHeight.value / 100) * n.fontSize : undefined;
      out.style = { fontSize: typeof n.fontSize === 'number' ? n.fontSize : undefined, fontWeight: fn ? weightOf(fn.style) : undefined, fontFamily: fn?.family, lineHeightPx: lh, letterSpacing: n.letterSpacing !== figma.mixed && n.letterSpacing.unit === 'PIXELS' ? n.letterSpacing.value : undefined, textAlignHorizontal: n.textAlignHorizontal };
    }
    if (n.type === 'INSTANCE') {
      try {
        const main = await n.getMainComponentAsync();
        if (main) {
          out.componentId = main.id;
          const set = main.parent?.type === 'COMPONENT_SET' ? main.parent.name : undefined;
          const props: Record<string, string> = {};
          for (const [k, v] of Object.entries(n.componentProperties ?? {})) props[k.split('#')[0]] = String(v.value);
          out.component = { name: main.name, set, props };
        }
      } catch { /* component from a library that isn't available */ }
    }
    if ('reactions' in n && n.reactions.length) {
      out.interactions = n.reactions.map((r) => ({ trigger: { type: r.trigger?.type ?? 'ON_CLICK' }, actions: (r.actions ?? []).map((a) => (a.type === 'NODE' ? { type: 'NODE', destinationId: a.destinationId, navigation: a.navigation } : a.type === 'URL' ? { type: 'URL', url: a.url } : { type: a.type })) }));
    }
    if ('children' in n) {
      const kids: ExportNode[] = [];
      for (const c of n.children) { const k = await node(c, ox, oy); if (k) kids.push(k); }
      if (kids.length) out.children = kids;
    }
    return out;
  }

  const result: ExportFrame[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    onProgress?.(`Rendering “${f.name}” (${i + 1} of ${frames.length})…`);
    // 2× for phone-sized frames (sharp text), 1× for larger; keep the image under ~16k px.
    let scale = f.width <= 600 ? 2 : 1;
    while (f.height * scale > 16000 && scale > 0.5) scale /= 2;
    try {
      const bytes = await f.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } });
      const bb = f.absoluteBoundingBox ?? { x: f.x, y: f.y, width: f.width, height: f.height };
      const tree = await node(f, bb.x, bb.y);
      if (!tree) { skipped.push(`${f.name}: too many layers`); continue; }
      // The full scene, so the app's canvas draws the frame from Figma's own geometry and checks it against the image above.
      let scene: SNode | null = null;
      try { scene = await sceneOf(f, [1, 0, 0, 0, 1, 0], sceneOpts, true); } catch (e) { notes.add(`The editable scene of “${f.name}” couldn’t be read: ${(e as Error).message}`); }
      result.push({ id: f.id, name: f.name, width: Math.round(f.width), height: Math.round(f.height), scale, image: figma.base64Encode(bytes), tree, startingPoint: starts.get(f.id), ...(scene ? { scene } : {}) });
    } catch (e) { skipped.push(`${f.name}: ${(e as Error).message}`); }
  }
  return { kind: EXPORT_KIND, v: 1, file: { name: figma.root.name, key: figma.fileKey ?? null }, page: figma.currentPage.name, exportedAt: new Date().toISOString(), frames: result, missingFonts: [...missing], skipped: [...skipped, ...notes], nodeLimitHit: limitHit };
}
