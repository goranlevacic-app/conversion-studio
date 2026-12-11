// Checking an import in the browser, against Figma's own numbers and, when there is one, Figma's own
// rendering. Every layer's rendered box is measured and compared with the box Figma computed; an Auto
// Layout frame whose children land elsewhere (fonts with other metrics, a flexbox difference) is placed
// at Figma's coordinates instead ("pinned") and the check runs again. What can't be matched is listed.
import { expectedBoxes, renderScene, type Rendered } from './render';
import { fontsOf, missingImages, walk, type FigNode } from './scene';

export interface ImportReport {
  /** How the layers arrived. */
  source: 'paste' | 'plugin' | 'file';
  layers: number;
  /** Fonts the design uses and whether this browser has them. */
  fonts: { family: string; style: string; available: boolean }[];
  /** Text drawn from Figma's own glyph outlines (exact) vs with the installed font. */
  text: { glyphs: number; live: number };
  images: { used: number; missing: number };
  /** Properties that couldn't be carried over, with the layers concerned. */
  gaps: { kind: string; layers: string[] }[];
  /** Auto Layout frames placed at Figma's coordinates because live flexbox didn't reproduce them. */
  pinned: { id: string; name: string }[];
  /** Layers still more than 1px away from Figma's position or size after pinning. */
  offsets: { id: string; name: string; dx: number; dy: number; dw: number; dh: number }[];
  /** Share of layers within 1px of Figma's geometry (rotated layers and mask contents not counted). */
  geometry: { checked: number; within: number };
  /** Pixel comparison with Figma's own rendering of the frame, when one was available. */
  reference?: { from: 'plugin' | 'api'; match: number; width: number; height: number; diff?: string } | { from: 'plugin' | 'api'; error: string };
  checkedAt: string;
}

/** True when this browser can draw the family (compares text widths with generic fallbacks). */
export function fontAvailable(family: string, weight = 400, italic = false): boolean {
  if (typeof document === 'undefined') return false;
  const c = document.createElement('canvas').getContext('2d'); if (!c) return false;
  const sample = 'mmmmmmmmmmlli1WQ@#%&ÆÇ', f = `${italic ? 'italic ' : ''}${weight} 32px`;
  return ['monospace', 'serif', 'sans-serif'].some((g) => { c.font = `${f} ${g}`; const a = c.measureText(sample).width; c.font = `${f} "${family.replace(/"/g, '')}", ${g}`; return Math.abs(c.measureText(sample).width - a) > 0.5; });
}

/** Renders the HTML in a hidden same-origin frame and calls `fn` with its document once fonts and images are in. */
export async function inFrame<T>(html: string, width: number, height: number, fn: (doc: Document, win: Window) => T | Promise<T>): Promise<T> {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-same-origin');
  f.style.cssText = `position:fixed;left:-${width + 100}px;top:0;width:${width}px;height:${Math.min(height, 20000)}px;border:0;visibility:hidden;pointer-events:none`;
  f.setAttribute('aria-hidden', 'true');
  document.body.appendChild(f);
  try {
    await new Promise<void>((res) => { f.onload = () => res(); f.srcdoc = html; setTimeout(res, 8000); });
    const doc = f.contentDocument!, win = f.contentWindow!;
    try { await (doc as Document & { fonts?: FontFaceSet }).fonts?.ready; } catch { /* no font loading API */ }
    await Promise.all(Array.from(doc.images).map((i) => (i.complete ? null : i.decode().catch(() => null))));
    return await fn(doc, win);
  } finally { f.remove(); }
}

function measure(doc: Document, r: Rendered, exp: ReturnType<typeof expectedBoxes>, root: FigNode) {
  const body = doc.body.getBoundingClientRect();
  const byId = new Map<string, FigNode>(); const parentOf = new Map<string, FigNode>();
  for (const n of walk(root)) { byId.set(n.id, n); n.children?.forEach((c) => parentOf.set(c.id, n)); }
  const off: ImportReport['offsets'] = []; let checked = 0;
  doc.querySelectorAll<HTMLElement | SVGElement>('[data-cs-id]').forEach((el) => {
    const id = r.map[Number(el.getAttribute('data-cs-id'))]; const e = exp.get(id); const n = byId.get(id);
    if (!e || !n || e.rotated || n.mask || el.closest('mask') || el.getAttribute('data-type') === 'MASK') return;
    if ([...ancestors(n, parentOf)].some((a) => a.visible === false) || n.visible === false) return;
    const b = el.getBoundingClientRect();
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') return;
    checked++;
    const dx = b.left - body.left - e.x, dy = b.top - body.top - e.y, dw = b.width - e.w, dh = b.height - e.h;
    if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw), Math.abs(dh)) > 1) off.push({ id, name: n.name, dx: Math.round(dx), dy: Math.round(dy), dw: Math.round(dw), dh: Math.round(dh) });
  });
  return { off, checked, parentOf, byId };
}
function* ancestors(n: FigNode, parentOf: Map<string, FigNode>) { let p = parentOf.get(n.id); while (p) { yield p; p = parentOf.get(p.id); } }

