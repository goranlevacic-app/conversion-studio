// "Page facts": what a live page, pasted HTML or a Figma frame contains, in one shape.
// Produced by the in-page collector (bookmarklet), the HTML reader and the Figma reader.
// Incoming facts are untrusted data from other sites: validate, cap sizes, render as text only.

/** Position on the full page, in CSS pixels. */
export interface Box { x: number; y: number; w: number; h: number }
export interface FactText { t: string; size?: number; weight?: number; color?: string; bg?: string; x?: number; y?: number; w?: number; h?: number; heading?: number; font?: string; lh?: number }
export interface FactButton { label: string; w?: number; h?: number; bg?: string; color?: string; x?: number; y?: number; size?: number; filled?: boolean }
export interface FactInput { type: string; label: string; required: boolean; box?: Box; size?: number }
export interface FactCheckbox { label: string; checked: boolean; box?: Box }
export interface FactCard { name: string; price: number; currency: string; texts: string[]; highlighted: boolean; cta: string; box?: Box }
export interface FactOverlay { kind: 'fixed' | 'sticky'; label: string; box: Box }
export interface PageStructure {
  landmarks: { header: number; nav: number; main: number; footer: number };
  navs: { label: string; items: { text: string; href: string; current: boolean }[]; box?: Box }[];
  links: { text: string; href: string; internal: boolean; box?: Box }[];
  headings: { level: number; text: string; y?: number; box?: Box }[];
  images: { total: number; missingAlt: { src: string; box?: Box }[]; noSize: number };
  forms: { fields: number; labelled: number; required: number; placeholderOnly: number; submit: string; box?: Box }[];
  dialogs: { label: string; open: boolean; modal: boolean; named: boolean; box?: Box }[];
  unnamed: { kind: 'button' | 'link' | 'field'; html: string; box?: Box }[];
  search: boolean; breadcrumbs: boolean; skipLink: boolean; interactive: number;
}
export interface PageStyle {
  textColors: [string, number][]; bgColors: [string, number][]; fontSizes: [string, number][];
  buttons: { sig: string; count: number; sample: string; box?: Box }[];
  radii: number[]; leftEdges: [string, number][]; gaps: [string, number][];
}

export interface PageFacts {
  v: 1;
  source: { kind: 'web' | 'html' | 'figma'; url?: string; title: string };
  capturedAt: string;
  /** Rendered width/height; null when there's no layout (pasted HTML). */
  viewport: { w: number; h: number } | null;
  lang?: string;
  texts: FactText[];
  buttons: FactButton[];
  inputs: FactInput[];
  checkboxes: FactCheckbox[];
  cards: FactCard[];
  tables: number;
  images: number;
  iframes: number;
  /** A countdown-looking text changed between two samples (web only). */
  tickingTimer?: boolean;
  /** Full document size (web only): wider than the viewport means sideways scrolling. */
  page?: { w: number; h: number };
  /** Fixed/sticky layers covering part of the screen, in viewport coordinates (web only). */
  overlays?: FactOverlay[];
  /** Page structure (landmarks, navigation, links, headings, images, forms, dialogs). */
  structure?: PageStructure;
  /** Style inventory of the rendered page (web only). */
  style?: PageStyle;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : undefined);
