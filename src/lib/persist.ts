// One place for writing to localStorage. A failed write (storage full, blocked, private mode)
// is reported to the app shell via a window event instead of being swallowed silently.
export const SAVE_FAILED = 'cs:save-failed';
export const SAVE_OK = 'cs:save-ok';
/** Fired after every successful write (used by auto-sync to know there's something to upload). */
export const SAVED = 'cs:saved';
let failing = false;

export function persist(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    if (failing) { failing = false; window.dispatchEvent(new CustomEvent(SAVE_OK)); }
    window.dispatchEvent(new CustomEvent(SAVED, { detail: { key } }));
    return true;
  } catch (e) {
    failing = true;
    const reason = e instanceof DOMException && /quota/i.test(e.name + e.message) ? 'quota' : 'blocked';
    window.dispatchEvent(new CustomEvent(SAVE_FAILED, { detail: { key, reason } }));
    return false;
  }
}

// ------------------------------------------------------------ backup & restore

const PREFIXES = ['conversion-studio/', 'cta-lab/'];
// Team-sharing state belongs to this browser: the sign-in session and what was last synced. It is
// never put in backups or personal sync, and a restore leaves it alone.
const LOCAL_ONLY = 'conversion-studio/cloud/';
const ours = (k: string) => PREFIXES.some((p) => k.startsWith(p)) && !k.startsWith(LOCAL_ONLY);
export const BACKUP_FORMAT = 'conversion-studio/backup';

export interface Backup { format: typeof BACKUP_FORMAT; version: 1; createdAt: string; data: Record<string, string> }

/** Everything the app keeps in this browser: designs, studies, CTA projects, settings. */
export function makeBackup(): Backup {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && ours(k)) data[k] = localStorage.getItem(k) ?? '';
  }
  return { format: BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), data };
}

/** Validates a backup file. Returns the number of entries or throws a readable error. */
export function parseBackup(text: string): Backup {
  let b: unknown;
  try { b = JSON.parse(text); } catch { throw new Error('This file isn’t valid JSON.'); }
  const o = b as Partial<Backup>;
  if (!o || o.format !== BACKUP_FORMAT || typeof o.data !== 'object' || !o.data) throw new Error('This isn’t a Conversion Studio backup file.');
  for (const [k, v] of Object.entries(o.data)) {
    if (!PREFIXES.some((p) => k.startsWith(p)) || typeof v !== 'string') throw new Error('The backup contains unexpected data, so it wasn’t restored.');
  }
  return o as Backup;
}

/** Replaces this app's data in the browser with the backup. Other sites' data is untouched. */
export function restoreBackup(b: Backup): void {
  const old: string[] = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && ours(k)) old.push(k); }
  const prev = Object.fromEntries(old.map((k) => [k, localStorage.getItem(k) ?? '']));
  try {
    old.forEach((k) => localStorage.removeItem(k));
    for (const [k, v] of Object.entries(b.data)) if (ours(k)) localStorage.setItem(k, v);
  } catch (e) {
    // Roll back so a half-restored state never replaces working data.
    Object.keys(b.data).forEach((k) => localStorage.removeItem(k));
    for (const [k, v] of Object.entries(prev)) { try { localStorage.setItem(k, v); } catch { /* best effort */ } }
    throw new Error('Not enough browser storage to restore this backup. Nothing was changed.');
  }
}

export const storageUsedKB = (): number => {
  let n = 0;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) ?? ''; n += k.length + (localStorage.getItem(k)?.length ?? 0); }
  return Math.round((n * 2) / 1024); // UTF-16
};
