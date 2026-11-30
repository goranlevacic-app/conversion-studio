// Cloud sync through a secret GitHub Gist in the user's own account, end-to-end encrypted.
// No server of ours: the browser talks to api.github.com with a token the user creates
// (fine-grained, "Gists" permission only). Data is encrypted with a key derived from the user's
// passphrase before upload (see syncCrypto.ts), so the gist, its link and GitHub only see ciphertext.
// The token, the derived key and sync bookkeeping live under `cs-sync/`, outside the backup prefixes,
// so they are never uploaded or included in backups.
import { makeBackup, restoreBackup, parseBackup, BACKUP_FORMAT, type Backup } from './persist';
import { deriveKey, encrypt, decrypt, isEnvelope, DecryptError, type KeyMaterial } from './syncCrypto';

export const SYNC_FILE = 'conversion-studio-sync.json';
const CFG = 'cs-sync/config/v1';
const STATE = 'cs-sync/state/v1';
const API = 'https://api.github.com';

export interface SyncConfig { token: string; gistId: string | null; auto: boolean; keys?: KeyMaterial }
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
/** The cloud copy can't be read with this device's key: ask for the passphrase again. */
export class NeedsPassphrase extends SyncError {}
/** The gist holds data from before encryption existed; its revision history keeps readable copies. */
export class LegacyPlaintext extends SyncError {}

async function gh(token: string, path: string, init: RequestInit = {}): Promise<any> {
  let r: Response;
  try {
    r = await fetch(API + path, { ...init, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch { throw new SyncError('Couldn’t reach GitHub. Check your connection and try again.'); }
  if (r.status === 401) throw new SyncError('GitHub rejected the token. It may have expired or been revoked: create a new one.', 401);
  if (r.status === 403) throw new SyncError('The token isn’t allowed to use gists. Give it the “Gists: Read and write” account permission.', 403);
  if (r.status === 404) throw new SyncError('The sync gist wasn’t found. It may have been deleted, or belongs to another account.', 404);
  if (!r.ok) throw new SyncError(`GitHub returned an error (${r.status}). Try again later.`, r.status);
  return r.status === 204 ? null : r.json();
}

/** Only ciphertext is uploaded. Device name and timestamps are inside the encrypted part too. */
async function sealed(keys: KeyMaterial, b: Backup): Promise<string> {
  return JSON.stringify(await encrypt(keys, JSON.stringify({ createdAt: b.createdAt, device: deviceName(), data: b.data })));
}

async function rawGistFile(token: string, gistId: string): Promise<{ text: string | null; updatedAt: string }> {
  const j = await gh(token, `/gists/${encodeURIComponent(gistId)}`);
  const f = j.files?.[SYNC_FILE];
  if (!f) return { text: null, updatedAt: j.updated_at };
  let text: string = f.content ?? '';
  if (f.truncated && f.raw_url) { try { text = await (await fetch(f.raw_url)).text(); } catch { throw new SyncError('Couldn’t download the full sync file from GitHub.'); } }
  return { text, updatedAt: j.updated_at };
}

/** First device: creates a secret gist holding only encrypted data. Returns the gist id and this device's key. */
export async function createGist(token: string, passphrase: string): Promise<{ id: string; keys: KeyMaterial }> {
  const keys = await deriveKey(passphrase);
  const b = makeBackup();
  const j = await gh(token, '/gists', { method: 'POST', body: JSON.stringify({ description: 'Conversion Studio sync (encrypted)', public: false, files: { [SYNC_FILE]: { content: await sealed(keys, b) } } }) });
  saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: j.updated_at, localHash: localHash(b.data) });
  return { id: j.id, keys };
}

/** Other devices: derives the key with the gist's salt and checks the passphrase by decrypting. */
export async function unlock(token: string, gistId: string, passphrase: string): Promise<KeyMaterial> {
  const { text } = await rawGistFile(token, gistId);
  if (!text) throw new SyncError('That gist has no Conversion Studio sync file.');
  let env: unknown; try { env = JSON.parse(text); } catch { throw new SyncError('The sync file in the gist isn’t valid.'); }
  if (!isEnvelope(env)) throw new LegacyPlaintext('This gist holds unencrypted data from before sync was encrypted. Start a new encrypted gist instead, and delete the old one.');
  const keys = await deriveKey(passphrase, env.kdf.salt, env.kdf.iter);
  try { await decrypt(keys, env); } catch { throw new NeedsPassphrase('Wrong passphrase for this gist.'); }
  return keys;
}

export async function readRemote(cfg: SyncConfig): Promise<Remote | null> {
  if (!cfg.gistId) return null;
  const { text, updatedAt } = await rawGistFile(cfg.token, cfg.gistId);
  if (!text) return null;
  let env: unknown; try { env = JSON.parse(text); } catch { throw new SyncError('The sync file in the gist isn’t valid.'); }
  if (!isEnvelope(env)) throw new LegacyPlaintext('This gist holds unencrypted data from before sync was encrypted. Its revision history keeps readable copies, so move to a new encrypted gist and delete this one.');
  if (!cfg.keys || cfg.keys.salt !== env.kdf.salt) throw new NeedsPassphrase('The sync passphrase was changed on another device. Enter the new one.');
  let raw: { createdAt?: string; device?: string; data?: unknown };
  try { raw = JSON.parse(await decrypt(cfg.keys, env)); } catch (e) { throw e instanceof DecryptError ? new NeedsPassphrase(e.message) : e; }
  try {
    return { backup: parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, createdAt: raw.createdAt ?? '', data: raw.data })), updatedAt, device: raw.device ?? 'another device' };
  } catch (e) { throw new SyncError(`The decrypted sync data isn’t valid (${(e as Error).message})`); }
}