const color = (v: unknown) => (typeof v === 'string' && /^(rgba?\([\d.,\s%]+\)|#[0-9a-f]{3,8})$/i.test(v.trim()) ? v.trim() : undefined);
const boxOf = (v: unknown): Box | undefined => { const b = v as Record<string, unknown>; if (!b || typeof b !== 'object') return undefined; const x = num(b.x), y = num(b.y), w = num(b.w), h = num(b.h); return x !== undefined && y !== undefined && w !== undefined && h !== undefined ? { x, y, w, h } : undefined; };
const arr = <T,>(v: unknown, max: number, f: (x: Record<string, unknown>) => T | null): T[] => (Array.isArray(v) ? v.slice(0, max).map((x) => (x && typeof x === 'object' ? f(x as Record<string, unknown>) : null)).filter((x): x is T => x !== null) : []);

/** Validates and normalises facts from any source. Throws on anything that isn't page facts. */
export function sanitizeFacts(input: unknown): PageFacts {
  const o = input as Record<string, unknown>;
  if (!o || typeof o !== 'object' || o.v !== 1 || !o.source || typeof o.source !== 'object') throw new Error('This isn’t page data from Conversion Studio.');
  const s = o.source as Record<string, unknown>;
  const kind = s.kind === 'web' || s.kind === 'html' || s.kind === 'figma' ? s.kind : null;
  if (!kind) throw new Error('Unknown page source.');
  const url = str(s.url, 500);
  const vp = o.viewport as Record<string, unknown> | null;
  return {
    v: 1,
    source: { kind, url: /^https?:\/\//i.test(url) ? url : undefined, title: str(s.title, 120) || 'Untitled page' },
    capturedAt: str(o.capturedAt, 40) || new Date().toISOString(),
    viewport: vp && typeof vp === 'object' && num(vp.w) ? { w: num(vp.w)!, h: num(vp.h) ?? 0 } : null,
    lang: str(o.lang, 20) || undefined,
    texts: arr(o.texts, 1200, (x) => { const t = str(x.t, 300); return t ? { t, size: num(x.size), weight: num(x.weight), color: color(x.color), bg: color(x.bg), x: num(x.x), y: num(x.y), w: num(x.w), h: num(x.h), heading: num(x.heading), font: str(x.font, 40) || undefined, lh: num(x.lh) } : null; }),
    buttons: arr(o.buttons, 200, (x) => { const label = str(x.label, 80); return label ? { label, w: num(x.w), h: num(x.h), bg: color(x.bg), color: color(x.color), x: num(x.x), y: num(x.y), size: num(x.size), filled: typeof x.filled === 'boolean' ? x.filled : undefined } : null; }),
    inputs: arr(o.inputs, 100, (x) => ({ type: str(x.type, 20) || 'text', label: str(x.label, 80), required: x.required === true, box: boxOf(x.box), size: num(x.size) })),
    checkboxes: arr(o.checkboxes, 60, (x) => ({ label: str(x.label, 160), checked: x.checked === true, box: boxOf(x.box) })),
    cards: arr(o.cards, 8, (x) => { const name = str(x.name, 40); return { name: name || 'Plan', price: num(x.price) ?? 0, currency: str(x.currency, 4), texts: Array.isArray(x.texts) ? (x.texts as unknown[]).slice(0, 60).map((y) => str(y, 160)).filter(Boolean) : [], highlighted: x.highlighted === true, cta: str(x.cta, 60), box: boxOf(x.box) }; }),
    tables: Math.min(50, num(o.tables) ?? 0),
    images: Math.min(500, num(o.images) ?? 0),
    iframes: Math.min(50, num(o.iframes) ?? 0),
    tickingTimer: o.tickingTimer === true,
    page: o.page && typeof o.page === 'object' && num((o.page as Record<string, unknown>).w) ? { w: num((o.page as Record<string, unknown>).w)!, h: num((o.page as Record<string, unknown>).h) ?? 0 } : undefined,
    structure: sanitizeStructure(o.structure),
    style: sanitizeStyle(o.style),
    overlays: arr(o.overlays, 12, (x) => { const b = boxOf(x.box); return b ? { kind: x.kind === 'sticky' ? 'sticky' as const : 'fixed' as const, label: str(x.label, 100), box: b } : null; }),
  };
}

// ---------------------------------------------------------------- transport (#analyze=…)

const toB64url = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function encodeFacts(f: PageFacts): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(f));
  if (typeof CompressionStream === 'undefined') return 'j' + toB64url(bytes);
  const z = new Uint8Array(await new Response(new Response(bytes).body!.pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  return 'z' + toB64url(z);
}

export async function decodeFacts(s: string): Promise<PageFacts> {
  const kind = s[0], body = fromB64url(s.slice(1));
  let bytes = body;
  if (kind === 'z') bytes = new Uint8Array(await new Response(new Response(body).body!.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  else if (kind !== 'j') throw new Error('Unknown page data format.');
  if (bytes.length > 3_000_000) throw new Error('Page data is too large.');
  return sanitizeFacts(JSON.parse(new TextDecoder().decode(bytes)));
}

export const ANALYZE_PARAM = 'analyze=';
export const readFactsFromHash = (hash: string): string | null => { const i = hash.indexOf(ANALYZE_PARAM); return i >= 0 ? hash.slice(i + ANALYZE_PARAM.length).split('&')[0] : null; };

// ---------------------------------------------------------------- structure and style (untrusted input)
const rec = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map(rec) : []);
const s2 = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const n2 = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : 0);
const href = (v: unknown) => { const h = s2(v, 300); return /^https?:\/\//i.test(h) ? h : ''; };
const pairs = (v: unknown, max: number): [string, number][] => (Array.isArray(v) ? v.slice(0, max).filter((x) => Array.isArray(x) && typeof x[0] === 'string').map((x) => [s2(x[0], 40), n2(x[1])] as [string, number]) : []);

export function sanitizeStructure(v: unknown): PageStructure | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = rec(v), lm = rec(o.landmarks), im = rec(o.images);
  return {
    landmarks: { header: n2(lm.header), nav: n2(lm.nav), main: n2(lm.main), footer: n2(lm.footer) },
    navs: list(o.navs, 4).map((n) => ({ label: s2(n.label, 40), items: list(n.items, 30).map((i) => ({ text: s2(i.text, 80), href: href(i.href), current: i.current === true })), box: boxOf(n.box) })),
    links: list(o.links, 300).map((l) => ({ text: s2(l.text, 80), href: href(l.href), internal: l.internal === true, box: boxOf(l.box) })).filter((l) => l.href),
    headings: list(o.headings, 80).map((h) => ({ level: Math.min(6, Math.max(1, n2(h.level))), text: s2(h.text, 100), y: num(h.y), box: boxOf(h.box) })),
    images: { total: n2(im.total), missingAlt: list(im.missingAlt, 20).map((i) => ({ src: s2(i.src, 60), box: boxOf(i.box) })), noSize: n2(im.noSize) },
    forms: list(o.forms, 10).map((f) => ({ fields: n2(f.fields), labelled: n2(f.labelled), required: n2(f.required), placeholderOnly: n2(f.placeholderOnly), submit: s2(f.submit, 60), box: boxOf(f.box) })),
    dialogs: list(o.dialogs, 8).map((d) => ({ label: s2(d.label, 60), open: d.open === true, modal: d.modal === true, named: d.named === true, box: boxOf(d.box) })),
    unnamed: list(o.unnamed, 25).map((u) => ({ kind: u.kind === 'link' ? 'link' as const : u.kind === 'field' ? 'field' as const : 'button' as const, html: s2(u.html, 100), box: boxOf(u.box) })),
    search: o.search === true, breadcrumbs: o.breadcrumbs === true, skipLink: o.skipLink === true, interactive: n2(o.interactive),
  };
}
export function sanitizeStyle(v: unknown): PageStyle | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = rec(v);
  return {
    textColors: pairs(o.textColors, 16).filter(([c]) => !!color(c)), bgColors: pairs(o.bgColors, 16).filter(([c]) => !!color(c)), fontSizes: pairs(o.fontSizes, 20),
    buttons: list(o.buttons, 16).map((b) => ({ sig: s2(b.sig, 80), count: n2(b.count), sample: s2(b.sample, 30), box: boxOf(b.box) })),
    radii: Array.isArray(o.radii) ? o.radii.slice(0, 20).map(n2) : [], leftEdges: pairs(o.leftEdges, 20), gaps: pairs(o.gaps, 20),
  };
}
