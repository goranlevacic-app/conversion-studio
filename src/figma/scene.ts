// The design as Figma describes it, read from Figma's own data with nothing reinterpreted: every layer
// with its transform relative to its parent, size, paints, strokes, effects, Auto Layout settings,
// constraints, text runs with Figma's own line breaks and glyph outlines, vector outlines, masks,
// boolean operations, components and instances. `render.ts` turns it into editable HTML.
//
// Read from the clipboard (Figma's "fig-kiwi" NodeChange records) or from the plugin. Formats are
// undocumented; the field names are those of the schema that travels with each clipboard.

export type RGBA = [number, number, number, number];
export type Mat = [number, number, number, number, number, number]; // m00 m01 m02 m10 m11 m12

export interface Paint {
  t: 'SOLID' | 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL' | 'GRADIENT_ANGULAR' | 'GRADIENT_DIAMOND' | 'IMAGE' | string;
  on?: false; o?: number; blend?: string;
  c?: RGBA;
  /** Gradient stops [position, r, g, b, a]; m maps the layer's unit square to gradient space. */
  stops?: [number, number, number, number, number][]; m?: Mat;
  /** Image fills: Figma's image hash (hex) and how the image is placed. `src` is filled in when the bytes are available. */
  img?: { hash: string; mode: 'FILL' | 'FIT' | 'TILE' | 'STRETCH' | string; scale?: number; rot?: number; w?: number; h?: number; src?: string; filters?: boolean };
}
export interface Effect { t: 'DROP_SHADOW' | 'INNER_SHADOW' | 'FOREGROUND_BLUR' | 'BACKGROUND_BLUR' | string; c?: RGBA; x?: number; y?: number; r: number; s?: number; blend?: string; behind?: boolean }
export interface Stroke { w: number; align: 'INSIDE' | 'CENTER' | 'OUTSIDE'; sides?: [number, number, number, number]; dash?: number[]; cap?: string; join?: string }
export interface TextStyle {
  family?: string; style?: string; weight?: number; italic?: boolean; size?: number;
  lh?: { v: number; u: string }; ls?: { v: number; u: string };
  deco?: string; case?: string; fills?: Paint[]; link?: string;
}
export interface TextData {
  chars: string; base: TextStyle;
  runs: { s: number; e: number; st: TextStyle }[];
  align: string; valign: string; auto: 'NONE' | 'WIDTH_AND_HEIGHT' | 'HEIGHT' | string;
  paraSpacing?: number; paraIndent?: number; truncate?: boolean; maxLines?: number;
  lines?: { type: string; level: number }[];
  /** Figma's own line layout: each line's baseline position, width and character range. */
  baselines?: { x: number; y: number; w: number; lineY: number; lh: number; first: number; end: number }[];
  /** Figma's glyph outlines as SVG path data in the layer's coordinates, grouped by text style. */
  glyphs?: { d: string; fills?: Paint[] }[];
}
export interface Layout {
  mode: 'HORIZONTAL' | 'VERTICAL' | 'GRID'; gap: number; counterGap?: number; pad: [number, number, number, number];
  primary: string; counter: string; primarySizing: string; counterSizing: string; wrap?: boolean; reverseZ?: boolean; strokesInLayout?: boolean;
}
export interface FigNode {
  id: string; name: string; type: string;
  visible?: false; opacity?: number; blend?: string; locked?: true;
  /** Transform relative to the parent: [m00, m01, m02, m10, m11, m12]. */
  m: Mat; w: number; h: number;
  fills?: Paint[]; strokes?: Paint[]; stroke?: Stroke;
  radius?: number | [number, number, number, number]; smoothing?: number;
  effects?: Effect[];
  clip?: boolean; mask?: 'ALPHA' | 'OUTLINE' | 'LUMINANCE';
  /** Vector outlines (layer coordinates) with their winding rule; per-region fills where the vector has them. */
  paths?: { d: string; rule: 'nonzero' | 'evenodd'; fills?: Paint[] }[];
  /** Open or closed vector strokes as path data (layer coordinates). */
  strokePath?: string;
  /** Figma's outline of the stroke (plugin), filled with the stroke paints: exact for any alignment, cap, join and dash. */
  strokeOutline?: string;
  bool?: 'UNION' | 'INTERSECT' | 'SUBTRACT' | 'XOR';
  arc?: { start: number; end: number; inner: number };
  points?: number; starInner?: number;
  text?: TextData;
  layout?: Layout;
  /** As a child of an Auto Layout frame. */
  item?: { grow?: number; self?: string; absolute?: boolean };
  constraints?: { h: string; v: string };
  min?: [number | null, number | null]; max?: [number | null, number | null];
  component?: { name: string; set?: string; props?: Record<string, string>; main?: string; key?: string };
  interactions?: { trigger: string; dest?: string; url?: string; nav?: string }[];
  children?: FigNode[];
}