/** Renders a scene, pins Auto Layout frames that don't reproduce, and reports. Needs a browser. */
export async function checkScene(root: FigNode, base: { source: ImportReport['source']; gaps: ImportReport['gaps'] }, pinnedIn: string[] = []): Promise<{ rendered: Rendered; report: ImportReport }> {
  const exp = expectedBoxes(root);
  const pinned = new Set(pinnedIn);
  let rendered = renderScene(root, { pinned });
  let result = await inFrame(rendered.html, rendered.width, rendered.height, (doc) => measure(doc, rendered, exp, root));
  for (let round = 0; round < 4 && result.off.length; round++) {
    // Pin the nearest Auto Layout frame above each layer that moved (or the frame itself, if it is one).
    let added = 0;
    for (const o of result.off) {
      const n = result.byId.get(o.id); if (!n) continue;
      const al = [n, ...ancestors(n, result.parentOf)].find((a) => a !== n && a.layout && !pinned.has(a.id)) ?? (n.layout && !pinned.has(n.id) ? n : undefined);
      if (al) { pinned.add(al.id); added++; }
    }
    if (!added) break;
    rendered = renderScene(root, { pinned });
    result = await inFrame(rendered.html, rendered.width, rendered.height, (doc) => measure(doc, rendered, exp, root));
  }
  const nodes = [...walk(root)];
  const fonts = fontsOf([root]).map((f) => ({ family: f.family, style: f.style, available: fontAvailable(f.family, f.weight, f.italic) }));
  const texts = nodes.filter((n) => n.text);
  const usedImages = new Set(nodes.flatMap((n) => [...(n.fills ?? []), ...(n.strokes ?? [])]).filter((p) => p.img).map((p) => p.img!.hash));
  const report: ImportReport = {
    source: base.source, layers: nodes.length, fonts,
    text: { glyphs: texts.filter((n) => n.text?.glyphs?.length).length, live: texts.filter((n) => !n.text?.glyphs?.length).length },
    images: { used: usedImages.size, missing: missingImages([root]).length },
    gaps: base.gaps,
    pinned: [...pinned].map((id) => ({ id, name: result.byId.get(id)?.name ?? id })),
    offsets: result.off.slice(0, 40),
    geometry: { checked: result.checked, within: result.checked - result.off.length },
    checkedAt: new Date().toISOString(),
  };
  if (rendered.notes.length) report.gaps = [...report.gaps, ...rendered.notes.map((k) => ({ kind: k, layers: [] }))];
  return { rendered, report };
}

/** Draws rendered HTML to a PNG (base64) through an SVG foreignObject, so the audit sees what the canvas shows. */
export async function rasterize(r: Rendered, scale = 1): Promise<string> {
  const doc = new DOMParser().parseFromString(r.html, 'text/html');
  const style = Array.from(doc.querySelectorAll('style')).map((s) => s.textContent).join('\n');
  const body = new XMLSerializer().serializeToString(doc.body).replace(/^<body[^>]*>/, '').replace(/<\/body>$/, '');
  const h = Math.min(r.height, 16000);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width * scale}" height="${h * scale}" viewBox="0 0 ${r.width} ${h}"><foreignObject x="0" y="0" width="${r.width}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${r.width}px;height:${h}px;position:relative;background:#fff"><style>${style.replace(/html,body\{[^}]*\}|body\{[^}]*\}/g, '')}</style><div style="position:relative;width:${r.width}px;min-height:${h}px;font-family:system-ui,sans-serif">${body}</div></div></foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = document.createElement('canvas'); c.width = Math.round(r.width * scale); c.height = Math.round(h * scale);
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);
  return c.toDataURL('image/png').split(',')[1];
}

const loadImg = async (src: string) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = src; await i.decode(); return i; };
/** Compares two renderings pixel by pixel: the share of pixels whose channels differ by at most 24/255
 *  (antialiasing), and a picture of where they differ. */
export async function comparePixels(oursB64: string, refSrc: string, width: number, height: number): Promise<{ match: number; diff: string }> {
  const [a, b] = await Promise.all([loadImg(`data:image/png;base64,${oursB64}`), loadImg(refSrc)]);
  const W = Math.min(width, 4000), H = Math.min(height, 8000);
  const draw = (i: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(i, 0, 0, W, (i.naturalHeight / i.naturalWidth) * W); return g.getImageData(0, 0, W, H); };
  const A = draw(a), B = draw(b);
  const out = new ImageData(W, H); let same = 0;
  for (let p = 0; p < A.data.length; p += 4) {
    const d = Math.max(Math.abs(A.data[p] - B.data[p]), Math.abs(A.data[p + 1] - B.data[p + 1]), Math.abs(A.data[p + 2] - B.data[p + 2]));
    if (d <= 24) { same++; const v = 255 - (255 - (B.data[p] + B.data[p + 1] + B.data[p + 2]) / 3) * 0.25; out.data[p] = out.data[p + 1] = out.data[p + 2] = v; }
    else { out.data[p] = 230; out.data[p + 1] = 30; out.data[p + 2] = 60; }
    out.data[p + 3] = 255;
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d')!.putImageData(out, 0, 0);
  return { match: Math.round((same / (W * H)) * 10000) / 100, diff: c.toDataURL('image/png') };
}
