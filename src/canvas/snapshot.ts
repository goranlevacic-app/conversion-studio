// Preparing an editable copy for the canvas iframe. Live-page snapshots come from the extension with
// scripts already removed; they are cleaned again here because a snapshot can also arrive from a backup
// or a teammate. Figma frames have no HTML, so their layer tree is rebuilt as positioned boxes.
import type { LayerNode } from '../live/capture';

export const EDIT_STYLE_ID = 'cs-canvas-edits';
const BASE_CSS = `[data-cs-dup]{outline:1px dashed rgba(99,102,241,.6)}html{scroll-behavior:auto!important}*{caret-color:transparent}`;

/** Removes anything that could run or navigate, and adds the style element the canvas writes edits into. */
export function prepareHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, noscript, object, embed, meta[http-equiv], link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"]').forEach((e) => e.remove());
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      else if (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^\s*(javascript|vbscript):/i.test(a.value)) el.removeAttribute(a.name);
    }
    if (el.tagName === 'IFRAME') { const ph = doc.createElement('div'); ph.setAttribute('data-cs-id', el.getAttribute('data-cs-id') ?? ''); ph.setAttribute('style', `display:block;width:${el.getAttribute('width') ?? 300}px;height:${el.getAttribute('height') ?? 150}px;background:#e5e7eb`); el.replaceWith(ph); }
  }
  const st = doc.createElement('style'); st.id = EDIT_STYLE_ID; doc.head.appendChild(st);
  const ui = doc.createElement('style'); ui.textContent = BASE_CSS; doc.head.appendChild(ui);
  return '<!doctype html>\n' + doc.documentElement.outerHTML;
}

const rgba = (c?: { r: number; g: number; b: number; a: number }, o = 1) => (c ? `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${+(c.a * o).toFixed(3)})` : '');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A Figma frame as positioned HTML. map[n] is the layer id of element n (the root is 0). The result is an
 *  approximation: image fills, effects and vector shapes are shown as placeholders or left out. */
export function layersToSnapshot(root: LayerNode): { html: string; map: string[]; width: number; height: number } {
  const map: string[] = [];
  const node = (n: LayerNode, px: number, py: number): string => {
    if (n.visible === false) return '';
    const id = map.length; map.push(n.id);
    const b = n.absoluteBoundingBox, x = b.x - px, y = b.y - py;
    const s: string[] = [`position:absolute`, `left:${x}px`, `top:${y}px`, `width:${b.width}px`, `height:${b.height}px`, `box-sizing:border-box`];
    if (n.opacity !== undefined && n.opacity < 1) s.push(`opacity:${n.opacity}`);
    const fill = (n.fills ?? []).find((f) => f.visible !== false);
    if (n.type === 'TEXT') {
      const st = n.style ?? {};
      s.push(`color:${fill?.type === 'SOLID' ? rgba(fill.color, fill.opacity ?? 1) : '#000'}`, `font-size:${st.fontSize ?? 16}px`, `font-weight:${st.fontWeight ?? 400}`, `white-space:pre-wrap`, `overflow-wrap:break-word`);
      if (st.fontFamily) s.push(`font-family:"${st.fontFamily.replace(/"/g, '')}", system-ui, sans-serif`);
      if (st.lineHeightPx) s.push(`line-height:${st.lineHeightPx}px`);
      if (st.letterSpacing) s.push(`letter-spacing:${st.letterSpacing}px`);
      if (st.textAlignHorizontal) s.push(`text-align:${({ LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' } as Record<string, string>)[st.textAlignHorizontal] ?? 'left'}`);
      return `<div data-cs-id="${id}" data-name="${esc(n.name)}" style="${s.join(';')}">${esc(n.characters ?? '')}</div>`;
    }
    if (fill?.type === 'SOLID') s.push(`background-color:${rgba(fill.color, fill.opacity ?? 1)}`);
    else if (fill?.type === 'IMAGE') s.push('background:repeating-linear-gradient(45deg,#e5e7eb 0 8px,#f3f4f6 8px 16px)');
    else if (fill && /GRADIENT/.test(fill.type)) s.push('background:linear-gradient(135deg,#e5e7eb,#cbd5e1)');
    const stroke = (n.strokes ?? []).find((f) => f.visible !== false && f.type === 'SOLID');
    if (stroke && n.strokeWeight) s.push(`border:${n.strokeWeight}px solid ${rgba(stroke.color)}`);
    if (n.cornerRadius) s.push(`border-radius:${n.cornerRadius}px`);
    if (n.type === 'ELLIPSE') s.push('border-radius:50%');
    const kids = (n.children ?? []).map((c) => node(c, b.x, b.y)).join('');
    return `<div data-cs-id="${id}" data-name="${esc(n.name)}" style="${s.join(';')}">${kids}</div>`;
  };
  const b = root.absoluteBoundingBox;
  const body = node({ ...root, absoluteBoundingBox: { ...b, x: 0, y: 0 } }, 0, 0);
  // The root's children were positioned against the root's own origin (layer positions are relative to the frame).
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(root.name)}</title><style>html,body{margin:0;background:#fff;font-family:system-ui,sans-serif}</style></head><body style="position:relative;width:${b.width}px;height:${b.height}px">${body}</body></html>`;
  return { html, map, width: Math.round(b.width), height: Math.round(b.height) };
}