/** What a reader couldn't carry over, by kind, with the layers it concerns. */
export interface Gaps { add(kind: string, layer: string): void; list(): { kind: string; layers: string[] }[] }
export function gaps(): Gaps {
  const m = new Map<string, Set<string>>();
  return { add: (k, l) => { const s = m.get(k) ?? new Set(); s.add(l); m.set(k, s); }, list: () => [...m].map(([kind, s]) => ({ kind, layers: [...s].slice(0, 12) })) };
}

// ---------------------------------------------------------------- reading Figma's NodeChange records

type Guid = { sessionID: number; localID: number };
type K = Record<string, any>; // a NodeChange record (fields as in the clipboard's schema)
const gid = (g?: Guid) => (g ? `${g.sessionID}:${g.localID}` : '');
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const matOf = (t?: K): Mat => (t ? [t.m00 ?? 1, t.m01 ?? 0, t.m02 ?? 0, t.m10 ?? 0, t.m11 ?? 1, t.m12 ?? 0] : [1, 0, 0, 0, 1, 0]);
const colorOf = (c?: K): RGBA | undefined => (c ? [c.r ?? 0, c.g ?? 0, c.b ?? 0, c.a ?? 1] : undefined);
const WEIGHTS: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
export const weightOf = (style = '') => WEIGHTS.find(([r]) => r.test(style))?.[1] ?? 400;

/** The path commands of a Figma geometry blob (0 close, 1 move, 2 line, 3 quad, 4 cubic; float32 pairs). */
export function blobToPath(blob: Uint8Array, map: (x: number, y: number) => [number, number] = (x, y) => [x, y]): string {
  const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const out: string[] = []; let o = 0;
  const N = [0, 1, 1, 2, 3];
  while (o < blob.length) {
    const c = blob[o]; const n = N[c];
    if (n === undefined || o + 1 + n * 8 > blob.length) break;
    o++;
    const pts: string[] = [];
    for (let k = 0; k < n; k++) { const [x, y] = map(v.getFloat32(o, true), v.getFloat32(o + 4, true)); pts.push(`${r3(x)} ${r3(y)}`); o += 8; }
    out.push('ZMLQC'[c] + (pts.length ? pts.join(' ') : ''));
  }
  // A leading close (Figma writes one) means nothing.
  while (out[0] === 'Z') out.shift();
  return out.join('');
}

/** A vector network blob (vertices, segments with tangents, regions of segment loops) as SVG path data. */
export function networkToPaths(blob: Uint8Array, styles: K[] | undefined, sx: number, sy: number, paintOf: (p: K[]) => Paint[]): { regions: { d: string; rule: 'nonzero' | 'evenodd'; fills?: Paint[] }[]; stroke: string } {
  const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  let o = 0; const u32 = () => { const x = v.getUint32(o, true); o += 4; return x; }; const f32 = () => { const x = v.getFloat32(o, true); o += 4; return x; };
  const nv = u32(), ns = u32(), nr = u32();
  const byStyle = new Map((styles ?? []).map((s) => [s.styleID as number, s]));
  const vs: [number, number][] = [];
  for (let i = 0; i < nv; i++) { u32(); vs.push([f32() * sx, f32() * sy]); }
  const segs: { a: number; ta: [number, number]; b: number; tb: [number, number] }[] = [];
  for (let i = 0; i < ns; i++) { u32(); const a = u32(); const ta: [number, number] = [f32() * sx, f32() * sy]; const b = u32(); const tb: [number, number] = [f32() * sx, f32() * sy]; segs.push({ a, ta, b, tb }); }
  const P = (p: [number, number]) => `${r3(p[0])} ${r3(p[1])}`;
  const segPath = (s: (typeof segs)[number], rev: boolean) => {
    const [a, ta, b, tb] = rev ? [s.b, s.tb, s.a, s.ta] : [s.a, s.ta, s.b, s.tb];
    const A = vs[a], B = vs[b];
    if (!ta[0] && !ta[1] && !tb[0] && !tb[1]) return { from: a, to: b, d: `L${P(B)}` };
    return { from: a, to: b, d: `C${P([A[0] + ta[0], A[1] + ta[1]])} ${P([B[0] + tb[0], B[1] + tb[1]])} ${P(B)}` };
  };
  const regions: { d: string; rule: 'nonzero' | 'evenodd'; fills?: Paint[] }[] = [];
  for (let i = 0; i < nr; i++) {
    const word = u32(); const loops = u32(); let d = '';
    for (let l = 0; l < loops; l++) {
      const n = u32(); const idx: number[] = []; for (let k = 0; k < n; k++) idx.push(u32());
      let cur = -1;
      idx.forEach((si, k) => {
        const s = segs[si]; if (!s) return;
        let rev = cur !== -1 ? s.a !== cur : false;
        if (k === 0 && idx.length > 1) { const nx = segs[idx[1]]; if (nx && (s.a === nx.a || s.a === nx.b) && s.b !== nx.a && s.b !== nx.b) rev = true; }
        const p = segPath(s, rev);
        if (k === 0) d += `M${P(vs[p.from])}`;
        d += p.d; cur = p.to;
      });
      d += 'Z';
    }
    const st = byStyle.get(word >>> 1);
    regions.push({ d, rule: (word & 1) === 1 ? 'nonzero' : 'evenodd', ...(st?.fillPaints ? { fills: paintOf(st.fillPaints) } : {}) });
  }
  // The stroke follows every segment, chained where they meet.
  let stroke = '', cur = -1;
  for (const s of segs) { const p = segPath(s, false); if (s.a !== cur) stroke += `M${P(vs[s.a])}`; stroke += p.d; cur = s.b; }
  return { regions, stroke };
}

