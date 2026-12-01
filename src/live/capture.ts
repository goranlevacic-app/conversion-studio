// Captures of real production pages: one full-page screenshot plus measurements per device size,
// made by the Reader extension in the user's own browser. Kept in IndexedDB (screenshots are too big
// for localStorage); not part of backups or sync.
import { sanitizeFacts, type PageFacts } from './facts';
import { ask, normaliseUrl } from './extension';

export interface DeviceSize { id: string; label: string; width: number; height: number; dsf: number; mobile: boolean }
export const DEVICE_SIZES: DeviceSize[] = [
  { id: 'mobile', label: 'Mobile', width: 390, height: 844, dsf: 2, mobile: true },
  { id: 'tablet', label: 'Tablet', width: 768, height: 1024, dsf: 1, mobile: true },
  { id: 'desktop', label: 'Desktop', width: 1440, height: 900, dsf: 1, mobile: false },
];
export const customSize = (width: number, height: number): DeviceSize => ({ id: `custom-${width}x${height}`, label: `${width}×${height}`, width, height, dsf: width < 600 ? 2 : 1, mobile: width < 1024 });

export interface Shot {
  device: string; width: number; height: number; dsf: number; mobile: boolean;
  image: Blob; imageW: number; imageH: number; page: { w: number; h: number };
  truncated: boolean; loaded: boolean; facts: PageFacts;
}
export interface ShotError { device: string; width: number; height: number; error: string }
export interface Capture { id: string; url: string; title: string; capturedAt: string; mode: 'url' | 'tab'; shots: Shot[]; failed: ShotError[] }

const dataUrlToBlob = async (u: string) => (await fetch(u)).blob();
const n = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

type RawShot = { device?: string; width?: number; height?: number; dsf?: number; mobile?: boolean; image?: string; imageW?: number; imageH?: number; page?: { w: number; h: number }; truncated?: boolean; loaded?: boolean; facts?: unknown; error?: string };
export async function toCapture(raw: { shots?: RawShot[]; title?: string; url?: string; mode?: string }, sizes: DeviceSize[]): Promise<Capture> {
  const shots: Shot[] = [], failed: ShotError[] = [];
  for (const r of raw.shots ?? []) {
    const size = sizes.find((x) => x.id === r.device);
    const base = { device: String(r.device ?? 'custom'), width: n(r.width, size?.width), height: n(r.height, size?.height) };
    if (r.error || typeof r.image !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(r.image)) { failed.push({ ...base, error: r.error || 'No screenshot came back.' }); continue; }
    try {
      shots.push({ ...base, dsf: n(r.dsf, 1), mobile: !!r.mobile, image: await dataUrlToBlob(r.image), imageW: n(r.imageW, base.width), imageH: n(r.imageH), page: { w: n(r.page?.w, base.width), h: n(r.page?.h) }, truncated: !!r.truncated, loaded: r.loaded !== false, facts: sanitizeFacts(r.facts) });
    } catch (e) { failed.push({ ...base, error: (e as Error).message }); }
  }
  if (!shots.length) throw new Error(failed[0]?.error ?? 'Nothing could be captured.');
  const title = shots[0].facts.source.title || raw.title || 'Captured page';
  return { id: `cap-${Date.now().toString(36)}`, url: String(raw.url ?? shots[0].facts.source.url ?? ''), title, capturedAt: new Date().toISOString(), mode: raw.mode === 'tab' ? 'tab' : 'url', shots, failed };
}

/** Renders the page at each size in the user's browser and returns screenshots + measurements. */
export async function capturePage(target: { url: string } | { tabId: number }, sizes: DeviceSize[], onProgress?: (t: string) => void): Promise<Capture> {
  const payload = 'url' in target ? { url: normaliseUrl(target.url) } : { tabId: target.tabId };
  const raw = await ask<{ shots?: RawShot[]; title?: string; url?: string; mode?: string; error?: string }>('cs-reader-capture', { ...payload, devices: sizes }, 60000 + sizes.length * 45000, onProgress);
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
