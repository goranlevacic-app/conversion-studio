// The full scene of a frame for Conversion Studio's canvas (the app's src/figma/scene.ts FigNode shape):
// transforms, sizes, paints with image bytes, strokes, radii, effects, masks, Auto Layout and child
// sizing, constraints, min/max, text runs, and Figma's own outlines for vectors, boolean results,
// strokes and text (fillGeometry / strokeGeometry), so the app draws them exactly as Figma does.
type Mat = [number, number, number, number, number, number];
type RGBA = [number, number, number, number];
export interface SPaint { t: string; on?: false; o?: number; blend?: string; c?: RGBA; stops?: [number, number, number, number, number][]; m?: Mat; img?: { hash: string; mode: string; scale?: number; src?: string } }
export interface SNode { [k: string]: unknown; id: string; name: string; type: string; m: Mat; w: number; h: number; children?: SNode[] }

const mixed = (v: unknown) => typeof v === 'symbol';
const T = (t: Transform): Mat => [t[0][0], t[0][1], t[0][2], t[1][0], t[1][1], t[1][2]];
function inv(m: Mat): Mat { const [a, b, c, d, e, f] = m; const det = a * e - b * d || 1e-12; return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det]; }
const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2], a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5]];
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
const weightOf = (style: string) => WEIGHT.find(([re]) => re.test(style))?.[1] ?? 400;
const MAX_IMAGE = 8 * 1024 * 1024;

export interface SceneOpts { images: Map<string, string | null>; notes: Set<string>; budget: { n: number } }

async function imageSrc(hash: string, o: SceneOpts): Promise<string | undefined> {
  if (o.images.has(hash)) return o.images.get(hash) ?? undefined;
  let src: string | null = null;
  try {
    const img = figma.getImageByHash(hash); const bytes = img ? await img.getBytesAsync() : null;
    if (bytes && bytes.length <= MAX_IMAGE) src = `data:${bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x47 ? 'image/gif' : 'image/webp'};base64,${figma.base64Encode(bytes)}`;
    else if (bytes) o.notes.add('An image larger than 8 MB was left out');
  } catch { o.notes.add('An image couldn’t be read from the file'); }
  o.images.set(hash, src);
  return src ?? undefined;
}

async function paints(ps: readonly Paint[] | symbol | undefined, o: SceneOpts): Promise<SPaint[] | undefined> {
  if (!ps || mixed(ps)) return undefined;
  const out: SPaint[] = [];
  for (const p of ps as readonly Paint[]) {
    const x: SPaint = { t: p.type };
    if (p.visible === false) x.on = false;
    if (p.opacity !== undefined && p.opacity !== 1) x.o = p.opacity;
    if (p.blendMode && p.blendMode !== 'NORMAL') x.blend = p.blendMode;
    if (p.type === 'SOLID') x.c = [p.color.r, p.color.g, p.color.b, 1];
    else if (p.type.startsWith('GRADIENT_')) { const g = p as GradientPaint; x.stops = g.gradientStops.map((s) => [s.position, s.color.r, s.color.g, s.color.b, s.color.a]); x.m = T(g.gradientTransform); }
    else if (p.type === 'IMAGE') {
      const i = p as ImagePaint;
      x.img = { hash: i.imageHash ?? '', mode: i.scaleMode, ...(i.scalingFactor ? { scale: i.scalingFactor } : {}) };
      if (i.imageTransform) x.m = T(i.imageTransform);
      if (i.imageHash) { const src = await imageSrc(i.imageHash, o); if (src) x.img.src = src; }
      if (i.filters && Object.values(i.filters).some((v) => typeof v === 'number' && v !== 0)) o.notes.add('Image adjustments (exposure, contrast and the like) are not applied');
    }
    out.push(x);
  }
  return out;
}
const geo = (g: readonly VectorPath[] | undefined) => (g ?? []).map((p) => ({ d: p.data, rule: p.windingRule === 'EVENODD' ? 'evenodd' : 'nonzero' }));

