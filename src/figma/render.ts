// A Figma scene as editable HTML: one element per layer (data-cs-id = index into `map`), positioned with
// Figma's own transforms, Auto Layout as flexbox with Figma's settings, constraints as CSS anchors, text
// as real text with Figma's glyph outlines drawn over it (so it looks exactly as laid out in Figma, even
// without the font, and still selects, measures and edits as text), vectors and boolean shapes as SVG.
// Nothing is optimised or restructured: the only additions are a mask wrapper where Figma masks layers.
import type { Effect, FigNode, Mat, Paint, RGBA, TextStyle } from './scene';
import type { LayerNode } from '../live/capture';

export interface RenderOpts {
  /** Auto Layout frames to place at Figma's coordinates instead of as live flexbox (see validate.ts). */
  pinned?: Set<string>;
  /** Draw text from Figma's glyph outlines where available (default true). */
  glyphs?: boolean;
}
export interface Rendered { html: string; map: string[]; width: number; height: number; notes: string[] }

const r2 = (n: number) => Math.round(n * 100) / 100;
const px = (n: number) => `${r2(n)}px`;
const q = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const safeFamily = (f: string) => f.replace(/["'\\<>;{}]/g, '').slice(0, 80);
const safeUrl = (u: string) => (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(u) || /^https:\/\/[^\s"'()<>\\]+$/.test(u) ? u : '');
export const rgba = (c: RGBA | undefined, o = 1) => (c ? `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${r2(c[3] * o * 1000) / 1000})` : 'transparent');
const on = (ps?: Paint[]) => (ps ?? []).filter((p) => p.on !== false);
const BLEND: Record<string, string> = { DARKEN: 'darken', MULTIPLY: 'multiply', COLOR_BURN: 'color-burn', LIGHTEN: 'lighten', SCREEN: 'screen', COLOR_DODGE: 'color-dodge', OVERLAY: 'overlay', SOFT_LIGHT: 'soft-light', HARD_LIGHT: 'hard-light', DIFFERENCE: 'difference', EXCLUSION: 'exclusion', HUE: 'hue', SATURATION: 'saturation', COLOR: 'color', LUMINOSITY: 'luminosity', LINEAR_BURN: 'multiply', LINEAR_DODGE: 'plus-lighter' };
const isRot = (m: Mat) => Math.abs(m[1]) > 1e-6 || Math.abs(m[3]) > 1e-6 || Math.abs(m[0] - 1) > 1e-6 || Math.abs(m[4] - 1) > 1e-6;

/** Inverse of a 2×3 affine matrix. */
export function inv(m: Mat): Mat {
  const [a, b, c, d, e, f] = m; const det = a * e - b * d || 1e-12;
  return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det];
}
const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2], a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5]];
const stopsCss = (p: Paint, pos: (t: number) => string) => (p.stops ?? []).map(([t, r, g, b, a]) => `${rgba([r, g, b, a], p.o ?? 1)} ${pos(t)}`).join(',');

/** One paint as a CSS background layer for a w×h box. Figma's gradient transform maps the box's unit
 *  square to gradient space, where a linear gradient runs from x=0 to x=1 and a radial one is the
 *  circle of radius 0.5 around (0.5, 0.5). */
export function cssPaint(p: Paint, w: number, h: number, notes: string[]): string | null {
  if (p.t === 'SOLID') return `linear-gradient(${rgba(p.c, p.o ?? 1)},${rgba(p.c, p.o ?? 1)})`;
  if (p.t === 'GRADIENT_LINEAR' && p.stops?.length) {
    const m = p.m ?? [1, 0, 0, 0, 1, 0];
    // value(px, py) = m00·px/w + m01·py/h + m02: linear in pixels, gradient direction v.
    const vx = m[0] / (w || 1), vy = m[1] / (h || 1), len = Math.hypot(vx, vy) || 1e-9;
    const theta = Math.atan2(vx, -vy); // CSS: 0deg points up, clockwise
    const L = Math.abs(w * Math.sin(theta)) + Math.abs(h * Math.cos(theta));
    const vc = m[0] * 0.5 + m[1] * 0.5 + m[2];
    return `linear-gradient(${r2((theta * 180) / Math.PI)}deg,${stopsCss(p, (t) => px(L / 2 + (t - vc) / len))})`;
  }
  if ((p.t === 'GRADIENT_RADIAL' || p.t === 'GRADIENT_DIAMOND') && p.stops?.length) {
    const im = inv(p.m ?? [1, 0, 0, 0, 1, 0]);
    // Axis-aligned ellipses map exactly to CSS; others are drawn as an SVG image of the same gradient.
    if (Math.abs(im[1]) < 1e-6 && Math.abs(im[3]) < 1e-6 && p.t === 'GRADIENT_RADIAL') {
      const [cx, cy] = apply(im, 0.5, 0.5); const rx = Math.abs(im[0] * 0.5 * w), ry = Math.abs(im[4] * 0.5 * h);
      return `radial-gradient(${px(rx)} ${px(ry)} at ${px(cx * w)} ${px(cy * h)},${stopsCss(p, (t) => `${r2(t * 100)}%`)})`;
    }
    if (p.t === 'GRADIENT_DIAMOND') notes.push('Diamond gradients are drawn as radial gradients');
    return `url("data:image/svg+xml,${encodeURIComponent(svgGradientImage(p, w, h))}")`;
  }
  if (p.t === 'GRADIENT_ANGULAR' && p.stops?.length) {
    const im = inv(p.m ?? [1, 0, 0, 0, 1, 0]);
    const [cx, cy] = apply(im, 0.5, 0.5); const [ax, ay] = apply(im, 1, 0.5);
    const from = (Math.atan2((ax - cx) * w, -(ay - cy) * h) * 180) / Math.PI;
    if (Math.abs(Math.hypot(im[0] * w, im[3] * h) - Math.hypot(im[1] * w, im[4] * h)) > 1) notes.push('A stretched angular gradient is drawn unstretched');
    return `conic-gradient(from ${r2(from)}deg at ${px(cx * w)} ${px(cy * h)},${stopsCss(p, (t) => `${r2(t * 360)}deg`)})`;
  }
  if (p.t === 'IMAGE' && p.img) {
    const src = p.img.src ? safeUrl(p.img.src) : '';
    if (!src) return 'repeating-linear-gradient(45deg,rgba(148,163,184,.35) 0 6px,rgba(226,232,240,.35) 6px 12px)';
    if ((p.o ?? 1) < 1) notes.push('Image fill opacity is not applied');
    return `url("${src}")`;
  }
  return null;
}
/** Background size, position and repeat for an image paint. */
function imageGeometry(p: Paint, w: number, h: number): [string, string, string] {
  const img = p.img!;
  if (img.mode === 'FIT') return ['contain', 'center', 'no-repeat'];
  if (img.mode === 'TILE') return [img.w ? `${px(img.w * (img.scale ?? 1))} ${px((img.h ?? img.w) * (img.scale ?? 1))}` : 'auto', '0 0', 'repeat'];
  if (img.mode === 'STRETCH' && p.m) {
    const m = p.m; // node unit square → image unit square
    if (Math.abs(m[1]) < 1e-6 && Math.abs(m[3]) < 1e-6 && m[0] && m[4]) return [`${px(w / m[0])} ${px(h / m[4])}`, `${px((-m[2] / m[0]) * w)} ${px((-m[5] / m[4]) * h)}`, 'no-repeat'];
  }
  return ['cover', 'center', 'no-repeat'];
}

