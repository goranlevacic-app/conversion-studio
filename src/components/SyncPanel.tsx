// Settings → Device sync (end-to-end encrypted), and the background auto-sync that runs while the app is open.
import { useEffect, useRef, useState } from 'react';
import { readConfig, saveConfig, readState, disconnect, createGist, unlock, syncNow, pull, push, changePassphrase, migrateFromPlaintext, hasLocalChanges, NeedsPassphrase, LegacyPlaintext, type SyncConfig, type Remote } from '../lib/sync';
import { passphraseHint, MIN_PASSPHRASE } from '../lib/syncCrypto';
import { SAVED } from '../lib/persist';
import { backupNow } from './DataBackup';

const btn = 'h-8 rounded-md border border-ink-200 px-3 text-[12px] font-medium hover:bg-ink-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
const primary = 'h-8 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white hover:bg-accent-500 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
const field = 'mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900';
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const ago = (t: number | null) => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };

/** Passphrase (+ optional confirmation) with a strength hint. */
function Passphrase({ value, onChange, confirm, onConfirm, label = 'Sync passphrase', needConfirm }: { value: string; onChange: (v: string) => void; confirm?: string; onConfirm?: (v: string) => void; label?: string; needConfirm?: boolean }) {
  const h = passphraseHint(value);
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-[11px] font-medium text-ink-500">{label}
        <input type="password" autoComplete="new-password" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} className={field} />
        {value && <span className={h.ok ? 'mt-0.5 block text-[11px] text-ink-500' : 'mt-0.5 block text-[11px] text-amber-800'}>{h.text}</span>}
      </label>
      {needConfirm && onConfirm && (
        <label className="text-[11px] font-medium text-ink-500">Repeat passphrase
          <input type="password" autoComplete="new-password" spellCheck={false} value={confirm} onChange={(e) => onConfirm(e.target.value)} className={field} />
          {!!confirm && confirm !== value && <span className="mt-0.5 block text-[11px] text-amber-800">Doesn’t match yet.</span>}
        </label>
      )}
    </div>
  );
}
const valid = (p: string, c: string, needConfirm: boolean) => p.length >= MIN_PASSPHRASE && (!needConfirm || p === c);

