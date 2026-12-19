// The analysis library: every page audit (live page or Figma) and screenshot review in a project,
// with names, archive, duplicate and a recoverable delete.
//
// What "saved" means here: an analysis is written to this browser the moment it finishes. Page
// audits keep the full capture (screenshots at every size, the page's structure and measurements)
// in IndexedDB; the scores, findings and recommendations are worked out from that capture each time
// it opens, so they are never out of step with it. Edits you made in Design analysis are stored per
// page. Deleting moves an analysis to Recently deleted for 30 days; only "Delete forever" (or the
// 30 days running out) removes its capture and edits.
import { readIndex, writeIndex, loadCaptures, sessionCaptures, type PageRef } from './pages';
import { readScreens, writeScreens } from './screens';
import type { ScreenReview } from './screenshot';
import { projectOf } from '../project/store';
import { persist } from '../lib/persist';
import { saveCapture, deleteCapture, type Capture } from '../live/capture';

export type AnalysisKind = 'page' | 'figma' | 'screen';
export const KIND_LABEL: Record<AnalysisKind, string> = { page: 'Live page', figma: 'Figma design', screen: 'Screenshot review' };

export interface Analysis {
  id: string;
  kind: AnalysisKind;
  name: string;
  /** The page's own title when the analysis was renamed. */
  originalName?: string;
  /** Address, Figma page type, or what a screenshot review is. */
  detail: string;
  createdAt: string;
  updatedAt: string;
  /** Overall score (page audits only; a screenshot review is a checklist, not a score). */
  score: number | null;
  archived: boolean;
  projectId: string;
  /** One size of a design compared against another (made by the optimiser); shown, but marked. */
  variant?: boolean;
  /** Someone else's page, kept to compare against. */
  reference?: boolean;
}

export interface TrashEntry { kind: 'page'; ref: PageRef; deletedAt: string }
export interface TrashScreen { kind: 'screen'; screen: ScreenReview; deletedAt: string }
export type Trashed = TrashEntry | TrashScreen;

export const TRASH_KEY = 'conversion-studio/audit/trash/v1';
export const TRASH_DAYS = 30;
export const LIBRARY_EVENT = 'cs:library';
const DAY = 86_400_000;

const now = () => new Date().toISOString();
const changed = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LIBRARY_EVENT)); };

