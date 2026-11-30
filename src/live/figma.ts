// Reads a frame from a Figma file over the REST API (which allows browser requests) and turns
// its layer tree into PageFacts. Needs the user's personal access token with `file_content:read`.
// The token is sent only to api.figma.com and is stored only if the user asks (outside backups).
import type { PageFacts } from './facts';

const API = 'https://api.figma.com/v1';
const TOKEN_KEY = 'cs-figma/token/v1';

export const readFigmaToken = () => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };
export const rememberFigmaToken = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

/** figma.com/design|file|proto/KEY/Name?node-id=12-34 → { key, nodeId: '12:34' } */
export function parseFigmaUrl(raw: string): { key: string; nodeId: string | null } | null {
  let u: URL; try { u = new URL(raw.trim()); } catch { return null; }
  if (!/(^|\.)figma\.com$/.test(u.hostname)) return null;
  const m = /^\/(?:design|file|proto|board)\/([A-Za-z0-9]{10,})(?:\/branch\/([A-Za-z0-9]{10,}))?/.exec(u.pathname);
  if (!m) return null;
  const node = u.searchParams.get('node-id') ?? u.searchParams.get('starting-point-node-id');
  return { key: m[2] ?? m[1], nodeId: node ? decodeURIComponent(node).replace('-', ':') : null };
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

interface FNode {
  id: string; name: string; type: string; visible?: boolean; children?: FNode[];
  characters?: string; style?: { fontSize?: number; fontWeight?: number };
  fills?: { type: string; visible?: boolean; opacity?: number; color?: { r: number; g: number; b: number; a: number } }[];
  strokes?: { type: string; visible?: boolean }[]; strokeWeight?: number;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  componentId?: string; opacity?: number;
}
const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(€|zł|kr|EUR|USD|GBP)/;
const clean = (s = '', n = 300) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const solid = (n: FNode) => n.fills?.find((f) => f.type === 'SOLID' && f.visible !== false && (f.opacity ?? 1) > 0.05 && (f.color?.a ?? 1) > 0.05);
const rgb = (f: NonNullable<ReturnType<typeof solid>>) => { const c = f.color!; const a = (f.opacity ?? 1) * (c.a ?? 1); return a >= 0.99 ? `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})` : `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${Math.round(a * 100) / 100})`; };
const isContainer = (n: FNode) => ['FRAME', 'GROUP', 'COMPONENT', 'INSTANCE', 'SECTION', 'COMPONENT_SET'].includes(n.type);

export function figmaToFacts(root: FNode, meta: { fileName: string; url: string; components?: Record<string, { name: string }> }): PageFacts {
  const rb = root.absoluteBoundingBox ?? { x: 0, y: 0, width: 0, height: 0 };
  const texts: PageFacts['texts'] = [], buttons: PageFacts['buttons'] = [], inputs: PageFacts['inputs'] = [], checkboxes: PageFacts['checkboxes'] = [];
  const textNodes: { n: FNode; anc: FNode[] }[] = [];
  const buttonNodes: { anc: FNode[]; label: string }[] = [];
  let images = 0, tables = 0;
  const compName = (n: FNode) => (n.componentId && meta.components?.[n.componentId]?.name) || '';
  const allText = (n: FNode): string => (n.type === 'TEXT' ? clean(n.characters) : (n.children ?? []).filter((c) => c.visible !== false).map(allText).filter(Boolean).join(' '));

  const walk = (n: FNode, anc: FNode[], bg: string) => {
    if (n.visible === false || (n.opacity ?? 1) < 0.02) return;
    const f = solid(n);
    const myBg = f && isContainer(n) && (f.opacity ?? 1) * (f.color?.a ?? 1) > 0.9 ? rgb(f) : bg;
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
        buttons.push({ label: t, w: b ? Math.round(b.width) : undefined, h: b ? Math.round(b.height) : undefined, bg: myBg, color: tf ? rgb(tf) : undefined, y: b ? Math.round(b.y - rb.y) : undefined });
        return walk_children_texts(n, anc, myBg);
      }
    }
    if (isContainer(n) && /checkbox|check ?box/.test(label)) {
      checkboxes.push({ label: allText(n) || n.name, checked: /checked\s*=\s*(true|yes|on)|state\s*=\s*(checked|on|selected)|\bchecked\b(?!\s*=\s*(false|no|off))/.test(label) && !/unchecked/.test(label) });
    } else if (isContainer(n) && /\b(input|text ?field|form ?field|field)\b/.test(label)) {
      inputs.push({ type: /email/.test(label) ? 'email' : /card|cvc|expir/.test(label) ? 'card' : 'text', label: allText(n).slice(0, 80) || n.name, required: !/optional/.test(`${label} ${allText(n).toLowerCase()}`) });
    }
    if (n.type === 'TEXT') {
      const t = clean(n.characters);
      if (t) {
        const tf = solid(n);
        texts.push({ t, size: n.style?.fontSize, weight: n.style?.fontWeight, color: tf ? rgb(tf) : undefined, bg: myBg, y: b ? Math.round(b.y - rb.y) : undefined, h: b ? Math.round(b.height) : undefined });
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
    const name = (inside.find((t) => t !== pt && !PRICE.test(t) && t.length < 30 && !/popular|recommended|best value|save|month|year/i.test(t)) ?? `Plan ${cards.length + 1}`).replace(/[*†‡¹²³]+$/, '');
    const strokeOn = found.strokes?.some((s) => s.visible !== false) && (found.strokeWeight ?? 0) >= 2;
    const btn = buttonNodes.find((x) => x.anc.includes(found!));
    cards.push({ name, price, currency: m ? (m[1] || m[4] || '') : '', texts: inside.slice(0, 60), highlighted: !!strokeOn || inside.some((t) => /most popular|recommended|best value|most chosen/i.test(t)), cta: btn?.label ?? '' });
  }

  return {
    v: 1,
    source: { kind: 'figma', url: meta.url, title: `${root.name} · ${meta.fileName}`.slice(0, 120) },
    capturedAt: new Date().toISOString(),
    viewport: { w: Math.round(rb.width), h: Math.round(rb.height) },
    texts: texts.slice(0, 1200), buttons: buttons.slice(0, 200), inputs: inputs.slice(0, 100), checkboxes: checkboxes.slice(0, 60), cards,
    tables, images, iframes: 0,
  };
}

/** Fetches one frame (with its components' names) and converts it. */
export async function readFigmaFrame(token: string, key: string, nodeId: string, url: string): Promise<PageFacts> {
  const j = await api(token, `/files/${encodeURIComponent(key)}/nodes?ids=${encodeURIComponent(nodeId)}`);
  const entry = j.nodes?.[nodeId];
  if (!entry?.document) throw new FigmaError('That frame wasn’t found in the file. Select the frame in Figma and copy its link again.', 404);
  const doc = entry.document as FNode;
  if (!['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP', 'COMPONENT_SET'].includes(doc.type)) throw new FigmaError('The link points at a single layer. Link to the whole screen (frame) instead.');
  return figmaToFacts(doc, { fileName: j.name ?? 'Figma file', url, components: entry.components });
}