export function SyncPanel({ flash }: { flash: (m: string) => void }) {
  const [cfg, setCfg] = useState<SyncConfig | null>(readConfig);
  const [token, setToken] = useState('');
  const [gistId, setGistId] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [state, setState] = useState<'ok' | 'needs-pass' | 'legacy' | 'change-pass'>(() => (readConfig() && !readConfig()!.keys ? 'needs-pass' : 'ok'));
  const [conflict, setConflict] = useState<Remote | null>(null);
  const st = readState();
  const reset = () => { setPass(''); setPass2(''); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await fn(); }
    catch (e) {
      if (e instanceof LegacyPlaintext) { setState('legacy'); setErr(''); }
      else if (e instanceof NeedsPassphrase) { setState('needs-pass'); setErr(e.message); }
      else setErr(e instanceof Error ? e.message : 'Something went wrong.');
    } finally { setBusy(false); }
  };
  const after = (kind: string) => {
    if (kind === 'pulled') { flash('Loaded the latest data from the cloud'); window.setTimeout(() => window.location.reload(), 400); }
    else flash(kind === 'pushed' ? 'Encrypted and uploaded this browser’s changes' : 'Already up to date');
  };
  const sync = (c: SyncConfig) => run(async () => { const r = await syncNow(c); if (r.kind === 'conflict') setConflict(r.remote); else after(r.kind); });
  const idFrom = (s: string) => s.trim().replace(/^https?:\/\/gist\.github\.com\/[^/]+\//, '').replace(/[/?#].*$/, '');

  const firstDevice = !gistId.trim();
  const connect = () => run(async () => {
    const t = token.trim(); if (!t) throw new Error('Paste your token first.');
    if (firstDevice) {
      const { id, keys } = await createGist(t, pass);
      const c = { token: t, gistId: id, auto: true, keys }; saveConfig(c); setCfg(c); setState('ok');
      flash('Connected. Only encrypted data was uploaded.');
    } else {
      const id = idFrom(gistId);
      const keys = await unlock(t, id, pass);
      const c = { token: t, gistId: id, auto: true, keys }; saveConfig(c); setCfg(c); setState('ok');
      const r = await syncNow(c); if (r.kind === 'conflict') setConflict(r.remote); else after(r.kind);
    }
    setToken(''); reset();
  });

  if (!cfg) return (
    <section aria-label="Device sync" className="rounded-md border border-ink-200 p-3">
      <h3 className="text-[13px] font-semibold">Device sync <span className="ml-1 rounded bg-ink-100 px-1.5 py-px text-[11px] font-medium text-ink-600">optional</span></h3>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-600">Keep designs, studies and button projects in step across your devices, using a secret gist in your own GitHub account. Everything is <strong>encrypted on this device with your passphrase</strong> before it’s uploaded: anyone who sees the gist, including GitHub, only gets unreadable data. Separate from sharing a project with your team (project menu → Share with your team).</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px] text-ink-700">
        <li><a className="font-medium text-accent-700 underline" href={TOKEN_URL} target="_blank" rel="noreferrer">Create a fine-grained token</a> with only the account permission <strong>Gists: Read and write</strong>, and an expiry date.</li>
        <li>Choose a sync passphrase and use the same one on every device. Four or more random words work well.</li>
        <li>First device: leave the gist field empty. Other devices: paste the gist link shown here after connecting.</li>
      </ol>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-medium text-ink-500">GitHub token
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className={field} placeholder="github_pat_…" />
        </label>
        <label className="text-[11px] font-medium text-ink-500">Existing sync gist (other devices)
          <input value={gistId} onChange={(e) => setGistId(e.target.value)} className={field} placeholder="Leave empty on your first device" />
        </label>
      </div>
      <div className="mt-2"><Passphrase value={pass} onChange={setPass} confirm={pass2} onConfirm={setPass2} needConfirm={firstDevice} /></div>
      <div className="mt-2"><button type="button" className={primary} disabled={busy || !token.trim() || !valid(pass, pass2, firstDevice)} onClick={connect}>{busy ? (firstDevice ? 'Encrypting…' : 'Unlocking…') : firstDevice ? 'Create encrypted sync' : 'Connect to this gist'}</button></div>
      {err && <p role="alert" className="mt-2 text-[12px] text-red-700">{err}</p>}
      {state === 'legacy' && <p role="alert" className="mt-2 text-[12px] text-amber-900">That gist holds unencrypted data from an earlier version of sync. Connect on the device that created it to move it into an encrypted gist, or leave the gist field empty to start a new encrypted one, then delete the old gist on GitHub.</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-500">Your passphrase never leaves this device and nobody can reset it. If you forget it, the cloud copy can’t be read, but the data on each device is unaffected. The token and the encryption key are stored only in this browser, never in backups or the gist.</p>
    </section>
  );

  const gid = cfg.gistId ?? '';
  const gistUrl = `https://gist.github.com/${gid}`;
  return (
    <section aria-label="Device sync" className="rounded-md border border-ink-200 p-3">
      <h3 className="text-[13px] font-semibold">Device sync
        {state === 'ok' && <span className="ml-1 rounded bg-green-100 px-1.5 py-px text-[11px] font-medium text-green-900">connected · end-to-end encrypted</span>}
        {state === 'needs-pass' && <span className="ml-1 rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-900">passphrase needed</span>}
        {state === 'legacy' && <span className="ml-1 rounded bg-red-100 px-1.5 py-px text-[11px] font-medium text-red-900">not encrypted</span>}
      </h3>
      <p className="mt-1 text-[12px] text-ink-600">Last synced {ago(st.lastSyncAt)}{hasLocalChanges() ? ' · changes on this device not yet uploaded' : ''}. Gist: <a className="font-medium text-accent-700 underline" href={gistUrl} target="_blank" rel="noreferrer">{gid.slice(0, 8)}…</a> <button type="button" className="ml-1 text-[11px] text-accent-700 underline" onClick={() => { void navigator.clipboard?.writeText(gistUrl).then(() => flash('Gist link copied: use it on your other device with the same passphrase'), () => flash('Couldn’t copy')); }}>copy link for other devices</button></p>
      {state === 'ok' && <p className="mt-1 text-[11px] text-ink-500">The gist only holds encrypted data. Another device needs both the link and your passphrase.</p>}

      {state === 'needs-pass' && (
        <div className="mt-2 space-y-2 rounded-md bg-amber-50 p-2.5 text-[12px] text-amber-950">
          <p>{err || 'Enter your sync passphrase to unlock the cloud copy on this device.'}</p>
          <Passphrase value={pass} onChange={setPass} />
          <button type="button" className={primary} disabled={busy || pass.length < MIN_PASSPHRASE} onClick={() => run(async () => { const keys = await unlock(cfg.token, gid, pass); const c = { ...cfg, keys }; saveConfig(c); setCfg(c); setState('ok'); reset(); const r = await syncNow(c); if (r.kind === 'conflict') setConflict(r.remote); else after(r.kind); })}>{busy ? 'Unlocking…' : 'Unlock and sync'}</button>
        </div>
      )}

      {state === 'legacy' && (
        <div role="alert" className="mt-2 space-y-2 rounded-md bg-red-50 p-2.5 text-[12px] text-red-950">
          <p><strong>This gist isn’t encrypted.</strong> An earlier version of sync created it, and GitHub keeps every revision, so anyone with the link can still read older copies. Move to a new encrypted gist: the app creates it, then deletes this old gist and its history from your GitHub account.</p>
          <Passphrase value={pass} onChange={setPass} confirm={pass2} onConfirm={setPass2} needConfirm label="New sync passphrase" />
          <button type="button" className={primary} disabled={busy || !valid(pass, pass2, true)} onClick={() => run(async () => { const c = await migrateFromPlaintext(cfg, pass); setCfg(c); setState('ok'); reset(); flash('Moved to an encrypted gist; the old one was deleted'); })}>{busy ? 'Moving…' : 'Encrypt into a new gist and delete the old one'}</button>
        </div>
      )}

      {state === 'change-pass' && (
        <div className="mt-2 space-y-2 rounded-md bg-ink-100 p-2.5 text-[12px]">
          <p>The cloud copy is re-encrypted with the new passphrase. Your other devices will ask for it at their next sync.</p>
          <Passphrase value={pass} onChange={setPass} confirm={pass2} onConfirm={setPass2} needConfirm label="New passphrase" />
          <div className="flex gap-2"><button type="button" className={btn} onClick={() => { setState('ok'); reset(); }}>Cancel</button><button type="button" className={primary} disabled={busy || !valid(pass, pass2, true)} onClick={() => run(async () => { const c = await changePassphrase(cfg, pass); setCfg(c); setState('ok'); reset(); flash('Passphrase changed'); })}>{busy ? 'Re-encrypting…' : 'Change passphrase'}</button></div>
        </div>
      )}

      <label className="mt-2 flex min-h-[28px] items-center gap-2 text-[12px] text-ink-700"><input type="checkbox" className="h-[18px] w-[18px] accent-accent-600" checked={cfg.auto} onChange={(e) => { const c = { ...cfg, auto: e.target.checked }; saveConfig(c); setCfg(c); }} />Sync automatically (when the app opens and shortly after changes)</label>
      <div className="mt-2 flex flex-wrap gap-2">
        {state === 'ok' && <button type="button" className={primary} disabled={busy} onClick={() => sync(cfg)}>{busy ? 'Syncing…' : 'Sync now'}</button>}
        {state === 'ok' && <button type="button" className={btn} onClick={() => setState('change-pass')}>Change passphrase…</button>}
        <button type="button" className={btn} onClick={() => { disconnect(); setCfg(null); setState('ok'); flash('Disconnected. Your gist on GitHub was not deleted.'); }}>Disconnect this device</button>
      </div>
      {err && state === 'ok' && <p role="alert" className="mt-2 text-[12px] text-red-700">{err}</p>}
      {conflict && (
        <div role="alertdialog" aria-label="Sync conflict" className="mt-2 rounded-md bg-amber-50 p-2.5 text-[12px] text-amber-950">
          <p><strong>{st.lastSyncAt ? 'Both this device and the cloud changed since the last sync.' : 'First sync on this device.'}</strong> The cloud copy was saved from {conflict.device} on {new Date(conflict.updatedAt).toLocaleString()}. Which should win? The other side is replaced.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => run(async () => { await backupNow().then(flash); pull(conflict); setConflict(null); after('pulled'); })}>Use the cloud copy (back up this device first)</button>
            <button type="button" className={btn} onClick={() => run(async () => { await push(cfg); setConflict(null); after('pushed'); })}>Keep this device’s data</button>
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
  const paused = useRef(false);
  useEffect(() => {
    const run = async (onOpen: boolean) => {
      const cfg = readConfig(); if (!cfg?.auto || !cfg.gistId || busy.current || paused.current) return;
      busy.current = true;
      try {
        const r = await syncNow(cfg, { allowPull: onOpen });
        if (r.kind === 'pulled') { flash('Loaded newer data from your other device'); window.setTimeout(() => window.location.reload(), 600); }
        else if (r.kind === 'conflict') flash('Sync conflict: open Settings → Device sync to choose which copy to keep');
        else if (r.kind === 'remote-newer') flash('Another device has newer data: Settings → Device sync → Sync now');
      } catch (e) {
        // Don't retry with a key that can't work, and never upload into an unencrypted gist.
        if (e instanceof NeedsPassphrase || e instanceof LegacyPlaintext) paused.current = true;
        flash(e instanceof NeedsPassphrase ? 'Sync paused: enter your sync passphrase in Settings' : e instanceof LegacyPlaintext ? 'Sync paused: your sync gist isn’t encrypted. Open Settings → Device sync to fix it.' : `Sync paused: ${(e as Error).message}`);
      } finally { busy.current = false; }
    };
    void run(true);
    const onSaved = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void run(false), 15000); };
    window.addEventListener(SAVED, onSaved);
    return () => { window.removeEventListener(SAVED, onSaved); window.clearTimeout(timer.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