let uid = 0;
/** A gradient paint as an SVG paint server in user space (w×h box); returns the fill attribute and its defs. */
function svgPaint(p: Paint, w: number, h: number): { fill: string; defs: string; opacity?: number } {
  if (p.t === 'SOLID') return { fill: rgba(p.c), defs: '', ...(p.o !== undefined && p.o < 1 ? { opacity: p.o } : {}) };
  const id = `g${++uid}`;
  const stops = (p.stops ?? []).map(([t, r, g, b, a]) => `<stop offset="${r2(t)}" stop-color="${rgba([r, g, b, 1])}" stop-opacity="${r2(a * (p.o ?? 1))}"/>`).join('');
  // gradientTransform: gradient space → box pixels = scale(w,h) · inverse(m).
  const gt = mul([w, 0, 0, 0, h, 0], inv(p.m ?? [1, 0, 0, 0, 1, 0]));
  const tf = `gradientTransform="matrix(${[gt[0], gt[3], gt[1], gt[4], gt[2], gt[5]].map(r2).join(' ')})"`;
  if (p.t === 'GRADIENT_LINEAR') return { fill: `url(#${id})`, defs: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0.5" x2="1" y2="0.5" ${tf}>${stops}</linearGradient>` };
  if (p.t === 'GRADIENT_RADIAL' || p.t === 'GRADIENT_DIAMOND') return { fill: `url(#${id})`, defs: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0.5" cy="0.5" r="0.5" ${tf}>${stops}</radialGradient>` };
  if (p.t === 'IMAGE' && p.img?.src && safeUrl(p.img.src)) {
    const [size] = imageGeometry(p, w, h);
    return { fill: `url(#${id})`, defs: `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${r2(w)}" height="${r2(h)}"><image href="${esc(safeUrl(p.img.src))}" width="${r2(w)}" height="${r2(h)}" preserveAspectRatio="${size === 'contain' ? 'xMidYMid meet' : size === 'cover' ? 'xMidYMid slice' : 'none'}"/></pattern>` };
  }
  if (p.t === 'GRADIENT_ANGULAR') { const c = p.stops?.[0]; return { fill: c ? rgba([c[1], c[2], c[3], c[4]], p.o ?? 1) : 'none', defs: '' }; }
  return { fill: 'rgba(148,163,184,.4)', defs: '' };
}
function svgGradientImage(p: Paint, w: number, h: number) {
  const s = svgPaint(p, w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(w)}" height="${r2(h)}"><defs>${s.defs}</defs><rect width="100%" height="100%" fill="${s.fill}"/></svg>`;
}

const radiusCss = (r: FigNode['radius'], type: string) => (type === 'ELLIPSE' ? '50%' : r === undefined ? '' : typeof r === 'number' ? px(r) : r.map(px).join(' '));
function shadowCss(fx: Effect[] | undefined, useFilter: boolean): { shadow: string; filter: string[]; backdrop: string } {
  const shadows: string[] = [], filter: string[] = []; let backdrop = '';
  for (const e of fx ?? []) {
    if (e.t === 'DROP_SHADOW') { if (useFilter) filter.push(`drop-shadow(${px(e.x ?? 0)} ${px(e.y ?? 0)} ${px(e.r / 2)} ${rgba(e.c)})`); else shadows.push(`${px(e.x ?? 0)} ${px(e.y ?? 0)} ${px(e.r)} ${px(e.s ?? 0)} ${rgba(e.c)}`); }
    else if (e.t === 'INNER_SHADOW') shadows.push(`inset ${px(e.x ?? 0)} ${px(e.y ?? 0)} ${px(e.r)} ${px(e.s ?? 0)} ${rgba(e.c)}`);
    else if (e.t === 'FOREGROUND_BLUR' || e.t === 'LAYER_BLUR') filter.push(`blur(${px(e.r / 2)})`);
    else if (e.t === 'BACKGROUND_BLUR') backdrop = `blur(${px(e.r / 2)})`;
  }
  // Figma lists shadows bottom to top; CSS draws the first on top.
  return { shadow: shadows.reverse().join(','), filter, backdrop };
}

/** Outline of a shape layer as SVG path data in its own coordinates (for masks, boolean operands, polygons). */
function outlineOf(n: FigNode): string | null {
  const { w, h } = n;
  if (n.paths?.length) return n.paths.map((p) => p.d).join('');
  if (n.type === 'ELLIPSE') {
    if (n.arc) return arcPath(w, h, n.arc);
    return `M${w / 2} 0A${w / 2} ${h / 2} 0 1 1 ${w / 2} ${h}A${w / 2} ${h / 2} 0 1 1 ${w / 2} 0Z`;
  }
  if (n.type === 'POLYGON' || n.type === 'STAR') {
    const k = n.points ?? (n.type === 'STAR' ? 5 : 3), pts: string[] = [];
    const steps = n.type === 'STAR' ? k * 2 : k;
    for (let i = 0; i < steps; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / steps; const s = n.type === 'STAR' && i % 2 ? n.starInner ?? 0.382 : 1; pts.push(`${r2(w / 2 + (Math.cos(a) * s * w) / 2)} ${r2(h / 2 + (Math.sin(a) * s * h) / 2)}`); }
    return `M${pts.join('L')}Z`;
  }
  if (n.type === 'LINE') return `M0 0L${r2(w)} 0`;
  const r = typeof n.radius === 'number' ? [n.radius, n.radius, n.radius, n.radius] : n.radius ?? [0, 0, 0, 0];
  const [a, b, c, d] = r.map((x) => Math.min(x, w / 2, h / 2));
  return `M${a} 0H${w - b}${b ? `A${b} ${b} 0 0 1 ${w} ${b}` : ''}V${h - c}${c ? `A${c} ${c} 0 0 1 ${w - c} ${h}` : ''}H${d}${d ? `A${d} ${d} 0 0 1 0 ${h - d}` : ''}V${a}${a ? `A${a} ${a} 0 0 1 ${a} 0` : ''}Z`;
}
function arcPath(w: number, h: number, arc: NonNullable<FigNode['arc']>) {
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2, ir = arc.inner;
  const P = (a: number, s: number) => `${r2(cx + Math.cos(a) * rx * s)} ${r2(cy + Math.sin(a) * ry * s)}`;
  const sweep = arc.end - arc.start, big = Math.abs(sweep) % (2 * Math.PI) > Math.PI ? 1 : 0;
  if (Math.abs(sweep) >= 2 * Math.PI - 1e-3) return `M${P(0, 1)}A${rx} ${ry} 0 1 1 ${P(Math.PI, 1)}A${rx} ${ry} 0 1 1 ${P(0, 1)}Z` + (ir ? `M${P(0, ir)}A${rx * ir} ${ry * ir} 0 1 0 ${P(Math.PI, ir)}A${rx * ir} ${ry * ir} 0 1 0 ${P(0, ir)}Z` : '');
  return `M${P(arc.start, 1)}A${rx} ${ry} 0 ${big} 1 ${P(arc.end, 1)}` + (ir ? `L${P(arc.end, ir)}A${rx * ir} ${ry * ir} 0 ${big} 0 ${P(arc.start, ir)}Z` : `L${cx} ${cy}Z`);
}
const matAttr = (m: Mat) => `matrix(${[m[0], m[3], m[1], m[4], m[2], m[5]].map((x) => r2(x * 1000) / 1000).join(' ')})`;

/** Text style as CSS declarations. */
function textCss(st: TextStyle, notes: string[]): string[] {
  const s: string[] = [];
  if (st.family) s.push(`font-family:"${safeFamily(st.family)}",system-ui,sans-serif`);
  if (st.size !== undefined) s.push(`font-size:${px(st.size)}`);
  if (st.weight !== undefined) s.push(`font-weight:${st.weight}`);
  if (st.italic) s.push('font-style:italic');
  if (st.ls) s.push(`letter-spacing:${st.ls.u === 'PERCENT' ? `${r2(st.ls.v / 100)}em` : px(st.ls.v)}`);
  if (st.deco) s.push(`text-decoration:${st.deco === 'UNDERLINE' ? 'underline' : 'line-through'}`);
  if (st.case) s.push(st.case === 'UPPER' ? 'text-transform:uppercase' : st.case === 'LOWER' ? 'text-transform:lowercase' : st.case === 'TITLE' ? 'text-transform:capitalize' : 'font-variant-caps:small-caps');
  const f = on(st.fills)[0];
  if (f?.t === 'SOLID') s.push(`color:${rgba(f.c, f.o ?? 1)}`);
  else if (f) { s.push(`color:${rgba(f.stops?.[0] ? [f.stops[0][1], f.stops[0][2], f.stops[0][3], f.stops[0][4]] : [0, 0, 0, 1])}`); notes.push('Gradient or image text fills show in the glyph outlines; edited text uses the first colour'); }
  return s;
}

/** The scene as HTML. */
export function renderScene(root: FigNode, opts: RenderOpts = {}): Rendered {
  const map: string[] = []; const notes = new Set<string>(); const nl: string[] = [];
  const useGlyphs = opts.glyphs !== false; const pinned = opts.pinned ?? new Set();
  const flush = () => { nl.splice(0).forEach((x) => notes.add(x)); };
  const defsOut: string[] = [];

  /** A shape layer (or boolean operand) as SVG markup in its parent's coordinates, filled with `fill`. */
  const shapeG = (n: FigNode, fill: string, idAttr = ''): string => {
    const t = `transform="${matAttr(n.m)}"`;
    if (n.bool && n.children?.length) return `<g ${idAttr} ${t}>${boolComposite(n, fill)}</g>`;
    if (n.type === 'TEXT' && n.text?.glyphs) return `<g ${idAttr} ${t}><path d="${n.text.glyphs.map((g) => g.d).join('')}" fill="${fill}"/></g>`;
    const d = outlineOf(n);
    if (!d) return '';
    const rule = n.paths?.[0]?.rule ?? 'nonzero';
    if (n.children?.length && !n.paths) return `<g ${idAttr} ${t}>${n.children.filter((c) => c.visible !== false).map((c) => shapeG(c, fill)).join('')}</g>`;
    return `<path ${idAttr} ${t} d="${d}" fill="${fill}" fill-rule="${rule}"/>`;
  };
  /** A boolean operation's result as masks over a box filled with `fill`. */
  const boolComposite = (n: FigNode, fill: string): string => {
    const ops = (n.children ?? []).filter((c) => c.visible !== false);
    const box = `<rect x="-100000" y="-100000" width="200000" height="200000" fill="${fill}"/>`;
    const opId = (c: FigNode) => { const id = map.length; map.push(c.id); return `data-cs-id="${id}" data-name="${esc(c.name)}"`; };
    const mk = (content: string) => { const id = `m${++uid}`; defsOut.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000" style="mask-type:alpha">${content}</mask>`); return id; };
    if (n.bool === 'UNION') return `<g mask="url(#${mk(ops.map((c) => shapeG(c, '#fff', opId(c))).join(''))})">${box}</g>`;
    if (n.bool === 'SUBTRACT') {
      const id = `m${++uid}`;
      defsOut.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">${ops.map((c, i) => shapeG(c, i ? '#000' : '#fff', opId(c))).join('')}</mask>`);
      return `<g mask="url(#${id})">${box}</g>`;
    }
    if (n.bool === 'INTERSECT') return ops.reduceRight((inner, c) => `<g mask="url(#${mk(shapeG(c, '#fff', opId(c)))})">${inner}</g>`, box);
    const id = `m${++uid}`;
    defsOut.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><g style="isolation:isolate">${ops.map((c, i) => `<g${i ? ' style="mix-blend-mode:difference"' : ''}>${shapeG(c, '#fff', opId(c))}</g>`).join('')}</g></mask>`);
    return `<g mask="url(#${id})">${box}</g>`;
  };

  /** Inline SVG for a vector, star, polygon, line, arc or boolean shape. */
  const vectorSvg = (n: FigNode): string => {
    const parts: string[] = []; const defs: string[] = [];
    const fills = on(n.fills);
    if (n.bool && !n.paths?.length) {
      if (n.strokes && n.stroke) nl.push('Strokes on boolean shapes are not drawn');
      for (const f of fills) { const s = svgPaint(f, n.w, n.h); defs.push(s.defs); parts.push(`<g${s.opacity !== undefined ? ` opacity="${s.opacity}"` : ''}${f.blend && BLEND[f.blend] ? ` style="mix-blend-mode:${BLEND[f.blend]}"` : ''}>${boolComposite({ ...n, m: [1, 0, 0, 0, 1, 0] }, s.fill)}</g>`); }
      if (!fills.length) boolComposite({ ...n, m: [1, 0, 0, 0, 1, 0] }, 'none');
      return `<defs>${defs.join('')}</defs>${parts.join('')}`;
    }
    const regions: NonNullable<FigNode['paths']> = n.paths?.length ? n.paths : (() => { const d = outlineOf(n); return d && n.type !== 'LINE' ? [{ d, rule: 'nonzero' as const }] : []; })();
    for (const r of regions) for (const f of r.fills ? on(r.fills) : fills) { const s = svgPaint(f, n.w, n.h); defs.push(s.defs); parts.push(`<path d="${r.d}" fill-rule="${r.rule}" fill="${s.fill}"${s.opacity !== undefined ? ` fill-opacity="${s.opacity}"` : ''}/>`); }
    const st = n.stroke, strokes = on(n.strokes);
    if (st && strokes.length && n.strokeOutline) {
      for (const f of strokes) { const sp = svgPaint(f, n.w, n.h); defs.push(sp.defs); parts.push(`<path d="${n.strokeOutline}" fill="${sp.fill}"${sp.opacity !== undefined ? ` fill-opacity="${sp.opacity}"` : ''}/>`); }
    } else if (st && strokes.length) {
      const d = n.strokePath ?? (n.type === 'LINE' ? outlineOf(n) : regions.map((r) => r.d).join(''));
      if (d) {
        const closed = regions.length > 0 && n.type !== 'LINE';
        const align = closed ? st.align : 'CENTER';
        const w = align === 'CENTER' ? st.w : st.w * 2;
        let wrap = (s: string) => s;
        if (align === 'INSIDE') { const id = `c${++uid}`; defs.push(`<clipPath id="${id}"><path d="${regions.map((r) => r.d).join('')}" clip-rule="${regions[0]?.rule ?? 'nonzero'}"/></clipPath>`); wrap = (s) => `<g clip-path="url(#${id})">${s}</g>`; }
        if (align === 'OUTSIDE') { const id = `m${++uid}`; defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><rect x="-100000" y="-100000" width="200000" height="200000" fill="#fff"/><path d="${regions.map((r) => r.d).join('')}" fill="#000"/></mask>`); wrap = (s) => `<g mask="url(#${id})">${s}</g>`; }
        const cap = st.cap ? ` stroke-linecap="${/ROUND/.test(st.cap) ? 'round' : /SQUARE/.test(st.cap) ? 'square' : 'butt'}"` : '';
        const join = st.join ? ` stroke-linejoin="${st.join === 'ROUND' ? 'round' : st.join === 'BEVEL' ? 'bevel' : 'miter'}"` : '';
        const dash = st.dash?.length ? ` stroke-dasharray="${st.dash.map(r2).join(' ')}"` : '';
        for (const f of strokes) { const s = svgPaint(f, n.w, n.h); defs.push(s.defs); parts.push(wrap(`<path d="${d}" fill="none" stroke="${s.fill}" stroke-width="${r2(w)}"${s.opacity !== undefined ? ` stroke-opacity="${s.opacity}"` : ''}${cap}${join}${dash}/>`)); }
        if (st.cap && /ARROW|TRIANGLE|CIRCLE|DIAMOND/.test(st.cap)) nl.push('Arrow and marker line ends are drawn as plain ends');
      }
    }
    return `<defs>${defs.join('')}</defs>${parts.join('')}`;
  };

  const node = (n: FigNode, parent: FigNode | null, flow: boolean): string => {
    const id = map.length; map.push(n.id);
    const s: string[] = ['box-sizing:border-box'];
    const pAL = !!parent?.layout && !pinned.has(parent.id) && parent.layout.mode !== 'GRID';
    const rotated = isRot(n.m);
    const horizontal = parent?.layout?.mode === 'HORIZONTAL';
    // A hugging frame with nothing in its flow keeps the size Figma gave it ("implicit size").
    const hasFlow = (n.children ?? []).some((c) => c.visible !== false && !c.mask && !c.item?.absolute);
    const hugW = hasFlow && !!n.layout && !pinned.has(n.id) && (n.layout.mode === 'HORIZONTAL' ? n.layout.primarySizing : n.layout.counterSizing).startsWith('RESIZE_TO_FIT');
    const hugH = hasFlow && !!n.layout && !pinned.has(n.id) && (n.layout.mode === 'VERTICAL' ? n.layout.primarySizing : n.layout.counterSizing).startsWith('RESIZE_TO_FIT');
    if (flow && pAL && !n.item?.absolute && rotated) {
      // A rotated layer in Auto Layout takes the space of its rotated bounding box, as in Figma: margins
      // make the layout box that size and a translation puts the rotated layer inside it.
      const cs = [[0, 0], [n.w, 0], [0, n.h], [n.w, n.h]].map(([x, y]) => [n.m[0] * x + n.m[1] * y, n.m[3] * x + n.m[4] * y]);
      const minX = Math.min(...cs.map((c) => c[0])), minY = Math.min(...cs.map((c) => c[1]));
      const bw = Math.max(...cs.map((c) => c[0])) - minX, bh = Math.max(...cs.map((c) => c[1])) - minY;
      s.push('position:relative', 'flex-shrink:0', `width:${px(n.w)}`, `height:${px(n.h)}`, `margin-right:${px(bw - n.w)}`, `margin-bottom:${px(bh - n.h)}`, 'transform-origin:0 0', `transform:translate(${px(-minX)},${px(-minY)}) matrix(${[n.m[0], n.m[3], n.m[1], n.m[4]].map((x) => r2(x * 1000) / 1000).join(',')},0,0)`);
    } else if (flow && pAL && !n.item?.absolute && !rotated) {
      s.push('position:relative', 'flex-shrink:0');
      // Filling an axis the parent hugs means nothing in Figma (the parent takes its size from the content), so
      // the layer keeps the size Figma gave it.
      const pHugW = !!parent?.layout && (parent.layout.mode === 'HORIZONTAL' ? parent.layout.primarySizing : parent.layout.counterSizing).startsWith('RESIZE_TO_FIT');
      const pHugH = !!parent?.layout && (parent.layout.mode === 'VERTICAL' ? parent.layout.primarySizing : parent.layout.counterSizing).startsWith('RESIZE_TO_FIT');
      const growW = !pHugW && (horizontal ? !!n.item?.grow : n.item?.self === 'STRETCH');
      const growH = !pHugH && (horizontal ? n.item?.self === 'STRETCH' : !!n.item?.grow);
      if (growW) s.push(horizontal ? 'flex:1 1 0;min-width:0' : 'align-self:stretch'); else if (!hugW) s.push(`width:${px(n.w)}`);
      if (growH) s.push(horizontal ? 'align-self:stretch' : 'flex:1 1 0;min-height:0'); else if (!hugH) s.push(`height:${px(n.h)}`);
    } else if (parent) {
      s.push('position:absolute');
      const c = n.constraints; const pw = parent.w, ph = parent.h;
      const anchored = !rotated && c && parent.type !== 'GROUP' && !parent.bool;
      const axis = (k: string | undefined, pos: number, size: number, total: number, near: string, far: string, dim: string, hug: boolean) => {
        const sz = hug ? [] : [`${dim}:${px(size)}`];
        if (!anchored || !k || k === 'MIN' || k === 'FIXED_MIN') return [`${near}:${px(pos)}`, ...sz];
        if (k === 'MAX' || k === 'FIXED_MAX') return [`${far}:${px(total - pos - size)}`, ...sz];
        if (k === 'CENTER') return [`${near}:calc(50% + ${px(pos + size / 2 - total / 2)})`, `translate:${near === 'left' ? '-50% 0' : '0 -50%'}`, ...sz].filter((x, i, a) => !(x.startsWith('translate') && a.some((y, j) => j < i && y.startsWith('translate'))));
        if (k === 'STRETCH') return [`${near}:${px(pos)}`, `${far}:${px(total - pos - size)}`];
        if (k === 'SCALE') return [`${near}:${r2((pos / (total || 1)) * 100)}%`, `${dim}:${r2((size / (total || 1)) * 100)}%`];
        return [`${near}:${px(pos)}`, ...sz];
      };
      if (rotated) s.push(`left:${px(n.m[2])}`, `top:${px(n.m[5])}`, `width:${px(n.w)}`, `height:${px(n.h)}`, 'transform-origin:0 0', `transform:matrix(${[n.m[0], n.m[3], n.m[1], n.m[4]].map((x) => r2(x * 1000) / 1000).join(',')},0,0)`);
      else {
        const hs = axis(c?.h, n.m[2], n.w, pw, 'left', 'right', 'width', hugW), vs = axis(c?.v, n.m[5], n.h, ph, 'top', 'bottom', 'height', hugH);
        const tx = hs.find((x) => x.startsWith('translate')), ty = vs.find((x) => x.startsWith('translate'));
        s.push(...hs.filter((x) => !x.startsWith('translate')), ...vs.filter((x) => !x.startsWith('translate')));
        if (tx || ty) s.push(`translate:${tx ? '-50%' : '0'} ${ty ? '-50%' : '0'}`);
      }
    } else s.push('position:relative', `width:${px(n.w)}`, `height:${px(n.h)}`);
    if (n.min?.[0]) s.push(`min-width:${px(n.min[0])}`); if (n.min?.[1]) s.push(`min-height:${px(n.min[1])}`);
    if (n.max?.[0]) s.push(`max-width:${px(n.max[0])}`); if (n.max?.[1]) s.push(`max-height:${px(n.max[1])}`);
    if (n.opacity !== undefined) s.push(`opacity:${r2(n.opacity * 1000) / 1000}`);
    if (n.blend) { if (BLEND[n.blend]) s.push(`mix-blend-mode:${BLEND[n.blend]}`); if (/LINEAR_/.test(n.blend)) nl.push('Linear burn and linear dodge blend modes are approximated'); }
    const attrs = `data-cs-id="${id}" data-name="${esc(n.name)}" data-type="${esc(n.type)}"${n.component ? ` data-component="${esc(n.component.name)}"` : ''}`;
    const isVector = !!(n.bool || n.paths || ['VECTOR', 'STAR', 'POLYGON', 'LINE'].includes(n.type) || (n.type === 'ELLIPSE' && n.arc));

    if (isVector) {
      const fx = shadowCss(n.effects, true);
      if (fx.filter.length) s.push(`filter:${fx.filter.join(' ')}`);
      s.push('overflow:visible');
      const body = vectorSvg(n); flush();
      return `<svg ${attrs} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(n.w) || 0.01} ${r2(n.h) || 0.01}" preserveAspectRatio="none" style="${q([...s, ...(n.visible === false ? ['display:none'] : [])].join(';'))}">${body}</svg>`;
    }

    if (n.type === 'TEXT' && n.text) {
      const t = n.text, base = t.base;
      s.push(...textCss(base, nl));
      const lh = t.baselines?.length ? t.baselines[0].lh : base.lh?.u === 'PIXELS' ? base.lh.v : base.lh?.u === 'PERCENT' && base.lh.v !== 100 ? ((base.lh.v / 100) * (base.size ?? 16)) : null;
      if (lh) s.push(`line-height:${px(lh)}`);
      s.push(`text-align:${({ LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' } as Record<string, string>)[t.align] ?? 'left'}`);
      s.push(t.auto === 'WIDTH_AND_HEIGHT' ? 'white-space:pre' : 'white-space:pre-wrap', 'overflow-wrap:break-word');
      if (t.valign !== 'TOP') s.push('display:flex', 'flex-direction:column', `justify-content:${t.valign === 'CENTER' ? 'center' : 'flex-end'}`);
      if (t.truncate) s.push('overflow:hidden', 'text-overflow:ellipsis');
      const glyphs = useGlyphs && t.glyphs?.length;
      if (glyphs) s.push('-webkit-text-fill-color:transparent', 'text-decoration-color:transparent');
      const fx = shadowCss(n.effects, true); if (fx.filter.length) s.push(`filter:${fx.filter.join(' ')}`);
      // Runs of mixed styles as spans; paragraphs keep Figma's paragraph spacing.
      const chars = t.chars;
      const cuts = new Set<number>([0, chars.length]); t.runs.forEach((r) => { cuts.add(r.s); cuts.add(r.e); });
      const pts = [...cuts].sort((a, b) => a - b); let inner = '';
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], run = t.runs.find((r) => r.s <= a && r.e >= b);
        const txt = esc(chars.slice(a, b));
        if (!run) { inner += txt; continue; }
        const css = textCss(run.st, nl).join(';');
        inner += run.st.link && /^https?:\/\//.test(run.st.link) ? `<a href="${esc(run.st.link)}" style="${q(css)}">${txt}</a>` : `<span style="${q(css)}">${txt}</span>`;
      }
      if (t.paraSpacing && !glyphs) nl.push('Paragraph spacing applies to the glyph outlines only');
      if (t.lines?.some((l) => l.type !== 'PLAIN')) nl.push('List bullets are drawn from Figma’s glyphs; edited list text shows as plain lines');
      if (!t.glyphs?.length) nl.push('Text without Figma’s glyph outlines is drawn with the installed font');
      const g = glyphs ? `<svg class="cs-g" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="${r2(n.w)}" height="${r2(n.h)}" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none">${t.glyphs!.map((gl) => { const f = on(gl.fills ?? base.fills)[0]; const sp = f ? svgPaint(f, n.w, n.h) : { fill: 'currentColor', defs: '' }; return `${sp.defs ? `<defs>${sp.defs}</defs>` : ''}<path d="${gl.d}" fill="${gl.fills || f?.t !== 'SOLID' ? sp.fill : 'currentColor'}"/>`; }).join('')}</svg>` : '';
      flush();
      return `<div ${attrs} class="cs-t" data-auto="${esc(t.auto)}" style="${q([...s, ...(n.visible === false ? ['display:none'] : [])].join(';'))}"><span class="cs-tx">${inner}</span>${g}</div>`;
    }

    // Frames, groups, rectangles, ellipses, components, instances.
    const fills = on(n.fills);
    const bg = fills.map((f) => ({ f, css: cssPaint(f, n.w, n.h, nl) })).filter((x) => x.css).reverse();
    if (bg.length) {
      s.push(`background-image:${bg.map((x) => x.css).join(',')}`);
      const geo = bg.map((x) => (x.f.t === 'IMAGE' && x.f.img?.src ? imageGeometry(x.f, n.w, n.h) : ['100% 100%', '0 0', 'no-repeat']));
      s.push(`background-size:${geo.map((x) => x[0]).join(',')}`, `background-position:${geo.map((x) => x[1]).join(',')}`, `background-repeat:${geo.map((x) => x[2]).join(',')}`);
      if (bg.some((x) => x.f.blend)) s.push(`background-blend-mode:${bg.map((x) => BLEND[x.f.blend ?? ''] ?? 'normal').join(',')}`);
    }
    const rad = radiusCss(n.radius, n.type); if (rad) s.push(`border-radius:${rad}`);
    // Strokes don't take space in Figma (unless set to), so they are drawn as an outline or inset shadows.
    const strokes = on(n.strokes); const st = n.stroke; const insets: string[] = [];
    if (st && strokes.length) {
      const f = strokes[strokes.length - 1];
      const col = f.t === 'SOLID' ? rgba(f.c, f.o ?? 1) : rgba(f.stops?.[0] ? [f.stops[0][1], f.stops[0][2], f.stops[0][3], f.stops[0][4]] : [0, 0, 0, 1]);
      if (f.t !== 'SOLID' || strokes.length > 1) nl.push('Gradient and stacked strokes on boxes are drawn in one colour');
      if (st.sides && new Set(st.sides).size > 1) {
        const [t, r, b, l] = st.sides; const k = st.align === 'OUTSIDE' ? '' : 'inset ';
        if (st.align !== 'INSIDE') nl.push('Per-side strokes are drawn inside the box');
        if (t) insets.push(`${k}0 ${px(t)} 0 0 ${col}`); if (b) insets.push(`${k}0 ${px(-b)} 0 0 ${col}`); if (l) insets.push(`${k}${px(l)} 0 0 0 ${col}`); if (r) insets.push(`${k}${px(-r)} 0 0 0 ${col}`);
      } else {
        const w = st.sides ? st.sides[0] : st.w;
        s.push(`outline:${px(w)} ${st.dash?.length ? 'dashed' : 'solid'} ${col}`, `outline-offset:${px(st.align === 'INSIDE' ? -w : st.align === 'CENTER' ? -w / 2 : 0)}`);
        if (st.dash?.length) nl.push('Dashed strokes on boxes use the browser’s dash pattern');
      }
    }
    const noFill = !fills.length;
    const fx = shadowCss(n.effects, noFill && !n.clip);
    const shadows = [fx.shadow, ...insets].filter(Boolean).join(',');
    if (shadows) s.push(`box-shadow:${shadows}`);
    if (fx.filter.length) s.push(`filter:${fx.filter.join(' ')}`);
    if (fx.backdrop) s.push(`backdrop-filter:${fx.backdrop}`, `-webkit-backdrop-filter:${fx.backdrop}`);
    if (n.clip) s.push('overflow:hidden');
    const L = n.layout && !pinned.has(n.id) && n.layout.mode !== 'GRID' ? n.layout : null;
    if (L) {
      // Figma's "Auto" spacing is SPACE_EVENLY in its file format and SPACE_BETWEEN in the plugin API: both put
      // the first and last items at the padding, which is CSS space-between.
      const J: Record<string, string> = { MIN: 'flex-start', CENTER: 'center', MAX: 'flex-end', SPACE_BETWEEN: 'space-between', SPACE_EVENLY: 'space-between' };
      const A: Record<string, string> = { MIN: 'flex-start', CENTER: 'center', MAX: 'flex-end', BASELINE: 'baseline', STRETCH: 'stretch' };
      // With one item in the flow, Figma's "Auto" spacing centres it.
      const flowKids = (n.children ?? []).filter((c) => c.visible !== false && !c.mask && !c.item?.absolute);
      const just = /^SPACE_/.test(L.primary) && flowKids.length === 1 ? 'center' : J[L.primary] ?? 'flex-start';
      s.push('display:flex', `flex-direction:${L.mode === 'HORIZONTAL' ? 'row' : 'column'}`, `justify-content:${just}`, `align-items:${A[L.counter] ?? 'flex-start'}`, `padding:${(L.strokesInLayout && st && on(n.strokes).length ? L.pad.map((p, i) => p + (st.sides ? st.sides[i] : st.w)) : L.pad).map(px).join(' ')}`);
      if (L.primary !== 'SPACE_BETWEEN' && L.primary !== 'SPACE_EVENLY' && L.gap >= 0) s.push(`${L.wrap ? (L.mode === 'HORIZONTAL' ? 'column-gap' : 'row-gap') : 'gap'}:${px(L.gap)}`);
      if (L.wrap) s.push('flex-wrap:wrap', `${L.mode === 'HORIZONTAL' ? 'row-gap' : 'column-gap'}:${px(L.counterGap ?? 0)}`, 'align-content:flex-start');
    }
    // Children in Figma's order (later = on top). A mask hides everything above it in the same parent.
    const kids = n.children ?? [];
    let inner = ''; let open = 0; let flowSeen = 0;
    kids.forEach((c, i) => {
      const zi = L?.reverseZ ? kids.length - i : 0;
      if (c.mask) {
        const outline = shapeG({ ...c }, c.mask === 'ALPHA' ? '#fff' : '#fff');
        const mid = `m${++uid}`;
        defsOut.push(`<mask id="${mid}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000" style="mask-type:${c.mask === 'LUMINANCE' ? 'luminance' : 'alpha'}">${c.mask === 'ALPHA' && c.fills?.length ? (() => { const f = on(c.fills)[0]; const sp = f ? svgPaint(f, c.w, c.h) : { fill: '#fff', defs: '' }; return `${sp.defs}${shapeG(c, sp.fill)}`; })() : outline}</mask>`);
        const id2 = map.length; map.push(c.id);
        inner += `<div data-cs-id="${id2}" data-name="${esc(c.name)}" data-type="MASK" style="position:absolute;left:0;top:0;width:100%;height:100%;mask:url(#${mid});-webkit-mask:url(#${mid})${c.visible === false ? ';display:none' : ''}">`;
        open++; if (L) nl.push('A mask inside Auto Layout places the masked layers at Figma’s positions');
        return;
      }
      let html = node(c, n, !!L && !open);
      // A negative gap (items overlapping) isn't possible with CSS gap: a negative margin on each item after the first.
      const inFlow = !!L && !open && c.visible !== false && !c.item?.absolute;
      if (inFlow && L!.gap < 0 && !/^SPACE_/.test(L!.primary) && flowSeen++ > 0) html = html.replace(/style="/, `style="margin-${L!.mode === 'HORIZONTAL' ? 'left' : 'top'}:${px(L!.gap)};`);
      else if (inFlow && L!.gap < 0) flowSeen = Math.max(flowSeen, 1);
      inner += zi ? html.replace(/style="/, `style="z-index:${zi};`) : html;
    });
    inner += '</div>'.repeat(open);
    flush();
    if (n.type === 'ELLIPSE' && !n.arc) { /* drawn as a rounded box */ }
    return `<div ${attrs} style="${q([...s, ...(n.visible === false ? ['display:none'] : [])].join(';'))}">${inner}</div>`;
  };

  const body = node(root, null, false);
  const defs = defsOut.length ? `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${defsOut.join('')}</defs></svg>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(root.name)}</title><style>html,body{margin:0;background:#fff}body{width:${px(root.w)};min-height:${px(root.h)};position:relative;font-family:system-ui,sans-serif;-webkit-font-smoothing:antialiased}.cs-t>.cs-tx{display:block}[data-cs-reflow] .cs-g{display:none}[data-cs-reflow],[data-cs-reflow] *{-webkit-text-fill-color:currentcolor!important;text-decoration-color:currentcolor!important}[data-cs-reflow][data-auto="WIDTH_AND_HEIGHT"]{width:auto!important;height:auto!important}[data-cs-reflow][data-auto="HEIGHT"]{height:auto!important}</style></head><body>${defs}${body}</body></html>`;
  return { html, map, width: Math.round(root.w), height: Math.round(root.h), notes: [...notes] };
}

