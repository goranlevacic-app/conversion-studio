// Settings → Cloud sync, and the background auto-sync that runs while the app is open.
import { useEffect, useRef, useState } from 'react';
import { readConfig, saveConfig, readState, disconnect, createGist, syncNow, pull, push, hasLocalChanges, SyncError, type SyncConfig, type Remote } from '../lib/sync';
import { SAVED } from '../lib/persist';
import { backupNow } from './DataBackup';

const btn = 'h-8 rounded-md border border-ink-200 px-3 text-[12px] font-medium hover:bg-ink-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
const primary = 'h-8 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white hover:bg-accent-500 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const ago = (t: number | null) => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };

export function SyncPanel({ flash }: { flash: (m: string) => void }) {
  const [cfg, setCfg] = useState<SyncConfig | null>(readConfig);
  const [token, setToken] = useState('');
  const [gistId, setGistId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [conflict, setConflict] = useState<Remote | null>(null);
  const st = readState();

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e instanceof SyncError || e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };

  const connect = () => run(async () => {
    const t = token.trim(); if (!t) throw new Error('Paste your token first.');
    const id = gistId.trim().replace(/^https?:\/\/gist\.github\.com\/[^/]+\//, '').replace(/\/.*$/, '');
    if (id) {
      const c = { token: t, gistId: id, auto: true }; saveConfig(c); setCfg(c);
      const r = await syncNow(c);
      if (r.kind === 'conflict') setConflict(r.remote); else after(r.kind);
    } else {
      const newId = await createGist(t);
      const c = { token: t, gistId: newId, auto: true }; saveConfig(c); setCfg(c);
      flash('Connected. This browser’s data is now in your sync gist.');
    }
    setToken('');
  });
  const after = (kind: string) => {
    if (kind === 'pulled') { flash('Loaded the latest data from the cloud'); window.setTimeout(() => window.location.reload(), 400); }
    else flash(kind === 'pushed' ? 'Uploaded this browser’s changes' : 'Already up to date');
  };

  if (!cfg) return (
    <section aria-label="Cloud sync" className="rounded-md border border-ink-200 p-3">
      <h3 className="text-[13px] font-semibold">Cloud sync <span className="ml-1 rounded bg-ink-100 px-1.5 py-px text-[11px] font-medium text-ink-600">optional</span></h3>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-600">Keep designs, studies and button projects in step across your devices, using a <strong>secret gist in your own GitHub account</strong>. Conversion Studio has no server: your browser talks to GitHub directly.</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px] text-ink-700">
        <li><a className="font-medium text-accent-700 underline" href={TOKEN_URL} target="_blank" rel="noreferrer">Create a fine-grained token</a> with only the account permission <strong>Gists: Read and write</strong>, and an expiry date.</li>
        <li>Paste it below. On your first device leave the gist field empty; on other devices paste the gist link shown here after connecting.</li>
      </ol>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-medium text-ink-500">GitHub token
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className="mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900" placeholder="github_pat_…" />
        </label>
        <label className="text-[11px] font-medium text-ink-500">Existing sync gist (other devices)
          <input value={gistId} onChange={(e) => setGistId(e.target.value)} className="mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900" placeholder="Leave empty on your first device" />
        </label>
      </div>
      <div className="mt-2"><button type="button" className={primary} disabled={busy || !token.trim()} onClick={connect}>{busy ? 'Connecting…' : gistId.trim() ? 'Connect to this gist' : 'Create sync gist'}</button></div>
      {err && <p role="alert" className="mt-2 text-[12px] text-red-700">{err}</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-500">The token is stored only in this browser and is never included in backups or in the gist. Secret gists are unlisted, not encrypted: anyone who has the gist’s link can read it, so don’t share that link.</p>
    </section>
  );

  const gid = cfg.gistId ?? '';
  const gistUrl = `https://gist.github.com/${gid}`;
  return (
    <section aria-label="Cloud sync" className="rounded-md border border-ink-200 p-3">
      <h3 className="text-[13px] font-semibold">Cloud sync <span className="ml-1 rounded bg-green-100 px-1.5 py-px text-[11px] font-medium text-green-900">connected</span></h3>
      <p className="mt-1 text-[12px] text-ink-600">Last synced {ago(st.lastSyncAt)}{hasLocalChanges() ? ' · changes on this device not yet uploaded' : ''}. Gist: <a className="font-medium text-accent-700 underline" href={gistUrl} target="_blank" rel="noreferrer">{gid.slice(0, 8)}…</a> <button type="button" className="ml-1 text-[11px] text-accent-700 underline" onClick={() => { void navigator.clipboard?.writeText(gistUrl).then(() => flash('Gist link copied: paste it on your other device'), () => flash('Couldn’t copy')); }}>copy link for other devices</button></p>
      <label className="mt-2 flex min-h-[28px] items-center gap-2 text-[12px] text-ink-700"><input type="checkbox" className="h-[18px] w-[18px] accent-accent-600" checked={cfg.auto} onChange={(e) => { const c = { ...cfg, auto: e.target.checked }; saveConfig(c); setCfg(c); }} />Sync automatically (when the app opens and shortly after changes)</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => run(async () => { const r = await syncNow(cfg); if (r.kind === 'conflict') setConflict(r.remote); else after(r.kind); })}>{busy ? 'Syncing…' : 'Sync now'}</button>
        <button type="button" className={btn} onClick={() => { disconnect(); setCfg(null); flash('Disconnected. Your gist on GitHub was not deleted.'); }}>Disconnect this device</button>
      </div>
      {err && <p role="alert" className="mt-2 text-[12px] text-red-700">{err}</p>}
      {conflict && (
        <div role="alertdialog" aria-label="Sync conflict" className="mt-2 rounded-md bg-amber-50 p-2.5 text-[12px] text-amber-950">
          <p><strong>{st.lastSyncAt ? 'Both this device and the cloud changed since the last sync.' : 'First sync on this device.'}</strong> The cloud copy was saved from {conflict.device} on {new Date(conflict.updatedAt).toLocaleString()}. Which should win? The other side is replaced.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => run(async () => { await backupNow().then(flash); pull(conflict); setConflict(null); after('pulled'); })}>Use the cloud copy (back up this device first)</button>
            <button type="button" className={btn} onClick={() => run(async () => { await push(cfg.token, cfg.gistId!); setConflict(null); after('pushed'); })}>Keep this device’s data</button>
            <button type="button" className={btn} onClick={() => setConflict(null)}>Decide later</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Background sync: on open (may load newer cloud data before you start), then shortly after changes (upload only). */
export function AutoSync({ flash }: { flash: (m: string) => void }) {
  const timer = useRef<number | undefined>(undefined);
  const busy = useRef(false);
  useEffect(() => {
    const run = async (onOpen: boolean) => {
      const cfg = readConfig(); if (!cfg?.auto || !cfg.gistId || busy.current) return;
      busy.current = true;
      try {
        const r = await syncNow(cfg, { allowPull: onOpen });
        if (r.kind === 'pulled') { flash('Loaded newer data from your other device'); window.setTimeout(() => window.location.reload(), 600); }
        else if (r.kind === 'conflict') flash('Sync conflict: open Settings → Cloud sync to choose which copy to keep');
        else if (r.kind === 'remote-newer') flash('Another device has newer data: Settings → Cloud sync → Sync now');
      } catch (e) { flash(`Sync paused: ${(e as Error).message}`); }
      finally { busy.current = false; }
    };
    void run(true);
    const onSaved = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void run(false), 15000); };
    window.addEventListener(SAVED, onSaved);
    return () => { window.removeEventListener(SAVED, onSaved); window.clearTimeout(timer.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