/** One node and its children. `parentAbs` is the parent's absolute transform. */
export async function sceneOf(n: SceneNode, parentAbs: Mat, o: SceneOpts, isRoot = false): Promise<SNode | null> {
  if (--o.budget.n < 0) return null;
  const abs: Mat = 'absoluteTransform' in n ? T(n.absoluteTransform) : [1, 0, 0, 0, 1, 0];
  const m = isRoot ? ([abs[0], abs[1], 0, abs[3], abs[4], 0] as Mat) : mul(inv(parentAbs), abs);
  const typeMap: Record<string, string> = { COMPONENT_SET: 'FRAME', REGULAR_POLYGON: 'POLYGON' };
  const out: SNode = { id: n.id, name: n.name, type: typeMap[n.type] ?? n.type, m: m.map(r3) as Mat, w: 'width' in n ? n.width : 0, h: 'height' in n ? n.height : 0 };
  if (!n.visible) out.visible = false;
  if ('opacity' in n && n.opacity < 1) out.opacity = n.opacity;
  if ('blendMode' in n && !['PASS_THROUGH', 'NORMAL'].includes(n.blendMode)) out.blend = n.blendMode;
  if ('fills' in n) { const f = await paints(n.fills as readonly Paint[], o); if (f?.length) out.fills = f; }
  const vectorish = ['VECTOR', 'STAR', 'POLYGON', 'REGULAR_POLYGON', 'LINE', 'BOOLEAN_OPERATION'].includes(n.type) || (n.type === 'ELLIPSE' && 'arcData' in n && (n.arcData.endingAngle - n.arcData.startingAngle < Math.PI * 2 - 1e-3 || n.arcData.innerRadius > 0));
  if ('strokes' in n && n.strokes.length && 'strokeWeight' in n) {
    const s = await paints(n.strokes, o);
    if (s?.some((p) => p.on !== false)) {
      out.strokes = s;
      const sw = n.strokeWeight;
      out.stroke = { w: mixed(sw) ? ('strokeTopWeight' in n ? n.strokeTopWeight : 1) : sw, align: n.strokeAlign, ...('strokeTopWeight' in n && mixed(sw) ? { sides: [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight] } : {}), ...('dashPattern' in n && n.dashPattern.length ? { dash: [...n.dashPattern] } : {}) };
      // Figma's outline of the stroke, to fill: exact for any alignment, cap, join and dash.
      if (vectorish && 'strokeGeometry' in n && n.strokeGeometry.length) out.strokeOutline = n.strokeGeometry.map((p) => p.data).join('');
    }
  }
  if ('cornerRadius' in n) {
    if (mixed(n.cornerRadius) && 'topLeftRadius' in n) out.radius = [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius];
    else if (typeof n.cornerRadius === 'number' && n.cornerRadius) out.radius = n.cornerRadius;
    if ('cornerSmoothing' in n && n.cornerSmoothing && out.radius) { out.smoothing = n.cornerSmoothing; o.notes.add('Smoothed (squircle) corners are drawn as ordinary rounded corners'); }
  }
  if ('effects' in n && n.effects.length) out.effects = n.effects.filter((e) => e.visible).map((e) => ({ t: e.type === 'LAYER_BLUR' ? 'FOREGROUND_BLUR' : e.type, r: 'radius' in e ? e.radius : 0, ...('color' in e ? { c: [e.color.r, e.color.g, e.color.b, e.color.a] } : {}), ...('offset' in e ? { x: e.offset.x, y: e.offset.y } : {}), ...('spread' in e && e.spread ? { s: e.spread } : {}) }));
  if ('clipsContent' in n && n.clipsContent) out.clip = true;
  if ('isMask' in n && n.isMask) out.mask = 'maskType' in n ? n.maskType : 'ALPHA';
  if (vectorish && 'fillGeometry' in n) { const g = geo(n.fillGeometry); if (g.length) out.paths = g; }
  if (n.type === 'BOOLEAN_OPERATION') out.bool = n.booleanOperation === 'EXCLUDE' ? 'XOR' : n.booleanOperation;
  if (n.type === 'TEXT') {
    const t = n as TextNode;
    const segs = t.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'letterSpacing', 'lineHeight', 'textDecoration', 'textCase', 'hyperlink']);
    const st = async (s: (typeof segs)[number]) => ({ family: s.fontName.family, style: s.fontName.style, weight: weightOf(s.fontName.style), ...(/italic|oblique/i.test(s.fontName.style) ? { italic: true } : {}), size: s.fontSize, lh: s.lineHeight.unit === 'AUTO' ? { v: 100, u: 'PERCENT' } : { v: s.lineHeight.value, u: s.lineHeight.unit }, ls: { v: s.letterSpacing.value, u: s.letterSpacing.unit }, ...(s.textDecoration !== 'NONE' ? { deco: s.textDecoration } : {}), ...(s.textCase !== 'ORIGINAL' ? { case: s.textCase } : {}), fills: await paints(s.fills, o), ...(s.hyperlink?.type === 'URL' ? { link: s.hyperlink.value } : {}) });
    const base = segs.length ? await st(segs[0]) : {};
    const runs = [];
    for (const s of segs.slice(1)) runs.push({ s: s.start, e: s.end, st: await st(s) });
    if (segs.length > 1) runs.unshift({ s: segs[0].start, e: segs[0].end, st: base });
    const oneFill = new Set(segs.map((s) => JSON.stringify(s.fills))).size <= 1;
    out.text = { chars: t.characters, base, runs: segs.length > 1 ? runs : [], align: t.textAlignHorizontal, valign: t.textAlignVertical, auto: t.textAutoResize === 'TRUNCATE' ? 'NONE' : t.textAutoResize, ...(t.paragraphSpacing ? { paraSpacing: t.paragraphSpacing } : {}), ...(t.paragraphIndent ? { paraIndent: t.paragraphIndent } : {}), ...('textTruncation' in t && t.textTruncation === 'ENDING' ? { truncate: true, ...(t.maxLines ? { maxLines: t.maxLines } : {}) } : {}),
      // Figma's own glyph outlines; one colour per text layer (mixed colours use live text instead).
      ...(oneFill && !t.hasMissingFont && t.fillGeometry.length ? { glyphs: [{ d: t.fillGeometry.map((p) => p.data).join('') }] } : {}) };
  }
  if ('layoutMode' in n && n.layoutMode !== 'NONE') {
    const f = n as FrameNode;
    out.layout = { mode: f.layoutMode, gap: f.itemSpacing, pad: [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft], primary: f.primaryAxisAlignItems, counter: f.counterAxisAlignItems, primarySizing: f.primaryAxisSizingMode === 'AUTO' ? 'RESIZE_TO_FIT' : 'FIXED', counterSizing: f.counterAxisSizingMode === 'AUTO' ? 'RESIZE_TO_FIT' : 'FIXED', ...(f.layoutWrap === 'WRAP' ? { wrap: true, counterGap: f.counterAxisSpacing ?? 0 } : {}), ...(f.itemReverseZIndex ? { reverseZ: true } : {}), ...(f.strokesIncludedInLayout ? { strokesInLayout: true } : {}) };
  }
  if ('layoutGrow' in n) {
    const item: Record<string, unknown> = {};
    if (n.layoutGrow) item.grow = n.layoutGrow;
    if ('layoutAlign' in n && n.layoutAlign === 'STRETCH') item.self = 'STRETCH';
    if ('layoutPositioning' in n && n.layoutPositioning === 'ABSOLUTE') item.absolute = true;
    if (Object.keys(item).length) out.item = item;
  }
  if ('constraints' in n) out.constraints = { h: n.constraints.horizontal, v: n.constraints.vertical };
  if ('minWidth' in n) { const mn = [n.minWidth, n.minHeight], mx = [n.maxWidth, n.maxHeight]; if (mn.some((v) => v)) out.min = mn; if (mx.some((v) => v)) out.max = mx; }
  if (n.type === 'ELLIPSE' && n.arcData) out.arc = { start: n.arcData.startingAngle, end: n.arcData.endingAngle, inner: n.arcData.innerRadius };
  if (n.type === 'STAR') { out.points = n.pointCount; out.starInner = n.innerRadius; }
  if (n.type === 'POLYGON') out.points = n.pointCount;
  if (n.type === 'INSTANCE') {
    try { const main = await n.getMainComponentAsync(); if (main) { const props: Record<string, string> = {}; for (const [k, v] of Object.entries(n.componentProperties ?? {})) props[k.split('#')[0]] = String(v.value); out.component = { name: main.name, main: main.id, ...(main.parent?.type === 'COMPONENT_SET' ? { set: main.parent.name } : {}), props }; } } catch { /* a library component that isn't available */ }
  }
  if (n.type === 'COMPONENT') out.component = { name: n.name, ...(n.parent?.type === 'COMPONENT_SET' ? { set: n.parent.name } : {}) };
  if ('children' in n) {
    const kids: SNode[] = [];
    for (const c of n.children) { const k = await sceneOf(c, abs, o); if (k) kids.push(k); }
    if (kids.length) out.children = kids;
  }
  return out;
}
