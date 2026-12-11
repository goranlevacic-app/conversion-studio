// Checks a scene that arrives from outside this app (the plugin's postMessage or an export file) before
// it is stored or rendered: known fields only, numbers finite, strings bounded, path data and image
// sources restricted to what they should contain.
import type { Effect, FigNode, Mat, Paint, TextData, TextStyle } from './scene';

type O = Record<string, unknown>;
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v: unknown, max = 64): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const PATH = /^[MLHVCSQTAZmlhvcsqtaz0-9eE.,\s+-]*$/;
const path = (v: unknown) => { const s = str(v, 400000); return PATH.test(s) ? s : ''; };
const SRC = /^(data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'()<>\\]+)$/;
const mat = (v: unknown): Mat => { const a = arr(v, 6); return a.length === 6 ? (a.map((x, i) => num(x, i === 0 || i === 4 ? 1 : 0)) as Mat) : [1, 0, 0, 0, 1, 0]; };
const rgba = (v: unknown) => { const a = arr(v, 4); return a.length === 4 ? (a.map((x) => Math.min(1, Math.max(0, num(x)))) as [number, number, number, number]) : undefined; };

function paint(v: unknown): Paint | null {
  const p = v as O; if (!p || typeof p !== 'object') return null;
  const out: Paint = { t: str(p.t, 30) };
  if (p.on === false) out.on = false;
  if (typeof p.o === 'number') out.o = Math.min(1, Math.max(0, p.o));
  if (p.blend) out.blend = str(p.blend, 20);
  const c = rgba(p.c); if (c) out.c = c;
  if (Array.isArray(p.stops)) out.stops = arr(p.stops, 32).map((s) => { const a = arr(s, 5).map((x) => num(x)); return [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0, a[4] ?? 1] as [number, number, number, number, number]; });
  if (p.m) out.m = mat(p.m);
  const i = p.img as O | undefined;
  if (i && typeof i === 'object') { const s = str(i.src, 30_000_000); out.img = { hash: str(i.hash, 80).replace(/[^\w]/g, ''), mode: str(i.mode, 10) || 'FILL', ...(typeof i.scale === 'number' ? { scale: num(i.scale, 1) } : {}), ...(typeof i.w === 'number' ? { w: num(i.w), h: num(i.h) } : {}), ...(SRC.test(s) ? { src: s } : {}) }; }
  return out;
}
const paints = (v: unknown) => arr(v, 16).map(paint).filter((x): x is Paint => !!x);
function style(v: unknown): TextStyle {
  const s = (v ?? {}) as O; const out: TextStyle = {};
  if (s.family) out.family = str(s.family, 80); if (s.style) out.style = str(s.style, 60);
  if (typeof s.weight === 'number') out.weight = Math.min(1000, Math.max(1, s.weight));
  if (s.italic === true) out.italic = true; if (typeof s.size === 'number') out.size = Math.min(2000, Math.max(0, s.size));
  for (const k of ['lh', 'ls'] as const) { const x = s[k] as O | undefined; if (x && typeof x === 'object') out[k] = { v: num(x.v), u: str(x.u, 12) }; }
  if (s.deco) out.deco = str(s.deco, 20); if (s.case) out.case = str(s.case, 20);
  if (s.fills) out.fills = paints(s.fills); if (s.link) out.link = str(s.link, 500);
  return out;
}
function text(v: unknown): TextData {
  const t = v as O;
  const out: TextData = { chars: str(t.chars, 20000), base: style(t.base), runs: arr(t.runs, 2000).map((r) => { const x = r as O; return { s: num(x.s), e: num(x.e), st: style(x.st) }; }), align: str(t.align, 12) || 'LEFT', valign: str(t.valign, 12) || 'TOP', auto: str(t.auto, 20) || 'NONE' };
  if (typeof t.paraSpacing === 'number') out.paraSpacing = t.paraSpacing; if (typeof t.paraIndent === 'number') out.paraIndent = t.paraIndent;
  if (t.truncate === true) out.truncate = true; if (typeof t.maxLines === 'number') out.maxLines = t.maxLines;
  if (Array.isArray(t.baselines)) out.baselines = arr(t.baselines, 2000).map((b) => { const x = b as O; return { x: num(x.x), y: num(x.y), w: num(x.w), lineY: num(x.lineY), lh: num(x.lh), first: num(x.first), end: num(x.end) }; });
  if (Array.isArray(t.glyphs)) out.glyphs = arr(t.glyphs, 200).map((g) => { const x = g as O; return { d: path(x.d), ...(x.fills ? { fills: paints(x.fills) } : {}) }; });
  return out;
}
export function sanitizeScene(v: unknown, budget: { n: number }, depth = 0): FigNode | null {
  const o = v as O; if (!o || typeof o !== 'object' || depth > 80 || --budget.n < 0) return null;
  const n: FigNode = { id: str(o.id, 200), name: str(o.name, 200), type: str(o.type, 30) || 'FRAME', m: mat(o.m), w: Math.max(0, num(o.w)), h: Math.max(0, num(o.h)) };
  if (o.visible === false) n.visible = false;
  if (typeof o.opacity === 'number') n.opacity = Math.min(1, Math.max(0, o.opacity));
  if (o.blend) n.blend = str(o.blend, 20);
  if (o.fills) n.fills = paints(o.fills); if (o.strokes) n.strokes = paints(o.strokes);
  const st = o.stroke as O | undefined;
  if (st && typeof st === 'object') n.stroke = { w: num(st.w), align: (['INSIDE', 'CENTER', 'OUTSIDE'].includes(st.align as string) ? st.align : 'CENTER') as 'INSIDE', ...(Array.isArray(st.sides) ? { sides: arr(st.sides, 4).map((x) => num(x)) as [number, number, number, number] } : {}), ...(Array.isArray(st.dash) ? { dash: arr(st.dash, 16).map((x) => num(x)) } : {}), ...(st.cap ? { cap: str(st.cap, 30) } : {}), ...(st.join ? { join: str(st.join, 20) } : {}) };
  if (typeof o.radius === 'number') n.radius = o.radius; else if (Array.isArray(o.radius)) n.radius = arr(o.radius, 4).map((x) => num(x)) as [number, number, number, number];
  if (Array.isArray(o.effects)) n.effects = arr(o.effects, 16).map((e) => { const x = e as O; const c = rgba(x.c); return { t: str(x.t, 30), r: num(x.r), ...(c ? { c } : {}), x: num(x.x), y: num(x.y), s: num(x.s) } as Effect; });
  if (o.clip === true) n.clip = true;
  if (o.mask) n.mask = (['ALPHA', 'OUTLINE', 'LUMINANCE'].includes(o.mask as string) ? o.mask : 'ALPHA') as 'ALPHA';
  if (Array.isArray(o.paths)) n.paths = arr(o.paths, 400).map((p) => { const x = p as O; return { d: path(x.d), rule: (x.rule === 'evenodd' ? 'evenodd' : 'nonzero') as 'nonzero', ...(x.fills ? { fills: paints(x.fills) } : {}) }; });
  if (o.strokePath) n.strokePath = path(o.strokePath);
  if (o.strokeOutline) n.strokeOutline = path(o.strokeOutline);
  if (o.bool) n.bool = (['UNION', 'INTERSECT', 'SUBTRACT', 'XOR'].includes(o.bool as string) ? o.bool : 'UNION') as 'UNION';
  if (o.text) n.text = text(o.text);
  const L = o.layout as O | undefined;
  if (L && typeof L === 'object') n.layout = { mode: (['HORIZONTAL', 'VERTICAL', 'GRID'].includes(L.mode as string) ? L.mode : 'HORIZONTAL') as 'HORIZONTAL', gap: num(L.gap), pad: (arr(L.pad, 4).map((x) => num(x)).concat([0, 0, 0, 0]).slice(0, 4)) as [number, number, number, number], primary: str(L.primary, 20) || 'MIN', counter: str(L.counter, 20) || 'MIN', primarySizing: str(L.primarySizing, 40) || 'FIXED', counterSizing: str(L.counterSizing, 40) || 'FIXED', ...(L.wrap === true ? { wrap: true, counterGap: num(L.counterGap) } : {}), ...(L.reverseZ === true ? { reverseZ: true } : {}) };
  const it = o.item as O | undefined;
  if (it && typeof it === 'object') n.item = { ...(typeof it.grow === 'number' ? { grow: it.grow } : {}), ...(it.self ? { self: str(it.self, 20) } : {}), ...(it.absolute === true ? { absolute: true } : {}) };
  const c = o.constraints as O | undefined; if (c && typeof c === 'object') n.constraints = { h: str(c.h, 20), v: str(c.v, 20) };
  const mm = (x: unknown) => { const a = arr(x, 2); return a.length === 2 ? (a.map((y) => (typeof y === 'number' && Number.isFinite(y) ? y : null)) as [number | null, number | null]) : undefined; };
  const mn = mm(o.min), mx = mm(o.max); if (mn) n.min = mn; if (mx) n.max = mx;
  const cm = o.component as O | undefined;
  if (cm && typeof cm === 'object') { const props: Record<string, string> = {}; for (const [k, x] of Object.entries((cm.props as O) ?? {}).slice(0, 20)) props[k.slice(0, 40)] = str(x, 80); n.component = { name: str(cm.name, 120), ...(cm.set ? { set: str(cm.set, 120) } : {}), ...(Object.keys(props).length ? { props } : {}), ...(cm.main ? { main: str(cm.main, 80) } : {}) }; }
  if (Array.isArray(o.children)) { const kids = o.children.map((k) => sanitizeScene(k, budget, depth + 1)).filter((x): x is FigNode => !!x); if (kids.length) n.children = kids; }
  return n;
}
