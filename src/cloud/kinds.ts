// How each kind of object is read from and written to this browser's storage, for syncing.
// Pages are the exception: the cloud gets a summary (scores, findings, a small thumbnail), never the
// full capture. A page that arrives from a teammate is shown from that summary.
import { persist } from '../lib/persist';
import { readIndex, writeIndex, loadCaptures, type PageRef } from '../audit/pages';
import { auditPage } from '../audit/engine';
import { readFlows, FLOWS_KEY } from '../flows/store';
import { fromAuditIssue, type Finding } from '../evidence/finding';
import { readDecisions, readExperiments, readDatasets, DECISIONS_KEY, EXPERIMENTS_KEY, DATASETS_KEY, LEDGER_EVENT } from '../decisions/store';
import type { Capture } from '../live/capture';
import type { ItemKind } from './remote';
import { readMonitors, MONITORS_KEY, MONITOR_EVENT } from '../monitor/store';

export const SYNCED_EVENT = 'cs:synced';
export const PAGE_SNAPSHOTS_KEY = 'conversion-studio/cloud/pages/v1';

export interface PageSnapshot {
  ref: PageRef;
  overall: number | null;
  scores: { id: string; label: string; score: number | null }[];
  findings: Finding[];
  thumb?: string;
  limits: string[];
}

export interface Adapter {
  kind: ItemKind;
  /** Every object of this kind in this browser (all projects). */
  read(): Promise<{ id: string; projectId?: string; data: unknown }[]>;
  /** Applies incoming objects (put) and removals (drop) for one project. */
  apply(put: { id: string; data: unknown }[], drop: string[], projectId: string): void;
}

