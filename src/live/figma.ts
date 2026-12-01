// Reads a frame from a Figma file over the REST API (which allows browser requests) and turns
// its layer tree into PageFacts. Needs the user's personal access token with `file_content:read`.
// The token is sent only to api.figma.com and is stored only if the user asks (outside backups).
import type { PageFacts } from './facts';

const API = 'https://api.figma.com/v1';
const TOKEN_KEY = 'cs-figma/token/v1';

export const readFigmaToken = () => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };
export const rememberFigmaToken = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

/** figma.com/design|file|proto/KEY/Name?node-id=12-34 → { key, nodeId: '12:34' } */
export function parseFigmaUrl(raw: string): { key: string; nodeId: string | null; prototype: boolean } | null {
  let u: URL; try { u = new URL(raw.trim()); } catch { return null; }
  if (!/(^|\.)figma\.com$/.test(u.hostname)) return null;
  const m = /^\/(?:design|file|proto|board)\/([A-Za-z0-9]{10,})(?:\/branch\/([A-Za-z0-9]{10,}))?/.exec(u.pathname);
  if (!m) return null;
  const proto = u.pathname.startsWith('/proto/');
  const node = (proto ? u.searchParams.get('starting-point-node-id') ?? u.searchParams.get('node-id') : u.searchParams.get('node-id') ?? u.searchParams.get('starting-point-node-id'));
  return { key: m[2] ?? m[1], nodeId: node ? decodeURIComponent(node).replace('-', ':') : null, prototype: proto };
}

export class FigmaError extends Error { constructor(msg: string, public status = 0) { super(msg); } }

async function api(token: string, path: string): Promise<any> {
  let r: Response;
  try { r = await fetch(API + path, { headers: { 'X-Figma-Token': token } }); }
  catch { throw new FigmaError('Couldn’t reach Figma. Check your connection and try again.'); }
  if (r.status === 403) throw new FigmaError('Figma refused the token, or it can’t open this file. Check the token has “File content: read” and that your account can view the file.', 403);
  if (r.status === 404) throw new FigmaError('That Figma file or frame wasn’t found. Copy the link again from Figma (Share → Copy link).', 404);
  if (r.status === 429) throw new FigmaError('Figma’s rate limit was reached. Wait a minute and try again.', 429);
  if (!r.ok) throw new FigmaError(`Figma returned an error (${r.status}).`, r.status);
  return r.json();
}

export interface FrameChoice { id: string; name: string; page: string; w: number; h: number }