export const readTrash = (): Trashed[] => {
  try { const v = JSON.parse(localStorage.getItem(TRASH_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && (x.kind === 'page' ? x.ref?.captureId : x.screen?.id)) : []; } catch { return []; }
};
const writeTrash = (t: Trashed[]) => persist(TRASH_KEY, JSON.stringify(t.slice(0, 300)));
const trashId = (t: Trashed) => (t.kind === 'page' ? t.ref.captureId : t.screen.id);

const fromRef = (p: PageRef, score: (p: PageRef) => number | null): Analysis => ({
  id: p.captureId, kind: p.source === 'figma' ? 'figma' : 'page', name: p.title, originalName: p.pageTitle,
  detail: p.source === 'figma' ? `Figma · ${p.pageType}` : p.url.replace(/^https?:\/\//, '').replace(/\/$/, ''),
  createdAt: p.capturedAt, updatedAt: p.updatedAt ?? p.capturedAt, score: score(p), archived: !!p.archived, projectId: projectOf(p), variant: p.variant, reference: p.reference,
});
const fromScreen = (s: ScreenReview): Analysis => ({
  id: s.id, kind: 'screen', name: s.name, detail: 'Colours measured, checklist judged',
  createdAt: s.createdAt, updatedAt: s.updatedAt ?? s.createdAt, score: null, archived: !!s.archived, projectId: projectOf(s),
});

/** Everything in a project that hasn't been deleted, newest first. */
export function listAnalyses(projectId: string, score: (p: PageRef) => number | null = (p) => p.overall): Analysis[] {
  return [
    ...readIndex().filter((p) => projectOf(p) === projectId).map((p) => fromRef(p, score)),
    ...readScreens().filter((s) => projectOf(s) === projectId).map(fromScreen),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface DeletedAnalysis extends Analysis { deletedAt: string; /** Days until it is removed for good. */ daysLeft: number }
export function listDeleted(projectId: string, at = Date.now(), score: (p: PageRef) => number | null = (p) => p.overall): DeletedAnalysis[] {
  return readTrash()
    .map((t) => ({ ...(t.kind === 'page' ? fromRef(t.ref, score) : fromScreen(t.screen)), deletedAt: t.deletedAt, daysLeft: Math.max(0, Math.ceil((Date.parse(t.deletedAt) + TRASH_DAYS * DAY - at) / DAY)) }))
    .filter((a) => a.projectId === projectId)
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

// ---------------------------------------------------------------- rename, archive

/** Gives an analysis your own name (blank restores the page's title). Returns false if it isn't found. */
export function renameAnalysis(id: string, name: string): boolean {
  const n = name.trim().replace(/\s+/g, ' ').slice(0, 120);
  const refs = readIndex(), i = refs.findIndex((p) => p.captureId === id);
  if (i >= 0) {
    const p = refs[i], original = p.pageTitle ?? p.title;
    const title = n || original;
    refs[i] = { ...p, title, pageTitle: title === original ? undefined : original, updatedAt: now() };
    if (!refs[i].pageTitle) delete refs[i].pageTitle;
    writeIndex(refs); changed(); return true;
  }
  const sc = readScreens(), j = sc.findIndex((s) => s.id === id);
  if (j >= 0 && n) { sc[j] = { ...sc[j], name: n, updatedAt: now() }; writeScreens(sc); changed(); return true; }
  return false;
}

/** Archives (or brings back) analyses. Returns how many changed. */
export function setArchived(ids: string[], archived: boolean): number {
  const want = new Set(ids); let n = 0;
  const refs = readIndex().map((p) => { if (!want.has(p.captureId) || !!p.archived === archived) return p; n++; const q = { ...p, updatedAt: now() }; if (archived) q.archived = true; else delete q.archived; return q; });
  const sc = readScreens().map((s) => { if (!want.has(s.id) || !!s.archived === archived) return s; n++; const q = { ...s, updatedAt: now() }; if (archived) q.archived = true; else delete q.archived; return q; });
  if (n) { writeIndex(refs); writeScreens(sc); changed(); }
  return n;
}

/** Marks pages as reference (someone else's, kept to compare against) or back as your own. Returns how many changed. */
export function setReference(ids: string[], on: boolean): number {
  const want = new Set(ids); let n = 0;
  const refs = readIndex().map((p) => { if (!want.has(p.captureId) || !!p.reference === on) return p; n++; const q = { ...p, updatedAt: now() }; if (on) q.reference = true; else delete q.reference; return q; });
  if (n) { writeIndex(refs); changed(); }
  return n;
}

let pendingCompare: string | null = null;
/** Compare opens with this analysis on the left. */
export const requestCompare = (id: string) => { pendingCompare = id; };
export const takeCompare = () => { const p = pendingCompare; pendingCompare = null; return p; };

// ---------------------------------------------------------------- per-page data

/** Local-storage keys that belong to one page audit (Design analysis edits: context, tokens, system, intended order). */
export const pageKeys = (id: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('conversion-studio/') && !k.startsWith(TRASH_KEY) && (k.endsWith(`/${id}`) || k.includes(`/${id}:`))) out.push(k);
  }
  return out;
};

const uid = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
export const copyName = (name: string, taken: Set<string>) => {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  for (let i = 1; ; i++) { const c = `${base} (copy${i > 1 ? ` ${i}` : ''})`; if (!taken.has(c)) return c; }
};

/**
 * Makes an independent copy: the capture with all its screenshots and measurements, and the page's
 * Design analysis edits. Findings' statuses and decisions stay with the original. Returns the new id.
 */
export async function duplicateAnalysis(id: string): Promise<string> {
  const refs = readIndex(), ref = refs.find((p) => p.captureId === id);
  if (ref) {
    const [cap] = await loadCaptures([id]);
    if (!cap) throw new Error('The capture isn’t stored in this browser, so it can’t be copied.');
    const nid = uid('cap-');
    const copy: Capture = { ...cap, id: nid };
    sessionCaptures.set(nid, copy);
    await saveCapture(copy);
    for (const k of pageKeys(id)) { const v = localStorage.getItem(k); if (v !== null) persist(k.replace(`/${id}`, `/${nid}`), v); }
    const taken = new Set(refs.map((p) => p.title));
    const nref: PageRef = { ...ref, captureId: nid, title: copyName(ref.title, taken), pageTitle: ref.pageTitle ?? ref.title, updatedAt: now() };
    delete nref.archived;
    const at = refs.indexOf(ref);
    writeIndex([...refs.slice(0, at), nref, ...refs.slice(at)]);
    changed(); return nid;
  }
  const sc = readScreens(), s = sc.find((x) => x.id === id);
  if (!s) throw new Error('This analysis no longer exists.');
  const nid = uid('scr-');
  const copy: ScreenReview = { ...structuredCloneSafe(s), id: nid, name: copyName(s.name, new Set(sc.map((x) => x.name))), createdAt: now(), updatedAt: now() };
  delete copy.archived;
  writeScreens([copy, ...sc]);
  changed(); return nid;
}
const structuredCloneSafe = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ---------------------------------------------------------------- delete, restore, delete forever

/** Moves analyses to Recently deleted. Their captures and edits stay until deleted forever. Returns how many moved. */
export function trashAnalyses(ids: string[], at = now()): number {
  const want = new Set(ids);
  const refs = readIndex(), sc = readScreens();
  const out: Trashed[] = [
    ...refs.filter((p) => want.has(p.captureId)).map((ref): TrashEntry => ({ kind: 'page', ref, deletedAt: at })),
    ...sc.filter((s) => want.has(s.id)).map((screen): TrashScreen => ({ kind: 'screen', screen, deletedAt: at })),
  ];
  if (!out.length) return 0;
  writeIndex(refs.filter((p) => !want.has(p.captureId)));
  writeScreens(sc.filter((s) => !want.has(s.id)));
  const moved = new Set(out.map(trashId));
  writeTrash([...out, ...readTrash().filter((t) => !moved.has(trashId(t)))]);
  changed(); return out.length;
}

/** Puts deleted analyses back where they were. Returns how many came back. */
export function restoreAnalyses(ids: string[]): number {
  const want = new Set(ids), trash = readTrash();
  const back = trash.filter((t) => want.has(trashId(t)));
  if (!back.length) return 0;
  const pages = back.filter((t): t is TrashEntry => t.kind === 'page').map((t) => t.ref);
  const screens = back.filter((t): t is TrashScreen => t.kind === 'screen').map((t) => t.screen);
  const ids2 = new Set(back.map(trashId));
  const refs = readIndex().filter((p) => !ids2.has(p.captureId));
  writeIndex([...pages, ...refs].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt)));
  writeScreens([...screens, ...readScreens().filter((s) => !ids2.has(s.id))].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  writeTrash(trash.filter((t) => !want.has(trashId(t))));
  changed(); return back.length;
}

/** Removes analyses from Recently deleted for good: the capture, its screenshots and its edits. */
export async function purgeAnalyses(ids: string[]): Promise<number> {
  const want = new Set(ids), trash = readTrash();
  const gone = trash.filter((t) => want.has(trashId(t)));
  for (const t of gone) {
    if (t.kind !== 'page') continue;
    const id = t.ref.captureId;
    sessionCaptures.delete(id);
    await deleteCapture(id).catch(() => undefined);
    for (const k of pageKeys(id)) localStorage.removeItem(k);
    dropSnapshot(id);
  }
  writeTrash(trash.filter((t) => !want.has(trashId(t))));
  changed(); return gone.length;
}

/** Deletes for good whatever has been in Recently deleted for more than 30 days. */
export async function purgeExpired(at = Date.now()): Promise<number> {
  const old = readTrash().filter((t) => at - Date.parse(t.deletedAt) > TRASH_DAYS * DAY).map(trashId);
  return old.length ? purgeAnalyses(old) : 0;
}

/** True while a capture is waiting in Recently deleted (so nothing else removes it). */
export const inTrash = (captureId: string) => readTrash().some((t) => t.kind === 'page' && t.ref.captureId === captureId);

const SNAPSHOTS_KEY = 'conversion-studio/cloud/pages/v1';
function dropSnapshot(id: string) {
  try {
    const s = JSON.parse(localStorage.getItem(SNAPSHOTS_KEY) ?? '{}') as Record<string, unknown>;
    if (s && id in s) { delete s[id]; persist(SNAPSHOTS_KEY, JSON.stringify(s)); }
  } catch { /* nothing cached */ }
}

// ---------------------------------------------------------------- search, filter, sort

export type Band = 'good' | 'fair' | 'poor' | 'none';
export const bandOf = (score: number | null): Band => (score === null ? 'none' : score >= 85 ? 'good' : score >= 65 ? 'fair' : 'poor');
export type SortBy = 'newest' | 'oldest' | 'name' | 'score-low' | 'score-high';
export interface Query { text?: string; kind?: AnalysisKind | 'all'; band?: Band | 'all'; sort?: SortBy }

export function queryAnalyses<T extends Analysis>(list: T[], q: Query): T[] {
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = list.filter((a) =>
    (!q.kind || q.kind === 'all' || a.kind === q.kind) &&
    (!q.band || q.band === 'all' || bandOf(a.score) === q.band) &&
    words.every((w) => `${a.name} ${a.originalName ?? ''} ${a.detail} ${KIND_LABEL[a.kind]}`.toLowerCase().includes(w)));
  const byScore = (dir: 1 | -1) => (a: T, b: T) => (a.score === null ? 1 : b.score === null ? -1 : dir * (a.score - b.score));
  const sorters: Record<SortBy, (a: T, b: T) => number> = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }),
    'score-low': byScore(1),
    'score-high': byScore(-1),
  };
  return [...out].sort(sorters[q.sort ?? 'newest']);
}

// ---------------------------------------------------------------- storage

/** Asks the browser to keep this site's data even when space runs low (browsers may decide on their own). */
export async function keepStorage(): Promise<boolean | null> {
  try { const s = navigator.storage; if (!s?.persist) return null; return (await s.persisted?.()) || (await s.persist()); } catch { return null; }
}
export async function storageInfo(): Promise<{ usedMB: number; quotaMB: number; persisted: boolean | null } | null> {
  try {
    const s = navigator.storage; if (!s?.estimate) return null;
    const e = await s.estimate();
    return { usedMB: Math.round(((e.usage ?? 0) / 1048576) * 10) / 10, quotaMB: Math.round((e.quota ?? 0) / 1048576), persisted: (await s.persisted?.()) ?? null };
  } catch { return null; }
}