// ---------------------------------------------------------------- the layer tree the audit reads

const solidOf = (p: Paint) => ({ type: p.t, ...(p.on === false ? { visible: false } : {}), ...(p.o !== undefined ? { opacity: p.o } : {}), ...(p.c ? { color: { r: p.c[0], g: p.c[1], b: p.c[2], a: p.c[3] } } : p.stops?.length ? { color: { r: p.stops[0][1], g: p.stops[0][2], b: p.stops[0][3], a: p.stops[0][4] } } : {}) });
/** The audit's layer tree (absolute bounding boxes, the fields its checks read) from a scene. */
export function toLayerTree(root: FigNode): LayerNode {
  const go = (n: FigNode, parentM: Mat): LayerNode => {
    const M = mul(parentM, n.m);
    const corners = [apply(M, 0, 0), apply(M, n.w, 0), apply(M, 0, n.h), apply(M, n.w, n.h)];
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    const out: LayerNode = { id: n.id, name: n.name, type: n.type === 'GROUP' ? 'GROUP' : n.type, absoluteBoundingBox: box };
    if (n.visible === false) out.visible = false;
    if (n.opacity !== undefined) out.opacity = n.opacity;
    const fills = n.type === 'TEXT' ? n.text?.base.fills ?? n.fills : n.fills;
    if (fills?.length) out.fills = fills.map(solidOf);
    if (n.strokes?.length && n.stroke) { out.strokes = n.strokes.map(solidOf); out.strokeWeight = n.stroke.w; }
    if (n.radius !== undefined) out.cornerRadius = typeof n.radius === 'number' ? n.radius : Math.max(...n.radius);
    if (n.effects?.length) out.effects = n.effects.map((e) => e.t);
    if (n.text) {
      const b = n.text.base, size = b.size ?? 16;
      out.characters = n.text.chars.slice(0, 4000);
      out.style = { fontSize: size, fontWeight: b.weight ?? 400, ...(b.family ? { fontFamily: b.family } : {}), ...(n.text.baselines?.[0] ? { lineHeightPx: n.text.baselines[0].lh } : b.lh?.u === 'PIXELS' ? { lineHeightPx: b.lh.v } : {}), ...(b.ls?.v ? { letterSpacing: b.ls.u === 'PERCENT' ? (b.ls.v / 100) * size : b.ls.v } : {}), textAlignHorizontal: n.text.align };
    }
    if (n.layout) out.layout = { mode: n.layout.mode, gap: n.layout.gap, padding: n.layout.pad, primary: n.layout.primary, counter: n.layout.counter, ...(n.layout.wrap ? { wrap: true } : {}), sizing: [n.layout.primarySizing, n.layout.counterSizing] };
    if (n.constraints) out.constraints = { horizontal: n.constraints.h, vertical: n.constraints.v };
    if (n.component) { out.component = { name: n.component.name, ...(n.component.set ? { set: n.component.set } : {}), ...(n.component.props ? { props: n.component.props } : {}) }; if (n.component.main) out.componentId = n.component.main; }
    if (n.interactions?.length) out.interactions = n.interactions.map((i) => ({ trigger: { type: i.trigger }, actions: [{ type: i.url ? 'URL' : 'NODE', destinationId: i.dest ?? null, ...(i.nav ? { navigation: i.nav } : {}), ...(i.url ? { url: i.url } : {}) }] }));
    if (n.children?.length) out.children = n.children.map((c) => go(c, M));
    return out;
  };
  return go(root, [1, 0, 0, 0, 1, 0]);
}

/** Each layer's box relative to the root, as Figma has it (for checking the render). Rotated layers are skipped. */
export function expectedBoxes(root: FigNode): Map<string, { x: number; y: number; w: number; h: number; rotated: boolean }> {
  const out = new Map<string, { x: number; y: number; w: number; h: number; rotated: boolean }>();
  const go = (n: FigNode, M0: Mat, rot: boolean) => {
    const M = mul(M0, n.m); const r = rot || isRot(n.m);
    out.set(n.id, { x: M[2], y: M[5], w: n.w, h: n.h, rotated: r });
    if (!n.bool) n.children?.forEach((c) => go(c, M, r));
  };
  go(root, [1, 0, 0, 0, 1, 0], false);
  return out;
}