const TYPE: Record<string, string> = { ROUNDED_RECTANGLE: 'RECTANGLE', SYMBOL: 'COMPONENT', REGULAR_POLYGON: 'POLYGON' };
const BOOL: Record<string, FigNode['bool']> = { UNION: 'UNION', INTERSECT: 'INTERSECT', SUBTRACT: 'SUBTRACT', XOR: 'XOR', EXCLUDE: 'XOR' };

export interface Source {
  nodes: K[]; blobs: Uint8Array[];
  /** Image bytes by hash where the source carries them (plugin, .fig, or an image in the clipboard). */
  images?: Map<string, string>;
}

/** Reads the pasted top-level layers as FigNode trees. Positions of the top layers are reset to 0,0. */
export function readScene(src: Source, g: Gaps = gaps()): FigNode[] {
  const { nodes, blobs } = src;
  const byId = new Map<string, K>(); const byKey = new Map<string, K>();
  for (const n of nodes) if (n.guid) { byId.set(gid(n.guid), n); if (n.overrideKey) byKey.set(gid(n.overrideKey), n); }
  const kids = new Map<string, K[]>();
  for (const n of nodes) { const p = gid(n.parentIndex?.guid); if (p) { const l = kids.get(p) ?? []; l.push(n); kids.set(p, l); } }
  for (const l of kids.values()) l.sort((a, b) => ((a.parentIndex?.position ?? '') < (b.parentIndex?.position ?? '') ? -1 : 1));
  const keyOf = (n: K) => gid(n.overrideKey ?? n.guid);
  // Component property definitions, for defaults where an instance doesn't assign a value.
  const propDefs = new Map<string, K>();
  for (const n of nodes) for (const d of n.componentPropDefs ?? []) if (d.id) propDefs.set(gid(d.id), d);

  const paintsOf = (ps: K[] | undefined, layer: string): Paint[] => (ps ?? []).map((p) => {
    const out: Paint = { t: p.type };
    if (p.visible === false) out.on = false;
    if (p.opacity !== undefined && p.opacity !== 1) out.o = p.opacity;
    if (p.blendMode && p.blendMode !== 'NORMAL') out.blend = p.blendMode;
    if (p.color) out.c = colorOf(p.color);
    if (p.stops) out.stops = p.stops.map((s: K) => [s.position ?? 0, ...(colorOf(s.color) ?? [0, 0, 0, 1])] as [number, number, number, number, number]);
    if (p.transform) out.m = matOf(p.transform);
    if (p.type === 'IMAGE') {
      const h = p.image?.hash instanceof Uint8Array ? hex(p.image.hash) : typeof p.image?.hash === 'string' ? p.image.hash : '';
      out.img = { hash: h, mode: p.imageScaleMode ?? 'FILL', ...(p.scale !== undefined && p.scale !== 1 ? { scale: p.scale } : {}), ...(p.rotation ? { rot: p.rotation } : {}), ...(p.originalImageWidth ? { w: p.originalImageWidth, h: p.originalImageHeight } : {}) };
      const blob = p.image?.dataBlob !== undefined ? blobs[p.image.dataBlob] : undefined;
      const fromSrc = src.images?.get(h);
      if (fromSrc) out.img.src = fromSrc;
      else if (blob?.length) out.img.src = dataUrl(blob);
      if (p.paintFilter && Object.values(p.paintFilter).some((x) => typeof x === 'number' && x !== 0)) { out.img.filters = true; g.add('Image adjustments (exposure, contrast and the like) are not applied', layer); }
      if (!out.img.src) g.add('Image not included in the copy', layer);
    }
    if (/^(PATTERN|NOISE|TEXTURE|EMOJI|VIDEO)/.test(p.type)) g.add(`${p.type.toLowerCase()} paint not supported`, layer);
    return out;
  });

  const effectsOf = (es: K[] | undefined, layer: string): Effect[] => (es ?? []).filter((e) => e.visible !== false).map((e) => {
    if (!/SHADOW|BLUR/.test(e.type)) g.add(`${String(e.type).toLowerCase()} effect not supported`, layer);
    if (e.type === 'DROP_SHADOW' && e.showShadowBehindNode) g.add('“Show behind transparent areas” on a shadow is not reproduced', layer);
    return { t: e.type, r: e.radius ?? 0, ...(e.color ? { c: colorOf(e.color) } : {}), ...(e.offset ? { x: e.offset.x, y: e.offset.y } : {}), ...(e.spread ? { s: e.spread } : {}), ...(e.blendMode && e.blendMode !== 'NORMAL' ? { blend: e.blendMode } : {}) };
  });

  const styleOf = (k: K, layer: string): TextStyle => {
    const st: TextStyle = {};
    if (k.fontName) { st.family = k.fontName.family; st.style = k.fontName.style; st.weight = weightOf(k.fontName.style); if (/italic|oblique/i.test(k.fontName.style ?? '')) st.italic = true; }
    if (k.fontSize !== undefined) st.size = k.fontSize;
    if (k.lineHeight) st.lh = { v: k.lineHeight.value, u: k.lineHeight.units };
    if (k.letterSpacing) st.ls = { v: k.letterSpacing.value, u: k.letterSpacing.units };
    if (k.textDecoration && k.textDecoration !== 'NONE') st.deco = k.textDecoration;
    if (k.textCase && k.textCase !== 'ORIGINAL') st.case = k.textCase;
    if (k.fillPaints) st.fills = paintsOf(k.fillPaints, layer);
    if (k.hyperlink?.url) st.link = k.hyperlink.url;
    if (k.fontVariations?.length) g.add('Variable font axes are not applied', layer);
    return st;
  };

  const textOf = (k: K, layer: string): TextData => {
    const td = k.textData ?? {}; const dt = k.derivedTextData ?? td;
    const chars: string = td.characters ?? '';
    const base = styleOf(k, layer);
    const table = new Map<number, K>((td.styleOverrideTable ?? []).map((s: K) => [s.styleID, s]));
    const ids: number[] = td.characterStyleIDs ?? [];
    const runs: TextData['runs'] = [];
    for (let i = 0; i < ids.length;) { const id = ids[i]; let j = i; while (j < ids.length && ids[j] === id) j++; if (id && table.has(id)) runs.push({ s: i, e: j, st: styleOf(table.get(id)!, layer) }); i = j; }
    // Figma's layout belongs to these exact characters: an override that changed the text without new
    // layout data (or data from another version) leaves outlines for other text, so they aren't used.
    const lastEnd = Math.max(0, ...(dt.baselines ?? []).map((b: K) => b.endCharacter ?? 0));
    const fresh = !!dt.baselines?.length && Math.abs(lastEnd - chars.length) <= 1 && (dt.glyphs ?? []).every((gl: K) => (gl.firstCharacter ?? 0) < Math.max(1, chars.length));
    if (dt.baselines?.length && !fresh) g.add('Figma’s text layout didn’t match the text (an override without layout data): drawn with the installed font', layer);
    const t: TextData = { chars, base, runs, align: k.textAlignHorizontal ?? 'LEFT', valign: k.textAlignVertical ?? 'TOP', auto: k.textAutoResize ?? 'NONE' };
    if (k.paragraphSpacing) t.paraSpacing = k.paragraphSpacing;
    if (k.paragraphIndent) t.paraIndent = k.paragraphIndent;
    if (k.textTruncation === 'ENDING') { t.truncate = true; if (k.maxLines) t.maxLines = k.maxLines; }
    if (td.lines?.some((l: K) => l.lineType && l.lineType !== 'PLAIN')) t.lines = td.lines.map((l: K) => ({ type: l.lineType ?? 'PLAIN', level: l.indentationLevel ?? 0 }));
    if (fresh) t.baselines = dt.baselines.map((b: K) => ({ x: r3(b.position?.x ?? 0), y: r3(b.position?.y ?? 0), w: r3(b.width ?? 0), lineY: r3(b.lineY ?? 0), lh: r3(b.lineHeight ?? 0), first: b.firstCharacter ?? 0, end: b.endCharacter ?? 0 }));
    const complete = (dt.glyphs ?? []).every((gl: K) => gl.commandsBlob === undefined || !!blobs[gl.commandsBlob]?.length || /^\s$/.test(chars[gl.firstCharacter ?? 0] ?? ' '));
    if (fresh && dt.glyphs?.length && !complete) g.add('Some of Figma’s glyph outlines weren’t in the copy: that text is drawn with the installed font', layer);
    if (fresh && complete && dt.glyphs?.length) {
      const groups = new Map<number, string[]>();
      for (const gl of dt.glyphs) {
        const blob = gl.commandsBlob !== undefined ? blobs[gl.commandsBlob] : undefined; if (!blob?.length) continue;
        const fs = gl.fontSize ?? base.size ?? 12, px = gl.position?.x ?? 0, py = gl.position?.y ?? 0, rot = gl.rotation ?? 0;
        const cos = Math.cos(rot), sin = Math.sin(rot);
        const d = blobToPath(blob, (x, y) => { const ax = x * fs, ay = -y * fs; return [px + ax * cos - ay * sin, py + ax * sin + ay * cos]; });
        const sid = ids[gl.firstCharacter ?? 0] ?? 0;
        const l = groups.get(sid) ?? []; l.push(d); groups.set(sid, l);
      }
      t.glyphs = [...groups].map(([sid, ds]) => ({ d: ds.join(''), ...(sid && table.get(sid)?.fillPaints ? { fills: paintsOf(table.get(sid)!.fillPaints, layer) } : {}) }));
    }
    if (td.fallbackFonts?.length || dt.fontMetaData?.some?.((f: K) => f.key && f.key.family !== base.family && !runs.some((r) => r.st.family === f.key.family))) { /* Figma substituted a font on its side too */ }
    if (k.leadingTrim === 'CAP_HEIGHT') g.add('Vertical trim (cap height to baseline) is approximated', layer);
    return t;
  };

  // Instances: contents come from the main component, with overrides and Figma's derived sizes by path.
  type Ctx = { over: Map<string, K>; derived: Map<string, K>; props: Map<string, K>; path: string[] };
  const root: Ctx = { over: new Map(), derived: new Map(), props: new Map(), path: [] };

  const build = (raw: K, ctx: Ctx, depth: number): FigNode | null => {
    if (depth > 80 || raw.type === 'SLICE') return null;
    const pk = [...ctx.path, keyOf(raw)].join('/');
    const ov = ctx.over.get(pk), dv = ctx.derived.get(pk);
    const k: K = { ...raw, ...(ov ?? {}), ...(dv ? Object.fromEntries(['size', 'transform', 'derivedTextData', 'fillGeometry', 'strokeGeometry', 'vectorData', 'fontSize', 'lineHeight', 'letterSpacing', 'visible', 'opacity'].filter((f) => dv[f] !== undefined).map((f) => [f, dv[f]])) : {}) };
    // Component properties: visibility and text bound to an instance's properties.
    for (const ref of k.componentPropRefs ?? []) {
      if (ref.isDeleted) continue;
      const a = ctx.props.get(gid(ref.defID)) ?? (propDefs.get(gid(ref.defID))?.initialValue ? { value: propDefs.get(gid(ref.defID))!.initialValue } : undefined);
      if (!a) continue;
      // Values come in two shapes: older files write `value.boolValue` / `value.textValue`, newer ones
      // `varValue.value.boolValue` / `varValue.value.textDataValue`.
      const v = { ...(a.value ?? {}), ...(a.varValue?.value ?? {}) };
      const bool = v.boolValue, text = v.textDataValue ?? v.textValue, sym = v.guidValue ?? v.symbolIdValue?.guid ?? v.symbolIdValue;
      if (ref.componentPropNodeField === 'VISIBLE' && typeof bool === 'boolean') k.visible = bool;
      if (ref.componentPropNodeField === 'TEXT_DATA' && text?.characters !== undefined) k.textData = { ...(k.textData ?? {}), ...text };
      if (ref.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' && sym?.sessionID !== undefined) k.symbolData = { ...(k.symbolData ?? {}), symbolID: sym };
    }
    const isGroup = k.type === 'FRAME' && k.resizeToFit && !k.stackMode;
    const type = isGroup ? 'GROUP' : TYPE[k.type] ?? k.type ?? 'FRAME';
    const name: string = k.name ?? type;
    const n: FigNode = { id: ctx.path.length ? `${gid(raw.guid)}@${ctx.path.join('/')}` : gid(raw.guid), name, type, m: matOf(k.transform), w: k.size?.x ?? 0, h: k.size?.y ?? 0 };
    if (k.visible === false) n.visible = false;
    if (k.opacity !== undefined && k.opacity < 1) n.opacity = k.opacity;
    if (k.blendMode && !['PASS_THROUGH', 'NORMAL'].includes(k.blendMode)) n.blend = k.blendMode;
    if (k.locked) n.locked = true;
    if (!isGroup && k.fillPaints?.length) n.fills = paintsOf(k.fillPaints, name);
    if (k.strokePaints?.some((p: K) => p.visible !== false) && (k.strokeWeight ?? 0) > 0) {
      n.strokes = paintsOf(k.strokePaints, name);
      n.stroke = { w: k.strokeWeight ?? 1, align: k.strokeAlign ?? 'CENTER' };
      if (k.borderStrokeWeightsIndependent) n.stroke.sides = [k.borderTopWeight ?? 0, k.borderRightWeight ?? 0, k.borderBottomWeight ?? 0, k.borderLeftWeight ?? 0];
      if (k.dashPattern?.length) n.stroke.dash = k.dashPattern;
      if (k.strokeCap && k.strokeCap !== 'NONE') n.stroke.cap = k.strokeCap;
      if (k.strokeJoin && k.strokeJoin !== 'MITER') n.stroke.join = k.strokeJoin;
    }
    if (k.rectangleCornerRadiiIndependent) { const r: [number, number, number, number] = [k.rectangleTopLeftCornerRadius ?? 0, k.rectangleTopRightCornerRadius ?? 0, k.rectangleBottomRightCornerRadius ?? 0, k.rectangleBottomLeftCornerRadius ?? 0]; if (r.some(Boolean)) n.radius = r; }
    else if (k.cornerRadius) n.radius = k.cornerRadius;
    if (k.cornerSmoothing && n.radius) { n.smoothing = k.cornerSmoothing; g.add('Smoothed (squircle) corners are drawn as ordinary rounded corners', name); }
    const fx = effectsOf(k.effects, name); if (fx.length) n.effects = fx;
    if (!isGroup && ['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION'].includes(type) && k.frameMaskDisabled === false) n.clip = true;
    if (k.mask) n.mask = k.maskType ?? (k.maskIsOutline ? 'OUTLINE' : 'ALPHA');
    if (k.arcData && (Math.abs((k.arcData.endingAngle ?? 0) - (k.arcData.startingAngle ?? 0) - Math.PI * 2) > 1e-3 || k.arcData.innerRadius)) n.arc = { start: k.arcData.startingAngle ?? 0, end: k.arcData.endingAngle ?? Math.PI * 2, inner: k.arcData.innerRadius ?? 0 };
    if (k.count) n.points = k.count;
    if (k.starInnerScale !== undefined && type === 'STAR') n.starInner = k.starInnerScale;
    if (type === 'BOOLEAN_OPERATION') n.bool = BOOL[k.booleanOperation ?? 'UNION'] ?? 'UNION';
    // Outlines: Figma's computed geometry where the source has it (files, plugin), else the vector network.
    const geo = (paths: K[] | undefined) => (paths ?? []).map((p) => { const b = p.commandsBlob !== undefined ? blobs[p.commandsBlob] : undefined; return b?.length ? { d: blobToPath(b), rule: (p.windingRule === 'ODD' || p.windingRule === 'EVENODD' ? 'evenodd' : 'nonzero') as 'nonzero' | 'evenodd' } : null; }).filter((x): x is { d: string; rule: 'nonzero' | 'evenodd' } => !!x);
    if (['VECTOR', 'STAR', 'LINE', 'POLYGON', 'BOOLEAN_OPERATION'].includes(type) || (type === 'ELLIPSE' && n.arc)) {
      const fg = geo(k.fillGeometry);
      const vd = k.vectorData; const vb = vd?.vectorNetworkBlob !== undefined ? blobs[vd.vectorNetworkBlob] : undefined;
      if (vb?.length) {
        const ns = vd.normalizedSize; const sx = ns?.x > 0 && n.w > 0 ? n.w / ns.x : 1, sy = ns?.y > 0 && n.h > 0 ? n.h / ns.y : 1;
        try { const net = networkToPaths(vb, vd.styleOverrideTable, sx, sy, (p) => paintsOf(p, name)); n.paths = fg.length ? fg : net.regions; n.strokePath = net.stroke; }
        catch { g.add('A vector outline couldn’t be read', name); }
      } else if (fg.length) n.paths = fg;
      const sg = geo(k.strokeGeometry); if (sg.length && !n.strokePath) n.strokePath = sg.map((p) => p.d).join('');
      if (!n.paths && !n.strokePath && type !== 'BOOLEAN_OPERATION' && type !== 'LINE') g.add('Shape outline not in the copy: drawn as its bounding box', name);
    }
    if (type === 'TEXT') n.text = textOf(k, name);
    if (k.stackMode && k.stackMode !== 'NONE') {
      // Figma's format leaves out fields at their default (0): a missing right or bottom padding is 0, not the left or top one.
      const left = k.stackHorizontalPadding ?? k.stackPadding ?? 0, top = k.stackVerticalPadding ?? k.stackPadding ?? 0;
      n.layout = { mode: k.stackMode, gap: k.stackSpacing ?? 0, pad: [top, k.stackPaddingRight ?? 0, k.stackPaddingBottom ?? 0, left], primary: k.stackPrimaryAlignItems ?? k.stackJustify ?? 'MIN', counter: k.stackCounterAlignItems ?? k.stackCounterAlign ?? 'MIN', primarySizing: k.stackPrimarySizing ?? 'FIXED', counterSizing: k.stackCounterSizing ?? 'FIXED' };
      if (k.stackWrap === 'WRAP') { n.layout.wrap = true; n.layout.counterGap = Number.isFinite(k.stackCounterSpacing) ? k.stackCounterSpacing : n.layout.gap; } // unset (NaN): the same as the gap
      if (k.stackReverseZIndex) n.layout.reverseZ = true;
      if (k.bordersTakeSpace) n.layout.strokesInLayout = true;
      if (k.stackMode === 'GRID') g.add('Grid Auto Layout is placed at Figma’s positions (not as a live grid)', name);
    }
    const item: FigNode['item'] = {};
    if (k.stackChildPrimaryGrow) item.grow = k.stackChildPrimaryGrow;
    if (k.stackChildAlignSelf && k.stackChildAlignSelf !== 'AUTO') item.self = k.stackChildAlignSelf;
    if (k.stackPositioning === 'ABSOLUTE') item.absolute = true;
    if (Object.keys(item).length) n.item = item;
    if (k.horizontalConstraint || k.verticalConstraint) n.constraints = { h: k.horizontalConstraint ?? 'MIN', v: k.verticalConstraint ?? 'MIN' };
    const mm = (o?: K) => (o?.value ? [o.value.x > 0 && o.value.x < 1e6 ? o.value.x : null, o.value.y > 0 && o.value.y < 1e6 ? o.value.y : null] as [number | null, number | null] : undefined);
    const mn = mm(k.minSize), mx = mm(k.maxSize); if (mn && (mn[0] || mn[1])) n.min = mn; if (mx && (mx[0] || mx[1])) n.max = mx;
    const inter = (k.prototypeInteractions ?? []).flatMap((i: K) => (i.actions ?? []).filter((a: K) => a.transitionNodeID || a.connectionURL).map((a: K) => ({ trigger: i.event?.interactionType ?? 'ON_CLICK', ...(a.transitionNodeID ? { dest: gid(a.transitionNodeID) } : {}), ...(a.connectionURL ? { url: a.connectionURL } : {}), ...(a.navigationType ? { nav: a.navigationType } : {}) })));
    if (inter.length) n.interactions = inter;
    if (type === 'COMPONENT') { const set = raw.parentIndex ? byId.get(gid(raw.parentIndex.guid)) : undefined; n.component = { name, ...(set?.isStateGroup ? { set: set.name } : {}), ...(k.componentKey ? { key: k.componentKey } : {}) }; }

    let children: K[] = kids.get(gid(raw.guid)) ?? [];
    let next: Ctx = ctx;
    if (type === 'INSTANCE') {
      const sid = gid(k.overriddenSymbolID ?? k.symbolData?.symbolID);
      const main = byId.get(sid) ?? byKey.get(sid);
      if (main) {
        const set = main.parentIndex ? byId.get(gid(main.parentIndex.guid)) : undefined;
        n.component = { name: main.name ?? 'Component', main: gid(main.guid), ...(set?.isStateGroup ? { set: set.name } : {}), ...(main.variantPropSpecs?.length ? { props: Object.fromEntries((main.name ?? '').split(',').map((p: string) => p.split('=').map((s) => s.trim())).filter((p: string[]) => p.length === 2)) } : {}) };
        if (!children.length) {
          children = kids.get(gid(main.guid)) ?? [];
          // Overrides are keyed by the path of layer keys below this instance.
          const here = [...ctx.path, keyOf(raw)];
          const over = new Map(ctx.over), derived = new Map(ctx.derived), props = new Map(ctx.props);
          for (const o of k.symbolData?.symbolOverrides ?? []) { const p = (o.guidPath?.guids ?? []).map(gid); if (p.length) { const key = [...here, ...p].join('/'); const { guidPath: _g, ...rest } = o; over.set(key, { ...rest, ...(over.get(key) ?? {}) }); } }  // an outer instance's override wins over a nested one's
          for (const o of k.derivedSymbolData ?? []) { const p = (o.guidPath?.guids ?? []).map(gid); if (p.length) { const key = [...here, ...p].join('/'); if (!derived.has(key)) derived.set(key, o); } }
          // The instance's own assignments, then those an outer instance overrides for it.
          for (const a of raw.componentPropAssignments ?? []) props.set(gid(a.defID), a);
          for (const a of ov?.componentPropAssignments ?? []) props.set(gid(a.defID), a);
          next = { over, derived, props, path: here };
        }
      } else if (!children.length) g.add('Main component not in the copy: the instance is drawn without its contents', name);
    }
    const out = children.map((c) => build(c, next, depth + 1)).filter((c): c is FigNode => !!c);
    if (out.length) n.children = out;
    if (Math.abs(n.m[1]) > 1e-6 || Math.abs(n.m[3]) > 1e-6) { /* rotated or skewed: rendered with the exact matrix */ }
    return n;
  };

  const pages = nodes.filter((n) => n.type === 'CANVAS' && !n.internalOnly);
  const tops = pages.flatMap((p) => kids.get(gid(p.guid)) ?? []);
  return tops.map((t) => build(t, root, 0)).filter((n): n is FigNode => !!n && n.w > 0 && n.h > 0).map((n) => ({ ...n, m: [n.m[0], n.m[1], 0, n.m[3], n.m[4], 0] as Mat }));
}

function dataUrl(b: Uint8Array): string {
  const mime = b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : b[0] === 0x52 && b[8] === 0x57 ? 'image/webp' : 'application/octet-stream';
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(s)}`;
}
export const bytesToDataUrl = dataUrl;

/** Every node in a tree, depth first. */
export function* walk(n: FigNode): Generator<FigNode> { yield n; for (const c of n.children ?? []) yield* walk(c); }
/** Image hashes used in a tree that have no bytes yet. */
export const missingImages = (roots: FigNode[]) => [...new Set(roots.flatMap((r) => [...walk(r)]).flatMap((n) => [...(n.fills ?? []), ...(n.strokes ?? [])]).filter((p) => p.img && !p.img.src).map((p) => p.img!.hash))];
/** Font families and styles a tree uses. */
export function fontsOf(roots: FigNode[]): { family: string; style: string; weight: number; italic: boolean }[] {
  const m = new Map<string, { family: string; style: string; weight: number; italic: boolean }>();
  const add = (s: TextStyle) => { if (s.family) m.set(`${s.family}|${s.style}`, { family: s.family, style: s.style ?? 'Regular', weight: s.weight ?? 400, italic: !!s.italic }); };
  for (const r of roots) for (const n of walk(r)) if (n.text) { add(n.text.base); n.text.runs.forEach((x) => add({ ...n.text!.base, ...x.st })); }
  return [...m.values()];
}