/** Top-level frames on every page, for when the link doesn't point at a frame. */
export async function listFrames(token: string, key: string): Promise<{ file: string; frames: FrameChoice[] }> {
  const j = await api(token, `/files/${encodeURIComponent(key)}?depth=2`);
  const frames: FrameChoice[] = [];
  for (const page of j.document?.children ?? []) for (const n of page.children ?? []) {
    if (!['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'COMPONENT_SET'].includes(n.type)) continue;
    const b = n.absoluteBoundingBox ?? {};
    frames.push({ id: n.id, name: n.name, page: page.name, w: Math.round(b.width ?? 0), h: Math.round(b.height ?? 0) });
  }
  return { file: j.name ?? 'Figma file', frames: frames.slice(0, 200) };
}

// ------------------------------------------------------------------ tree → facts

/** A prototype connection, normalised from the REST API or the clipboard format. */
export interface FLink { to: string | null; kind: 'navigate' | 'overlay' | 'swap' | 'back' | 'close' | 'url'; trigger: string; url?: string }
export interface FNode {
  id: string; name: string; type: string; visible?: boolean; children?: FNode[];
  /** REST: prototype interactions (current) and the legacy single connection. */
  interactions?: { trigger?: { type?: string } | null; actions?: ({ type?: string; destinationId?: string | null; navigation?: string; url?: string } | null)[] }[];
  transitionNodeID?: string | null;
  /** Already-normalised connections (clipboard reader). */
  links?: FLink[];
  characters?: string; style?: { fontSize?: number; fontWeight?: number; fontFamily?: string; lineHeightPx?: number };
  cornerRadius?: number;
  fills?: { type: string; visible?: boolean; opacity?: number; color?: { r: number; g: number; b: number; a: number } }[];
  strokes?: { type: string; visible?: boolean }[]; strokeWeight?: number;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  componentId?: string; opacity?: number;
}
const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(€|zł|kr|EUR|USD|GBP)/;
const clean = (s = '', n = 300) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const solid = (n: FNode) => n.fills?.find((f) => f.type === 'SOLID' && f.visible !== false && (f.opacity ?? 1) > 0.05 && (f.color?.a ?? 1) > 0.05);
const rgb = (f: NonNullable<ReturnType<typeof solid>>) => { const c = f.color!; const a = (f.opacity ?? 1) * (c.a ?? 1); return a >= 0.99 ? `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})` : `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${Math.round(a * 100) / 100})`; };
/** Prototype connections leaving this layer, from whichever format it came in. */
export function linksOf(n: FNode): FLink[] {
  if (n.links) return n.links;
  const out: FLink[] = [];
  for (const it of n.interactions ?? []) for (const a of it.actions ?? []) {
    if (!a) continue;
    const trigger = it.trigger?.type ?? 'ON_CLICK';
    if (a.type === 'NODE' && a.destinationId && !/SCROLL_TO|CHANGE_TO/.test(a.navigation ?? '')) out.push({ to: a.destinationId, kind: a.navigation === 'OVERLAY' ? 'overlay' : a.navigation === 'SWAP' ? 'swap' : 'navigate', trigger });
    else if (a.type === 'BACK') out.push({ to: null, kind: 'back', trigger });
    else if (a.type === 'CLOSE') out.push({ to: null, kind: 'close', trigger });
    else if (a.type === 'URL') out.push({ to: null, kind: 'url', trigger, url: a.url });
  }
  if (!out.length && n.transitionNodeID) out.push({ to: n.transitionNodeID, kind: 'navigate', trigger: 'ON_CLICK' });
  return out;
}

const isContainer = (n: FNode) => ['FRAME', 'GROUP', 'COMPONENT', 'INSTANCE', 'SECTION', 'COMPONENT_SET'].includes(n.type);

export function figmaToFacts(root: FNode, meta: { fileName: string; url: string; fold?: number; components?: Record<string, { name: string; componentSetId?: string }>; componentSets?: Record<string, { name: string }> }): PageFacts {
  const rb = root.absoluteBoundingBox ?? { x: 0, y: 0, width: 0, height: 0 };
  const rel = (b?: FNode['absoluteBoundingBox']) => (b ? { x: Math.round(b.x - rb.x), y: Math.round(b.y - rb.y), w: Math.round(b.width), h: Math.round(b.height) } : undefined);
  const tally = (m: Map<string, number>, k?: string) => { if (k) m.set(k, (m.get(k) ?? 0) + 1); };
  const top = (m: Map<string, number>, n: number): [string, number][] => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const inputNodes = new Map<FNode, PageFacts['inputs'][number]>();
  const bgColors = new Map<string, number>(), sigs = new Map<string, { count: number; sample: string; box?: { x: number; y: number; w: number; h: number } }>(), radii = new Set<number>();
  const texts: PageFacts['texts'] = [], buttons: PageFacts['buttons'] = [], inputs: PageFacts['inputs'] = [], checkboxes: PageFacts['checkboxes'] = [];
  const textNodes: { n: FNode; anc: FNode[] }[] = [];
  const buttonNodes: { anc: FNode[]; label: string }[] = [];
  let images = 0, tables = 0;
  const compName = (n: FNode) => { const c = n.componentId ? meta.components?.[n.componentId] : undefined; return c ? `${c.componentSetId ? meta.componentSets?.[c.componentSetId]?.name ?? '' : ''} ${c.name}`.trim() : ''; };
  const allText = (n: FNode): string => (n.type === 'TEXT' ? clean(n.characters) : (n.children ?? []).filter((c) => c.visible !== false).map(allText).filter(Boolean).join(' '));

  const walk = (n: FNode, anc: FNode[], bg: string) => {
    if (n.visible === false || (n.opacity ?? 1) < 0.02) return;
    const f = solid(n);
    const opaque = !!f && isContainer(n) && (f.opacity ?? 1) * (f.color?.a ?? 1) > 0.9;
    const myBg = opaque ? rgb(f!) : bg;
    if (opaque && n !== root) tally(bgColors, myBg);
    if (n.fills?.some((x) => x.type === 'IMAGE' && x.visible !== false)) images++;
    const label = `${n.name} ${compName(n)}`.toLowerCase();
    const b = n.absoluteBoundingBox;
    if (/\btable\b|comparison/.test(label) && isContainer(n)) tables++;
    if (isContainer(n) && /\b(button|btn|cta)\b/.test(label) && !/group|list|bar\b/.test(label)) {
      const t = allText(n);
      if (t && t.length < 60) {
        const txt = (n.children ?? []).find((c) => c.type === 'TEXT') ?? findText(n);
        const tf = txt ? solid(txt) : undefined;
        buttonNodes.push({ anc: [...anc, n], label: t });
        const r = rel(b), filled = opaque && myBg !== bg, size = txt?.style?.fontSize;
        buttons.push({ label: t, x: r?.x, y: r?.y, w: r?.w, h: r?.h, bg: myBg, color: tf ? rgb(tf) : undefined, size, filled });
        const radius = Math.round(n.cornerRadius ?? 0); radii.add(radius);
        const sig = `${filled ? myBg : 'outline'}|${radius}|${Math.round((r?.h ?? 0) / 4) * 4}|${size ?? ''}|${txt?.style?.fontWeight ?? ''}`;
        const cur = sigs.get(sig); if (cur) cur.count++; else sigs.set(sig, { count: 1, sample: t.slice(0, 30), box: r });
        return walk_children_texts(n, anc, myBg);
      }
    }
    if (isContainer(n) && /checkbox|check ?box/.test(label)) {
      checkboxes.push({ box: rel(b), label: allText(n) || n.name, checked: /checked\s*=\s*(true|yes|on)|state\s*=\s*(checked|on|selected)|\bchecked\b(?!\s*=\s*(false|no|off))/.test(label) && !/unchecked/.test(label) });
    } else if (isContainer(n) && /\b(input|text ?field|form ?field|field)\b/.test(label)) {
      if (typeof n.cornerRadius === 'number') radii.add(Math.round(n.cornerRadius));
      // A field inside a field ("Email field" > "Input") is the same control: keep the inner box (the input itself).
      const outer = anc.map((x) => inputNodes.get(x)).find(Boolean);
      if (outer) { outer.box = rel(b); outer.size ??= findText(n)?.style?.fontSize; }
      else {
      const field: PageFacts['inputs'][number] = { box: rel(b), size: (findText(n)?.style?.fontSize), type: /email/.test(label) ? 'email' : /password/.test(`${label} ${allText(n).toLowerCase()}`) ? 'password' : /card|cvc|expir/.test(label) ? 'card' : 'text', label: allText(n).slice(0, 80) || n.name, required: !/optional/.test(`${label} ${allText(n).toLowerCase()}`) };
      inputs.push(field); inputNodes.set(n, field); }
    }
    if (n.type === 'TEXT') {
      const t = clean(n.characters);
      if (t) {
        const tf = solid(n);
        const r = rel(b);
        texts.push({ t, size: n.style?.fontSize, weight: n.style?.fontWeight, color: tf ? rgb(tf) : undefined, bg: myBg, x: r?.x, y: r?.y, w: r?.w, h: r?.h, font: n.style?.fontFamily, lh: n.style?.lineHeightPx ? Math.round(n.style.lineHeightPx * 10) / 10 : undefined });
        textNodes.push({ n, anc });
      }
      return;
    }
    for (const c of n.children ?? []) walk(c, [...anc, n], myBg);
  };
  // texts inside a button still count as texts (for headline, contrast etc.)
  const walk_children_texts = (n: FNode, anc: FNode[], bg: string) => { for (const c of n.children ?? []) walk(c, [...anc, n], bg); };
  const findText = (n: FNode): FNode | undefined => { for (const c of n.children ?? []) { if (c.type === 'TEXT') return c; const d = findText(c); if (d) return d; } return undefined; };

  const rootBg = solid(root);
  walk(root, [], rootBg ? rgb(rootBg) : 'rgb(255, 255, 255)');

  // Plan cards: smallest container with exactly one price that is card-sized.
  // A price layer is mostly the price ("€12", "$9/mo"), not a sentence that mentions one.
  const isPrice = (t: string) => /^free$/i.test(t) || (PRICE.test(t) && t.replace(PRICE, '').replace(/[\s/.,*]|per|mo(nth)?|yr|year|user|seat/gi, '').length <= 6);
  const priceNodes = textNodes.filter((x) => isPrice(clean(x.n.characters)));
  const isFreeWord = (x: { n: FNode }) => /^free$/i.test(clean(x.n.characters));
  // A card's plan name is often "Free" next to a "$0" price: count "free" only where there's no numeric price.
  const containsPrice = (c: FNode) => { const inside = priceNodes.filter((p) => p.anc.includes(c)); const numeric = inside.filter((p) => !isFreeWord(p)).length; return numeric || inside.length; };
  const cards: PageFacts['cards'] = [];
  const used = new Set<FNode>();
  for (const p of priceNodes) {
    let found: FNode | null = null;
    for (let i = p.anc.length - 1; i >= 1; i--) {
      const c = p.anc[i], k = containsPrice(c);
      if (k > 1) break;
      const bb = c.absoluteBoundingBox;
      if (bb && bb.height > 120 && bb.height < Math.max(1400, rb.height * 0.9)) { found = c; }
    }
    if (!found || used.has(found) || cards.length >= 8) continue;
    if (isFreeWord(p) && priceNodes.some((q) => q !== p && !isFreeWord(q) && q.anc.includes(found!))) continue;
    used.add(found);
    const inside = textNodes.filter((x) => x.anc.includes(found!)).sort((a, b) => (a.n.absoluteBoundingBox?.y ?? 0) - (b.n.absoluteBoundingBox?.y ?? 0)).map((x) => clean(x.n.characters));
    const pt = clean(p.n.characters), m = PRICE.exec(pt);
    const price = /^free$/i.test(pt) || !m ? 0 : Number((m[2] || m[3] || '0').replace(/[.,](\d{3})(?!\d)/g, '$1').replace(',', '.'));
    const name = (inside.find((t) => t !== pt && !PRICE.test(t) && t.length < 30 && !/popular|recommended|best value|\bsave\b|per (month|year)|\/ ?(mo|month|yr|year)\b|billed|^(month|year)$/i.test(t)) ?? `Plan ${cards.length + 1}`).replace(/[*†‡¹²³]+$/, '');
    const strokeOn = found.strokes?.some((s) => s.visible !== false) && (found.strokeWeight ?? 0) >= 2;
    const btn = buttonNodes.find((x) => x.anc.includes(found!));
    cards.push({ box: rel(found.absoluteBoundingBox), name, price, currency: m ? (m[1] || m[4] || '') : '', texts: inside.slice(0, 60), highlighted: !!strokeOn || inside.some((t) => /most popular|recommended|best value|most chosen/i.test(t)), cta: btn?.label ?? '' });
  }

  // Style inventory, as the Reader takes it from a rendered page.
  const textColors = new Map<string, number>(), fontSizes = new Map<string, number>(), edges = new Map<string, number>(), gaps = new Map<string, number>();
  const fold = meta.fold ?? 900;
  for (const t of texts) { tally(textColors, t.color); if (t.size) tally(fontSizes, String(Math.round(t.size))); if (t.x !== undefined && (t.y ?? 1e9) < fold) tally(edges, String(t.x)); }
  const blocks = texts.filter((t) => t.x !== undefined && t.y !== undefined && t.h).sort((a, b) => a.y! - b.y!);
  for (let i = 1; i < blocks.length && i < 400; i++) { const g = blocks[i].y! - (blocks[i - 1].y! + blocks[i - 1].h!); if (g > 2 && g < 200 && Math.abs(blocks[i].x! - blocks[i - 1].x!) < 4) tally(gaps, String(Math.round(g))); }
  const style = { textColors: top(textColors, 16), bgColors: top(bgColors, 16), fontSizes: top(fontSizes, 20), buttons: [...sigs.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 16).map(([sig, v]) => ({ sig, ...v })), radii: [...radii].sort((a, b) => a - b).slice(0, 20), leftEdges: top(edges, 20), gaps: top(gaps, 20) };

  return {
    v: 1,
    style,
    source: { kind: 'figma', url: meta.url, title: (meta.fileName ? `${root.name} · ${meta.fileName}` : root.name).slice(0, 120) },
    capturedAt: new Date().toISOString(),
    viewport: { w: Math.round(rb.width), h: Math.round(rb.height) },
    texts: texts.slice(0, 1200), buttons: buttons.slice(0, 200), inputs: inputs.slice(0, 100), checkboxes: checkboxes.slice(0, 60), cards,
    tables, images, iframes: 0,
  };
}

export interface FigmaScreen { id: string; name: string; root: FNode }
export interface FigmaScreens { fileName: string; url: string; screens: FigmaScreen[]; start: string | null; components?: Record<string, { name: string; componentSetId?: string }>; componentSets?: Record<string, { name: string }> }

const SCREEN_TYPES = ['FRAME', 'COMPONENT', 'INSTANCE', 'COMPONENT_SET'];
/** The screens inside a section, page or group of frames (nested sections included). */
export function screensIn(n: FNode): FNode[] {
  const out: FNode[] = [];
  for (const c of n.children ?? []) {
    if (c.visible === false) continue;
    if (c.type === 'SECTION') out.push(...screensIn(c));
    else if (SCREEN_TYPES.includes(c.type) && (c.absoluteBoundingBox?.height ?? 200) >= 120) out.push(c);
  }
  return out;
}

async function fetchNodes(token: string, key: string, ids: string[]) {
  const out: { doc: FNode; components?: FigmaScreens['components']; componentSets?: FigmaScreens['componentSets'] }[] = []; let file = '';
  for (let i = 0; i < ids.length; i += 8) {
    const part = ids.slice(i, i + 8);
    const j = await api(token, `/files/${encodeURIComponent(key)}/nodes?ids=${encodeURIComponent(part.join(','))}`);
    file = j.name ?? file;
    for (const id of part) { const e = j.nodes?.[id]; if (e?.document) out.push({ doc: e.document, components: e.components, componentSets: e.componentSets }); }
  }
  return { file, out };
}

/**
 * Reads a frame, a section of frames, or a prototype. For a prototype (or a frame with connections),
 * follows the connections from the starting screen and fetches each screen it reaches (up to 24).
 */
export async function readFigmaScreens(token: string, key: string, nodeId: string | null, url: string, opts: { prototype?: boolean } = {}): Promise<FigmaScreens> {
  let start = nodeId;
  let pageFrames: Set<string> | null = null;
  if (opts.prototype || !start) {
    // Find the page holding the start (or the first flow starting point) and its top-level frames.
    const j = await api(token, `/files/${encodeURIComponent(key)}?depth=2`);
    const pages: any[] = j.document?.children ?? [];
    const page = pages.find((p) => p.id === start || (p.children ?? []).some((c: FNode) => c.id === start)) ?? pages.find((p) => p.flowStartingPoints?.length) ?? pages[0];
    if (page) {
      pageFrames = new Set((page.children ?? []).map((c: FNode) => c.id));
      if (!start || start === page.id) start = page.flowStartingPoints?.[0]?.nodeId ?? page.children?.find((c: FNode) => SCREEN_TYPES.includes(c.type))?.id ?? null;
    }
  }
  if (!start) throw new FigmaError('No frames found to analyze. Link to a frame, section or prototype.', 404);
  const first = await fetchNodes(token, key, [start]);
  const head = first.out[0];
  if (!head) throw new FigmaError('That frame wasn’t found in the file. Select it in Figma and copy its link again.', 404);
  const components = { ...head.components }, componentSets = { ...head.componentSets };
  // A section (or page) of frames: its frames are the screens.
  if (head.doc.type === 'SECTION' || head.doc.type === 'CANVAS' || head.doc.type === 'GROUP') {
    const inner = screensIn(head.doc);
    if (!inner.length) throw new FigmaError('That section has no frames in it.');
    return { fileName: first.file, url, screens: inner.slice(0, 24).map((n) => ({ id: n.id, name: n.name, root: n })), start: null, components, componentSets };
  }
  if (!SCREEN_TYPES.includes(head.doc.type)) throw new FigmaError('The link points at a single layer. Link to the whole screen (frame), a section or the prototype instead.');
  // Follow prototype connections.
  const screens: FigmaScreen[] = [{ id: head.doc.id, name: head.doc.name, root: head.doc }];
  const seen = new Set([head.doc.id]);
  let frontier = [head.doc];
  const targets = (n: FNode, acc: string[] = []) => { for (const l of linksOf(n)) if (l.to) acc.push(l.to); for (const c of n.children ?? []) targets(c, acc); return acc; };
  while (frontier.length && screens.length < 24) {
    const next = [...new Set(frontier.flatMap((n) => targets(n)))].filter((id) => !seen.has(id) && !id.includes(';') && (!pageFrames || pageFrames.has(id) || /^\d+:\d+$/.test(id))).slice(0, 24 - screens.length);
    next.forEach((id) => seen.add(id));
    if (!next.length) break;
    const got = await fetchNodes(token, key, next);
    frontier = [];
    for (const g of got.out) { Object.assign(components, g.components); Object.assign(componentSets, g.componentSets); if (SCREEN_TYPES.includes(g.doc.type)) { screens.push({ id: g.doc.id, name: g.doc.name, root: g.doc }); frontier.push(g.doc); } }
  }
  return { fileName: first.file, url, screens, start: screens.length > 1 ? head.doc.id : null, components, componentSets };
}

/** Fetches exact nodes (e.g. the ids Figma puts on the clipboard). Sections expand into their frames. */
export async function readFigmaNodes(token: string, key: string, ids: string[], url: string): Promise<FigmaScreens> {
  const got = await fetchNodes(token, key, ids.slice(0, 24));
  const components = {}, componentSets = {};
  const screens: FigmaScreen[] = [];
  for (const g of got.out) {
    Object.assign(components, g.components); Object.assign(componentSets, g.componentSets);
    const list = SCREEN_TYPES.includes(g.doc.type) ? [g.doc] : screensIn(g.doc);
    screens.push(...list.map((n) => ({ id: n.id, name: n.name, root: n })));
  }
  if (!screens.length) throw new FigmaError('The copied layers aren’t frames. Copy whole screens (frames) or a section.');
  return { fileName: got.file, url, screens: screens.slice(0, 24), start: null, components, componentSets };
}

/** Fetches one frame (with its components' names) and converts it. */
export async function readFigmaFrame(token: string, key: string, nodeId: string, url: string): Promise<PageFacts> {
  const j = await api(token, `/files/${encodeURIComponent(key)}/nodes?ids=${encodeURIComponent(nodeId)}`);
  const entry = j.nodes?.[nodeId];
  if (!entry?.document) throw new FigmaError('That frame wasn’t found in the file. Select the frame in Figma and copy its link again.', 404);
  const doc = entry.document as FNode;
  if (!['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP', 'COMPONENT_SET'].includes(doc.type)) throw new FigmaError('The link points at a single layer. Link to the whole screen (frame) instead.');
  return figmaToFacts(doc, { fileName: j.name ?? 'Figma file', url, components: entry.components, componentSets: entry.componentSets });
}
