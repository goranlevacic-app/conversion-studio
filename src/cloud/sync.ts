// Two-way sync of one project between this browser and the cloud.
//
// Each object is compared with the version last synced (a hash per object, kept here):
//   changed here only   → sent
//   changed there only  → taken
//   changed on both     → this browser's version is kept and sent (last write wins), and counted
//   deleted here        → a deletion marker is sent, so other devices remove it too
//   deleted there       → removed here, unless it was changed here since (then it is sent back)
// The cloud's clock orders changes; this browser only remembers the newest change it has seen.
import { persist } from '../lib/persist';
import { DEFAULT_PROJECT, listProjects, PROJECT_EVENT, PROJECTS_KEY, type Project } from '../project/store';
import { ADAPTERS, SYNCED_EVENT, type Adapter } from './kinds';
import type { ItemKind, ItemRow, Remote, Role } from './remote';

export const SYNC_STATE_KEY = 'conversion-studio/cloud/sync/v1';
interface ProjectSync { cloudId: string; pulledAt: string | null; hashes: Record<string, string>; lastSync?: string; role?: Role; held?: number }
type SyncState = Record<string, ProjectSync>;

export const readSyncState = (): SyncState => { try { return JSON.parse(localStorage.getItem(SYNC_STATE_KEY) ?? '{}') ?? {}; } catch { return {}; } };
const writeSyncState = (s: SyncState) => persist(SYNC_STATE_KEY, JSON.stringify(s));
export const syncOf = (localId: string): ProjectSync | null => readSyncState()[localId] ?? null;
export const cloudIdOf = (localId: string) => syncOf(localId)?.cloudId ?? null;
export const localIdOf = (cloudId: string) => Object.entries(readSyncState()).find(([, v]) => v.cloudId === cloudId)?.[0] ?? null;

/** Key-order independent JSON, so the same object hashes the same after a round trip through Postgres. */
export function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map((x) => stable(x === undefined ? null : x)).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
}
/** FNV-1a over the stable JSON (53 bits is plenty to detect a change). */
export function hashOf(v: unknown): string {
  const s = stable(v);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

/** held: changes made here that weren't sent because this account can only view the project. */
export interface SyncResult { sent: number; received: number; removed: number; conflicts: number; held: number; kinds: ItemKind[]; at: string }

export function linkProject(localId: string, cloudId: string, role: Role = 'owner') {
  const s = readSyncState();
  s[localId] = { cloudId, pulledAt: null, hashes: {}, role };
  writeSyncState(s);
  window.dispatchEvent(new CustomEvent(PROJECT_EVENT));
}
export function unlinkProject(localId: string) { const s = readSyncState(); delete s[localId]; writeSyncState(s); window.dispatchEvent(new CustomEvent(PROJECT_EVENT)); }

/** Creates (or updates) the local project for a cloud project, so it can be opened on this device. */
export function adoptProject(p: { id: string; name: string; goal: string | null; role?: Role }): string {
  const existing = localIdOf(p.id);
  const store = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? 'null') ?? { items: listProjects(), activeId: DEFAULT_PROJECT };
  const items: Project[] = store.items ?? listProjects();
  const now = new Date().toISOString();
  const localId = existing ?? p.id;
  const mine = items.find((x) => x.id === localId);
  const next = mine ? items.map((x) => (x.id === localId ? { ...x, name: p.name, goal: p.goal ?? undefined, updatedAt: now } : x)) : [...items, { id: localId, name: p.name, goal: p.goal ?? undefined, createdAt: now, updatedAt: now }];
  persist(PROJECTS_KEY, JSON.stringify({ ...store, items: next }));
  if (!existing) linkProject(localId, p.id, p.role);
  else if (p.role) { const s = readSyncState(); s[localId] = { ...s[localId], role: p.role }; writeSyncState(s); }
  window.dispatchEvent(new CustomEvent(PROJECT_EVENT));
  return localId;
}

let running: Promise<SyncResult> | null = null;
/** Syncs one linked project. Calls made while a sync runs wait for it. */
export function syncProject(remote: Remote, localId: string, adapters: Adapter[] = ADAPTERS): Promise<SyncResult> {
  if (running) return running.then(() => syncProject(remote, localId, adapters));
  running = run(remote, localId, adapters).finally(() => { running = null; });
  return running;
}

