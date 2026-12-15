// Captures of real production pages: one full-page screenshot plus measurements per device size,
// made by the Reader extension in the user's own browser. Kept in IndexedDB (screenshots are too big
// for localStorage); not part of backups or sync.
import { sanitizeFacts, type PageFacts, type Box } from './facts';
import { ask, normaliseUrl } from './extension';

export type SizeGroup = 'mobile' | 'tablet' | 'desktop' | 'custom';
export const GROUP_LABEL: Record<SizeGroup, string> = { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop', custom: 'Custom' };
export interface DeviceSize { id: string; label: string; group: SizeGroup; width: number; height: number; dsf: number; mobile: boolean; note?: string }
const P = (id: string, group: SizeGroup, width: number, height: number, dsf: number, mobile: boolean, note?: string): DeviceSize => ({ id, group, label: `${GROUP_LABEL[group]} ${width}`, width, height, dsf, mobile, note });
/** Real viewport sizes; each is loaded and rendered at that width, never scaled from another. */
export const DEVICE_SIZES: DeviceSize[] = [
  P('m320', 'mobile', 320, 568, 2, true, 'Smallest phones, zoomed displays'),
  P('m375', 'mobile', 375, 667, 2, true, 'iPhone SE, small Android'),
  P('m390', 'mobile', 390, 844, 2, true, 'iPhone 12–16'),
  P('m430', 'mobile', 430, 932, 2, true, 'iPhone Pro Max / Plus'),
  P('t768', 'tablet', 768, 1024, 1, true, 'iPad portrait'),
  P('t1024', 'tablet', 1024, 768, 1, true, 'iPad landscape'),
  P('d1280', 'desktop', 1280, 800, 1, false, 'Laptop'),
  P('d1440', 'desktop', 1440, 900, 1, false, 'Laptop / desktop'),
  P('d1600', 'desktop', 1600, 900, 1, false, 'Desktop'),
  P('d1920', 'desktop', 1920, 1080, 1, false, 'Full HD desktop'),
];
export const QUICK_SIZES = ['m390', 't768', 'd1440'];
/** Captures made before the nine presets used these ids. */
const LEGACY: Record<string, string> = { mobile: 'm390', tablet: 't768', desktop: 'd1440' };
export const customSize = (width: number, height: number): DeviceSize => ({ id: `custom-${width}x${height}`, label: `Custom ${width}×${height}`, group: 'custom', width, height, dsf: width < 600 ? 2 : 1, mobile: width < 1024 });
export const presetOf = (device: string) => DEVICE_SIZES.find((d) => d.id === (LEGACY[device] ?? device));
export const sizeLabel = (s: { device: string; width: number; height: number }) => { const p = presetOf(s.device); return p && p.width === s.width ? p.label : `Custom ${s.width}×${s.height}`; };
export const groupOf = (s: { device: string; width: number }): SizeGroup => presetOf(s.device)?.group ?? 'custom';

/** Lab measurements from the browser's own performance observers, as loaded on this machine (no throttling). */
export interface Perf { lcp: number; lcpEl: (Box & { tag: string }) | null; cls: number; shifts: { v: number; t: number; rects: Box[] }[]; tbt: number; longTasks: number; fcp: number; ttfb: number; dcl: number; load: number; requests: number; bytes: number; images: number; cold: boolean }
/** What the capture did about a cookie banner (Reader 2.9+): rejected it, clicked reject but it stayed, or left it (no reject button). */
export interface Consent { action: 'rejected' | 'clicked' | 'left'; cmp: string | null; label: string | null }
/** One control with its forced states: which style properties changed, and a crop per state. */
export interface ElementState { kind: 'button' | 'link-button' | 'nav-link' | 'link' | 'field'; tag: string; name: string; box: Box; image: string | null; states: Partial<Record<'hover' | 'focus' | 'active', { changed: string[]; image: string | null }>> }
/** A menu, accordion or <details> opened during the capture. */
export interface OpenState { kind: 'menu' | 'disclosure' | 'details'; tag: string; name: string; box: Box; opened: boolean; navigated?: boolean; image: string | null }
export interface States { elements: ElementState[]; open: OpenState[] }
/** Result of pressing Tab through the page. */
export interface Keyboard { steps: { tag: string; name: string; box: Box; visible: boolean; size: boolean; tabindex: number }[]; cycled: boolean; trapped: boolean; focusable: number; positive: number; limit: number }
export interface Shot {
  device: string; width: number; height: number; dsf: number; mobile: boolean;
  image: Blob; imageW: number; imageH: number; page: { w: number; h: number };
  truncated: boolean; loaded: boolean; facts: PageFacts;
  perf?: Perf; keyboard?: Keyboard; consent?: Consent; states?: States;
  /** Figma imports: the frame's layer tree (positions relative to the frame) and its node id. */
  layers?: LayerNode; frameId?: string; frameName?: string;
  /** Figma imports with the full scene: what the canvas renders, how the import was checked, and Figma's own rendering (data URL) when available. */
  scene?: import('../figma/scene').FigNode; fidelity?: import('../figma/validate').ImportReport; reference?: string;
  /** Optimised preview: how many elements each fix changed on this size. */
  applied?: Record<string, number>;
}
/** A Figma layer as the plugin sends it (REST-like shape, positions relative to the frame). */
export interface LayerNode {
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
  children?: LayerNode[];
}
export interface FigmaMeta { via?: 'paste'; /** The clipboard HTML of a paste, kept so the import can be inspected or sent for support. */ paste?: string; fileName: string; fileKey: string | null; page: string; missingFonts: string[]; skipped: string[]; nodeLimitHit: boolean; foldAssumed: boolean; frames: { id: string; name: string; startingPoint?: string }[]; allFrames?: { id: string; name: string }[] }
export interface ShotError { device: string; width: number; height: number; error: string }
export interface Capture { id: string; url: string; title: string; capturedAt: string; mode: 'url' | 'tab' | 'figma'; shots: Shot[]; failed: ShotError[]; figma?: FigmaMeta;
  /** An optimised preview of another capture: the same page with fixes applied in the browser. */
  variant?: { of: string; patches: string[] };
  /** An editable copy of the page for the design canvas (extension 2.7+), taken at the widest size. */
  snapshot?: Snapshot;
  /** Editable copies per captured size (extension 2.8+), keyed by device id; `snapshot` is the widest of them. */
  snapshots?: Record<string, Snapshot>;
  /** A re-capture of another capture with canvas edits applied in the browser. */
  edited?: { of: string; version: string; applied: number; missing: number };
  snapshotError?: string; editResult?: { applied: number; missing: number };
  /** Captured by the hosted browser (GitHub runner), not in this browser. */
  hosted?: import('./hosted').HostedInfo }
/** The rendered page with scripts removed; every element carries data-cs-id, map[id] is its selector on the live page. */
export interface Snapshot { html: string; map: string[]; width: number; at: string }
/** A change the extension applies to the live page before measuring (canvas re-audit). */
export interface PageEdit { sel: string; styles: Record<string, string>; text?: string; hide?: boolean; duplicate?: boolean }

export function snapshotOf(v: unknown, width: number): Snapshot | { error: string } | undefined {
  const o = v as Record<string, unknown>; if (!o || typeof o !== 'object') return undefined;
  if (typeof o.error === 'string') return { error: o.error.slice(0, 200) };
  if (typeof o.html !== 'string' || !Array.isArray(o.map)) return undefined;
  return { html: o.html, map: o.map.map((x) => (typeof x === 'string' ? x.slice(0, 600) : '')), width, at: new Date().toISOString() };
}

const dataUrlToBlob = async (u: string) => (await fetch(u)).blob();
const n = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

const bx = (v: unknown): Box | null => { const b = v as Record<string, unknown>; return b && typeof b === 'object' && [b.x, b.y, b.w, b.h].every((x) => typeof x === 'number' && isFinite(x as number)) ? { x: b.x as number, y: b.y as number, w: b.w as number, h: b.h as number } : null; };
function perfOf(v: unknown): Perf | undefined {
  const o = v as Record<string, unknown>; if (!o || typeof o !== 'object') return undefined;
  const el = bx(o.lcpEl);
  return { lcp: n(o.lcp), lcpEl: el ? { ...el, tag: String((o.lcpEl as Record<string, unknown>).tag ?? '').slice(0, 12) } : null, cls: n(o.cls), shifts: (Array.isArray(o.shifts) ? o.shifts.slice(0, 8) : []).map((x) => ({ v: n((x as Record<string, unknown>).v), t: n((x as Record<string, unknown>).t), rects: (Array.isArray((x as Record<string, unknown>).rects) ? ((x as Record<string, unknown>).rects as unknown[]).slice(0, 3) : []).map(bx).filter(Boolean) as Box[] })), tbt: n(o.tbt), longTasks: n(o.longTasks), fcp: n(o.fcp), ttfb: n(o.ttfb), dcl: n(o.dcl), load: n(o.load), requests: n(o.requests), bytes: n(o.bytes), images: n(o.images), cold: o.cold === true };
}
function keyboardOf(v: unknown): Keyboard | undefined {
  const o = v as Record<string, unknown>; if (!o || typeof o !== 'object' || !Array.isArray(o.steps)) return undefined;
  return { steps: o.steps.slice(0, 60).map((x) => { const r = x as Record<string, unknown>; return { tag: String(r.tag ?? '').slice(0, 12), name: String(r.name ?? '').slice(0, 60), box: bx(r.box) ?? { x: 0, y: 0, w: 0, h: 0 }, visible: r.visible === true, size: r.size !== false, tabindex: n(r.tabindex) }; }), cycled: o.cycled === true, trapped: o.trapped === true, focusable: n(o.focusable), positive: n(o.positive), limit: n(o.limit, 60) };
}

const img = (v: unknown) => (typeof v === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 600_000 ? v : null);
const txt = (v: unknown, max: number) => String(v ?? '').slice(0, max);
function consentOf(v: unknown): Consent | undefined {
  const o = v as Record<string, unknown>; if (!o || typeof o !== 'object' || !['rejected', 'clicked', 'left'].includes(o.action as string)) return undefined;
  return { action: o.action as Consent['action'], cmp: o.cmp ? txt(o.cmp, 40) : null, label: o.label ? txt(o.label, 60) : null };
}
const KINDS = ['button', 'link-button', 'nav-link', 'link', 'field'] as const, OPEN_KINDS = ['menu', 'disclosure', 'details'] as const;
function statesOf(v: unknown): States | undefined {
  const o = v as Record<string, unknown>; if (!o || typeof o !== 'object' || !Array.isArray(o.elements)) return undefined;
  const elements = o.elements.slice(0, 12).flatMap((x): ElementState[] => {
    const e = x as Record<string, unknown>; const box = bx(e.box); if (!box || !KINDS.includes(e.kind as typeof KINDS[number])) return [];
    const st = (e.states ?? {}) as Record<string, Record<string, unknown>>;
    const states: ElementState['states'] = {};
    for (const k of ['hover', 'focus', 'active'] as const) if (st[k] && Array.isArray(st[k].changed)) states[k] = { changed: (st[k].changed as unknown[]).filter((p): p is string => typeof p === 'string' && /^[a-z-]{2,40}$/.test(p)).slice(0, 16), image: img(st[k].image) };
    return [{ kind: e.kind as ElementState['kind'], tag: txt(e.tag, 12), name: txt(e.name, 60), box, image: img(e.image), states }];
  });
  const open = (Array.isArray(o.open) ? o.open : []).slice(0, 6).flatMap((x): OpenState[] => {
    const e = x as Record<string, unknown>; const box = bx(e.box); if (!box || !OPEN_KINDS.includes(e.kind as typeof OPEN_KINDS[number])) return [];
    return [{ kind: e.kind as OpenState['kind'], tag: txt(e.tag, 12), name: txt(e.name, 60), box, opened: e.opened === true, ...(e.navigated ? { navigated: true } : {}), image: img(e.image) }];
  });
  return { elements, open };
}

type RawShot = { device?: string; width?: number; height?: number; dsf?: number; mobile?: boolean; image?: string; imageW?: number; imageH?: number; page?: { w: number; h: number }; truncated?: boolean; loaded?: boolean; facts?: unknown; error?: string; perf?: unknown; keyboard?: unknown; applied?: unknown; consent?: unknown; states?: unknown; snapshot?: unknown; edited?: unknown };
export async function toCapture(raw: { shots?: RawShot[]; title?: string; url?: string; mode?: string }, sizes: DeviceSize[]): Promise<Capture> {
  const shots: Shot[] = [], failed: ShotError[] = [];
  for (const r of raw.shots ?? []) {
    const size = sizes.find((x) => x.id === r.device);
    const base = { device: String(r.device ?? 'custom'), width: n(r.width, size?.width), height: n(r.height, size?.height) };
    if (r.error || typeof r.image !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(r.image)) { failed.push({ ...base, error: r.error || 'No screenshot came back.' }); continue; }
    try {
      shots.push({ ...base, dsf: n(r.dsf, 1), mobile: !!r.mobile, image: await dataUrlToBlob(r.image), imageW: n(r.imageW, base.width), imageH: n(r.imageH), page: { w: n(r.page?.w, base.width), h: n(r.page?.h) }, truncated: !!r.truncated, loaded: r.loaded !== false, facts: sanitizeFacts(r.facts), perf: perfOf(r.perf), keyboard: keyboardOf(r.keyboard), ...(consentOf(r.consent) ? { consent: consentOf(r.consent) } : {}), ...(statesOf(r.states) ? { states: statesOf(r.states) } : {}), ...(r.applied && typeof r.applied === 'object' ? { applied: Object.fromEntries(Object.entries(r.applied as Record<string, unknown>).filter(([, v]) => typeof v === 'number').slice(0, 12)) as Record<string, number> } : {}) });
    } catch (e) { failed.push({ ...base, error: (e as Error).message }); }
  }
  if (!shots.length) throw new Error(failed[0]?.error ?? 'Nothing could be captured.');
  const title = shots[0].facts.source.title || raw.title || 'Captured page';
  let snapshot: Snapshot | undefined, snapshotError: string | undefined, edited: { applied: number; missing: number } | undefined;
  const snapshots: Record<string, Snapshot> = {};
  for (const r of raw.shots ?? []) {
    const sn = snapshotOf(r.snapshot, n(r.width));
    if (sn && 'error' in sn) snapshotError = sn.error;
    else if (sn) { snapshots[String(r.device)] = sn; if (!snapshot || sn.width > snapshot.width) snapshot = sn; }
    const e = r.edited as Record<string, unknown> | undefined;
    if (e && typeof e === 'object' && typeof e.applied === 'number') edited = { applied: n(e.applied), missing: n(e.missing) };
  }
  return { id: `cap-${Date.now().toString(36)}`, url: String(raw.url ?? shots[0].facts.source.url ?? ''), title, capturedAt: new Date().toISOString(), mode: raw.mode === 'tab' ? 'tab' : 'url', shots, failed, ...(snapshot ? { snapshot } : {}), ...(Object.keys(snapshots).length > 1 ? { snapshots } : {}), ...(snapshotError ? { snapshotError } : {}), ...(edited ? { editResult: edited } : {}) } as Capture;
}

/** Renders the page at each size in the user's browser and returns screenshots + measurements. */
export async function capturePage(target: { url: string } | { tabId: number }, sizes: DeviceSize[], onProgress?: (t: string) => void, opts: { patches?: string[]; snapshot?: boolean; edits?: PageEdit[] } = {}): Promise<Capture> {
  const payload = 'url' in target ? { url: normaliseUrl(target.url) } : { tabId: target.tabId };
  const raw = await ask<{ shots?: RawShot[]; title?: string; url?: string; mode?: string; error?: string }>('cs-reader-capture', { ...payload, devices: sizes, ...(opts.patches?.length ? { patches: opts.patches } : {}), ...(opts.snapshot ? { snapshot: true } : {}), ...(opts.edits?.length ? { edits: opts.edits } : {}) }, 60000 + sizes.length * 45000, onProgress);
  return toCapture(raw, sizes);
}

export async function listOpenTabs(): Promise<{ id: number; title: string; url: string }[]> {
  const r = await ask<{ tabs?: { id: number; title: string; url: string }[] }>('cs-reader-tabs', {}, 10000);
  return (r.tabs ?? []).filter((t) => typeof t.id === 'number' && /^https?:/.test(t.url));
}

// ---------------------------------------------------------------- storage (IndexedDB)

const DB = 'conversion-studio-captures', STORE = 'captures';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser can’t store captures.')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('Couldn’t open capture storage.'));
  });
}
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const d = await db(); return new Promise((resolve, reject) => { const t = d.transaction(STORE, mode); const req = fn(t.objectStore(STORE)); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); t.oncomplete = () => d.close(); }); };
export const saveCapture = (c: Capture) => tx('readwrite', (s) => s.put(c)).then(() => c.id);
export const loadCapture = (id: string) => tx<Capture | undefined>('readonly', (s) => s.get(id) as IDBRequest<Capture | undefined>);
export const deleteCapture = (id: string) => tx('readwrite', (s) => s.delete(id)).then(() => undefined);

/** Opens the real page in its own window at an exact viewport for hands-on testing (extension 2.3+). */
export async function openLive(url: string, size: { width: number; height: number; mobile: boolean }): Promise<{ scale: number }> {
  const r = await ask<{ ok?: boolean; scale?: number }>('cs-reader-live', { url: normaliseUrl(url), device: size, screen: { w: window.screen?.availWidth, h: window.screen?.availHeight } }, 20000);
  return { scale: r.scale ?? 1 };
}