const readJson = <T>(k: string, fb: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null'); return v ?? fb; } catch { return fb; } };
const strip = <T extends { projectId?: string }>(x: T) => { const { projectId: _p, ...rest } = x; return rest; };

/** An adapter for a plain array of objects with an id, stored under one key. */
function listAdapter(kind: ItemKind, key: string, read: () => { id: string; projectId?: string }[], after?: () => void): Adapter {
  return {
    kind,
    async read() { return read().map((x) => ({ id: x.id, projectId: x.projectId, data: strip(x) })); },
    apply(put, drop, projectId) {
      const all = read();
      const byId = new Map(all.map((x) => [x.id, x]));
      for (const id of drop) if (byId.get(id) && (byId.get(id)!.projectId ?? 'default') === projectId) byId.delete(id);
      for (const p of put) byId.set(p.id, { ...(p.data as object), id: p.id, projectId } as { id: string; projectId: string });
      persist(key, JSON.stringify([...byId.values()]));
      after?.();
    },
  };
}

const ledger = () => window.dispatchEvent(new CustomEvent(LEDGER_EVENT));

const paywalls: Adapter = {
  kind: 'paywall',
  async read() { return (readJson<{ items?: { id: string; projectId?: string }[] }>('conversion-studio/paywalls/v1', {}).items ?? []).map((x) => ({ id: x.id, projectId: x.projectId, data: strip(x) })); },
  apply(put, drop, projectId) {
    const s = readJson<{ items?: { id: string; projectId?: string }[]; activeId?: string }>('conversion-studio/paywalls/v1', {});
    const byId = new Map((s.items ?? []).map((x) => [x.id, x]));
    for (const id of drop) if ((byId.get(id)?.projectId ?? 'default') === projectId) byId.delete(id);
    for (const p of put) byId.set(p.id, { ...(p.data as object), id: p.id, projectId } as { id: string; projectId: string });
    const items = [...byId.values()];
    persist('conversion-studio/paywalls/v1', JSON.stringify({ items, activeId: items.some((x) => x.id === s.activeId) ? s.activeId : items[0]?.id }));
  },
};

// ---------------------------------------------------------------- pages

export const readSnapshots = () => readJson<Record<string, PageSnapshot>>(PAGE_SNAPSHOTS_KEY, {});
const writeSnapshots = (s: Record<string, PageSnapshot>) => persist(PAGE_SNAPSHOTS_KEY, JSON.stringify(s));
export const snapshotOf = (captureId: string): PageSnapshot | null => readSnapshots()[captureId] ?? null;

/** A small first-screen JPEG of the narrowest size (browser only; resolves undefined elsewhere). */
export async function thumbnail(c: Capture, width = 320): Promise<string | undefined> {
  const shot = [...c.shots].sort((a, b) => a.width - b.width)[0];
  if (!shot?.image || typeof document === 'undefined') return undefined;
  let src: string;
  try { src = URL.createObjectURL(shot.image); } catch { return undefined; }
  return new Promise((resolve) => {
    const img = new Image();
    const done = (v?: string) => { clearTimeout(t); try { URL.revokeObjectURL(src); } catch { /* ignore */ } resolve(v); };
    const t = setTimeout(() => done(undefined), 4000);
    img.onload = () => {
      try {
        const scale = width / img.naturalWidth, h = Math.min(img.naturalHeight, Math.round(img.naturalWidth * 1.4));
        const cv = document.createElement('canvas'); cv.width = width; cv.height = Math.round(h * scale);
        const g = cv.getContext('2d'); if (!g) return done(undefined);
        g.drawImage(img, 0, 0, img.naturalWidth, h, 0, 0, cv.width, cv.height);
        const url = cv.toDataURL('image/jpeg', 0.6);
        done(url.length < 120_000 ? url : undefined);
      } catch { done(undefined); }
    };
    img.onerror = () => done(undefined);
    img.src = src;
  });
}

export async function snapshotFromCapture(ref: PageRef, c: Capture): Promise<PageSnapshot> {
  const a = auditPage(c);
  return {
    ref: strip(ref) as PageRef,
    overall: a.overall,
    scores: a.scores.map((s) => ({ id: s.id, label: s.label, score: s.score })),
    findings: a.issues.map((i) => fromAuditIssue(i, ref)).map((f) => ({ ...f, projectId: undefined })),
    thumb: await thumbnail(c),
    limits: a.limits.slice(0, 12),
  };
}

const pages: Adapter = {
  kind: 'page',
  async read() {
    const refs = readIndex();
    const snaps = readSnapshots();
    // Captures that are stored here give a fresh summary; summaries are kept so this runs once per capture.
    const need = refs.filter((r) => !snaps[r.captureId] || snaps[r.captureId].ref.capturedAt !== r.capturedAt);
    if (need.length) {
      const caps = new Map((await loadCaptures(need.map((r) => r.captureId)).catch(() => [] as Capture[])).map((c) => [c.id, c]));
      for (const r of need) { const c = caps.get(r.captureId); if (c) { try { snaps[r.captureId] = await snapshotFromCapture(r, c); } catch { /* skip */ } } }
      writeSnapshots(snaps);
    }
    return refs.filter((r) => snaps[r.captureId]).map((r) => ({ id: r.captureId, projectId: r.projectId, data: { ...snaps[r.captureId], ref: strip(r) } }));
  },
  apply(put, drop, projectId) {
    const refs = readIndex();
    const snaps = readSnapshots();
    const byId = new Map(refs.map((r) => [r.captureId, r]));
    for (const id of drop) if ((byId.get(id)?.projectId ?? 'default') === projectId) { byId.delete(id); delete snaps[id]; }
    for (const p of put) {
      const s = p.data as PageSnapshot;
      if (!s?.ref) continue;
      byId.set(p.id, { ...s.ref, captureId: p.id, projectId });
      snaps[p.id] = { ...s, ref: { ...s.ref, captureId: p.id } };
    }
    writeIndex([...byId.values()]);
    writeSnapshots(snaps);
  },
};

export const ADAPTERS: Adapter[] = [
  pages,
  listAdapter('flow', FLOWS_KEY, () => readFlows() as unknown as { id: string; projectId?: string }[]),
  paywalls,
  listAdapter('cta', 'cta-lab/projects/v1', () => readJson<{ id: string; projectId?: string }[]>('cta-lab/projects/v1', [])),
  listAdapter('study', 'conversion-studio/studies/v1', () => readJson<{ id: string; projectId?: string }[]>('conversion-studio/studies/v1', [])),
  listAdapter('decision', DECISIONS_KEY, readDecisions, ledger),
  listAdapter('experiment', EXPERIMENTS_KEY, readExperiments, ledger),
  listAdapter('dataset', DATASETS_KEY, readDatasets, ledger),
  listAdapter('monitor', MONITORS_KEY, readMonitors, () => window.dispatchEvent(new CustomEvent(MONITOR_EVENT))),
];