async function run(remote: Remote, localId: string, adapters: Adapter[]): Promise<SyncResult> {
  const st = syncOf(localId);
  if (!st) throw new Error('This project isn’t saved to the cloud.');
  const res: SyncResult = { sent: 0, received: 0, removed: 0, conflicts: 0, held: 0, kinds: [], at: new Date().toISOString() };
  const hashes = { ...st.hashes };
  const byKind = new Map(adapters.map((a) => [a.kind, a]));
  const mine = async (a: Adapter) => (await a.read()).filter((x) => (x.projectId || DEFAULT_PROJECT) === localId);
  const local = new Map<ItemKind, Map<string, unknown>>();
  for (const a of adapters) local.set(a.kind, new Map((await mine(a)).map((x) => [x.id, x.data])));

  // 1. Take what changed in the cloud.
  // Overlap by five minutes: a change committed late with an earlier timestamp is still seen (repeats are no-ops).
  const rows = await remote.pull(st.cloudId, st.pulledAt ? new Date(Date.parse(st.pulledAt) - 5 * 60_000).toISOString() : null);
  let pulledAt = st.pulledAt;
  const put = new Map<ItemKind, { id: string; data: unknown }[]>(), drop = new Map<ItemKind, string[]>();
  for (const r of rows) {
    if (r.updated_at && (!pulledAt || r.updated_at > pulledAt)) pulledAt = r.updated_at;
    const a = byKind.get(r.kind); if (!a) continue;
    const key = `${r.kind}:${r.id}`, here = local.get(r.kind)!, base = hashes[key];
    const has = here.has(r.id), localHash = has ? hashOf(here.get(r.id)) : null;
    const changedHere = has && localHash !== base;
    if (r.deleted) {
      if (has && !changedHere) { (drop.get(r.kind) ?? drop.set(r.kind, []).get(r.kind)!).push(r.id); here.delete(r.id); res.removed++; }
      if (!has || !changedHere) delete hashes[key];
      continue;
    }
    const remoteHash = hashOf(r.data);
    if (has && localHash === remoteHash) { hashes[key] = remoteHash; continue; }
    if (has && changedHere && base !== undefined) { res.conflicts++; continue; } // changed on both: ours is kept and sent
    if (!has && base !== undefined && remoteHash === base) continue; // deleted here, unchanged there: the deletion is sent
    (put.get(r.kind) ?? put.set(r.kind, []).get(r.kind)!).push({ id: r.id, data: r.data });
    here.set(r.id, r.data); hashes[key] = remoteHash; res.received++;
  }
  for (const a of adapters) {
    const p = put.get(a.kind) ?? [], d = drop.get(a.kind) ?? [];
    if (p.length || d.length) { a.apply(p, d, localId); res.kinds.push(a.kind); }
  }

  // 2. Send what changed here.
  const out: ItemRow[] = [];
  for (const a of adapters) {
    const here = local.get(a.kind)!;
    for (const [id, data] of here) { const key = `${a.kind}:${id}`, h = hashOf(data); if (hashes[key] !== h) { out.push({ project_id: st.cloudId, kind: a.kind, id, data, deleted: false }); hashes[key] = h; } }
    for (const key of Object.keys(hashes)) {
      const [kind, ...rest] = key.split(':'); const id = rest.join(':');
      if (kind === a.kind && !here.has(id)) { out.push({ project_id: st.cloudId, kind: a.kind, id, data: {}, deleted: true }); delete hashes[key]; }
    }
  }
  if (st.role === 'viewer') {
    // Viewers only receive. What they change here stays here (and is counted so the UI can say so).
    res.held = out.length;
    for (const r of out) { const key = `${r.kind}:${r.id}`; if (r.deleted) hashes[key] = st.hashes[key]; else if (st.hashes[key] !== undefined) hashes[key] = st.hashes[key]; else delete hashes[key]; }
  } else {
    if (out.length) await remote.push(out);
    res.sent = out.length;
  }

  const s = readSyncState();
  if (s[localId]) { s[localId] = { ...s[localId], pulledAt, hashes, lastSync: res.at }; writeSyncState(s); }
  if (res.kinds.length) window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: { kinds: res.kinds, projectId: localId } }));
  return res;
}