export async function push(cfg: SyncConfig): Promise<void> {
  if (!cfg.gistId || !cfg.keys) throw new NeedsPassphrase('Enter your sync passphrase first.');
  const b = makeBackup();
  const j = await gh(cfg.token, `/gists/${encodeURIComponent(cfg.gistId)}`, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: await sealed(cfg.keys, b) } } }) });
  saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: j.updated_at, localHash: localHash(b.data) });
}

/** Re-encrypts with a new passphrase (new salt). Other devices will be asked for it. */
export async function changePassphrase(cfg: SyncConfig, passphrase: string): Promise<SyncConfig> {
  const next = { ...cfg, keys: await deriveKey(passphrase) };
  await push(next); saveConfig(next); return next;
}

/** Moves an old unencrypted sync to a new encrypted gist, then deletes the old gist (and its readable history). */
export async function migrateFromPlaintext(cfg: SyncConfig, passphrase: string): Promise<SyncConfig> {
  const old = cfg.gistId;
  const { id, keys } = await createGist(cfg.token, passphrase);
  const next = { ...cfg, gistId: id, keys }; saveConfig(next);
  if (old) await gh(cfg.token, `/gists/${encodeURIComponent(old)}`, { method: 'DELETE' });
  return next;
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
  if (!cfg.keys) throw new NeedsPassphrase('Enter your sync passphrase to sync.');
  const st = readState();
  const remote = await readRemote(cfg);
  const dirty = st.localHash !== localHash();
  if (!remote) { await push(cfg); return { kind: 'pushed' }; }
  const remoteChanged = remote.updatedAt !== st.remoteUpdatedAt;
  if (remoteChanged && dirty) {
    // Identical content isn't a real conflict (e.g. first sync of a second device that restored a backup).
    if (localHash(remote.backup.data) === localHash()) { saveState({ lastSyncAt: Date.now(), remoteUpdatedAt: remote.updatedAt, localHash: localHash() }); return { kind: 'up-to-date' }; }
    return { kind: 'conflict', remote };
  }
  if (remoteChanged) { if (!allowPull) return { kind: 'remote-newer', remote }; pull(remote); return { kind: 'pulled' }; }
  if (dirty) { await push(cfg); return { kind: 'pushed' }; }
  saveState({ ...st, lastSyncAt: Date.now() });
  return { kind: 'up-to-date' };
}
