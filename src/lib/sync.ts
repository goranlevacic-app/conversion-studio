// Cloud sync through a secret GitHub Gist in the user's own account. No server of ours is involved:
// the browser talks to api.github.com with a token the user creates (fine-grained, "Gists" permission only).
// The token and sync bookkeeping live under `cs-sync/`, outside the backup prefixes, so they are never uploaded.
import { makeBackup, restoreBackup, parseBackup, BACKUP_FORMAT, type Backup } from './persist';

export const SYNC_FILE = 'conversion-studio-sync.json';
const CFG = 'cs-sync/config/v1';
const STATE = 'cs-sync/state/v1';
const API = 'https://api.github.com';

export interface SyncConfig { token: string; gistId: string | null; auto: boolean }
export interface SyncState { lastSyncAt: number | null; remoteUpdatedAt: string | null; localHash: string | null }
export interface Remote { backup: Backup; updatedAt: string; device: string }

const get = <T,>(k: string, fb: T): T => { try { const v = localStorage.getItem(k); return v ? { ...fb, ...JSON.parse(v) } : fb; } catch { return fb; } };
const set = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* reported elsewhere */ } };

export const readConfig = (): SyncConfig | null => { const c = get<SyncConfig | null>(CFG, null); return c && c.token ? c : null; };
export const saveConfig = (c: SyncConfig) => set(CFG, c);
export const readState = (): SyncState => get<SyncState>(STATE, { lastSyncAt: null, remoteUpdatedAt: null, localHash: null });
const saveState = (s: SyncState) => set(STATE, s);
export const disconnect = () => { try { localStorage.removeItem(CFG); localStorage.removeItem(STATE); } catch { /* ignore */ } };

/** Stable fingerprint of this browser's app data (FNV-1a over sorted entries). */
export function localHash(data = makeBackup().data): string {
  let h = 0x811c9dc5;
  for (const k of Object.keys(data).sort()) { const s = k + '\u0000' + data[k] + '\u0001'; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } }
  return h.toString(16);
}
export const hasLocalChanges = () => readState().localHash !== localHash();

const deviceName = () => { const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''; return /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Browser'; };

export class SyncError extends Error { constructor(msg: string, public status = 0) { super(msg); } }

async function gh(token: string, path: string, init: RequestInit = {}): Promise<any> {
  let r: Response;
  try {
    r = await fetch(API + path, { ...init, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch { throw new SyncError('Couldn’t reach GitHub. Check your connection and try again.'); }
  if (r.status === 401) throw new SyncError('GitHub rejected the token. It may have expired or been revoked: create a new one.', 401);
  if (r.status === 403) throw new SyncError('The token isn’t allowed to use gists. Give it the “Gists: Read and write” account permission.', 403);
  if (r.status === 404) throw new SyncError('The sync gist wasn’t found. It may have been deleted, or belongs to another account.', 404);
  if (!r.ok) throw new SyncError(`GitHub returned an error (${r.status}). Try again later.`, r.status);
  return r.json();
}

const payload = (b: Backup) => JSON.stringify({ ...b, device: deviceName() });

export async function createGist(token: string): Promise<string> {
  const b = makeBackup();
  const j = await gh(token, '/gists', { method: 'POST', body: JSON.stringify({ description: 'Conversion Studio sync (created by the app; secret gist)', public: false, files: { [SYNC_FILE]: { content: payload(b) } } }) });
  saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: j.updated_at, localHash: localHash(b.data) });
  return j.id;
}

export async function readRemote(token: string, gistId: string): Promise<Remote | null> {
  const j = await gh(token, `/gists/${encodeURIComponent(gistId)}`);
  const f = j.files?.[SYNC_FILE];
  if (!f) return null;
  let text: string = f.content ?? '';
  if (f.truncated && f.raw_url) { try { text = await (await fetch(f.raw_url)).text(); } catch { throw new SyncError('Couldn’t download the full sync file from GitHub.'); } }
  try {
    const raw = JSON.parse(text);
    return { backup: parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, createdAt: raw.createdAt, data: raw.data })), updatedAt: j.updated_at, device: raw.device ?? 'another device' };
  } catch (e) { throw new SyncError(`The sync file in the gist isn’t valid (${(e as Error).message})`); }
}

export async function push(token: string, gistId: string): Promise<void> {
  const b = makeBackup();
  const j = await gh(token, `/gists/${encodeURIComponent(gistId)}`, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: payload(b) } } }) });
  saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: j.updated_at, localHash: localHash(b.data) });
}

/** Replaces this browser's data with the cloud copy. Caller reloads the page. */
export function pull(r: Remote) {
  restoreBackup(r.backup);
  saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: r.updatedAt, localHash: localHash(r.backup.data) });
}

export type SyncResult =
  | { kind: 'pushed' } | { kind: 'pulled' } | { kind: 'up-to-date' }
  | { kind: 'conflict'; remote: Remote } | { kind: 'remote-newer'; remote: Remote };

/**
 * Two-way sync, never silently overwriting work:
 * - only this browser changed → upload; only the cloud changed → download;
 * - both changed since the last sync → conflict, the user chooses.
 */
export async function syncNow(cfg: SyncConfig, opts: { allowPull?: boolean } = {}): Promise<SyncResult> {
  const allowPull = opts.allowPull ?? true;
  if (!cfg.gistId) throw new SyncError('Not connected to a sync gist yet.');
  const st = readState();
  const remote = await readRemote(cfg.token, cfg.gistId);
  const dirty = st.localHash !== localHash();
  if (!remote) { await push(cfg.token, cfg.gistId); return { kind: 'pushed' }; }
  const remoteChanged = remote.updatedAt !== st.remoteUpdatedAt;
  if (remoteChanged && dirty) {
    // Identical content isn't a real conflict (e.g. first sync of a second device that restored a backup).
    if (localHash(remote.backup.data) === localHash()) { saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: remote.updatedAt, localHash: localHash() }); return { kind: 'up-to-date' }; }
    return { kind: 'conflict', remote };
  }
  if (remoteChanged) { if (!allowPull) return { kind: 'remote-newer', remote }; pull(remote); return { kind: 'pulled' }; }
  if (dirty) { await push(cfg.token, cfg.gistId); return { kind: 'pushed' }; }
  saveState({ ...st, lastSyncAt: Date.now() });
  return { kind: 'up-to-date' };
}
