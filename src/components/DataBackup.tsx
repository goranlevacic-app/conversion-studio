// Back up / restore everything the app keeps in this browser, and the warning shown when saving fails.
import { useEffect, useRef, useState } from 'react';
import { makeBackup, parseBackup, restoreBackup, storageUsedKB, SAVE_FAILED, SAVE_OK } from '../lib/persist';
import { download } from '../lib/download';

const btn = 'h-8 rounded-md border border-ink-200 px-3 text-[12px] font-medium hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';

export async function backupNow(): Promise<string> {
  const b = makeBackup();
  const n = Object.keys(b.data).length;
  const msg = await download(`conversion-studio-backup-${b.createdAt.slice(0, 10)}.json`, JSON.stringify(b, null, 1), 'application/json');
  return msg.startsWith('Downloaded') || msg.startsWith('Saved') ? `${msg} (${n} item${n === 1 ? '' : 's'})` : msg;
}

export function DataBackup({ flash }: { flash: (m: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState<ReturnType<typeof parseBackup> | null>(null);
  const onFile = async (f: File | undefined) => {
    setErr(''); if (!f) return;
    try { setConfirm(parseBackup(await f.text())); } catch (e) { setErr((e as Error).message); }
    if (file.current) file.current.value = '';
  };
  return (
    <section aria-label="Your data" className="rounded-md border border-ink-200 p-3">
      <h3 className="text-[13px] font-semibold">Your data</h3>
      <p className="mt-0.5 text-[12px] text-ink-600">Designs, studies and CTA projects are saved in this browser only ({storageUsedKB()} KB used). Clearing browser data deletes them, so back up now and then.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={async () => flash(await backupNow())}>Back up everything</button>
        <button type="button" className={btn} onClick={() => file.current?.click()}>Restore from backup…</button>
        <input ref={file} type="file" accept="application/json,.json" className="sr-only" aria-label="Choose a backup file" tabIndex={-1} onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {err && <p role="alert" className="mt-2 text-[12px] text-red-700">{err}</p>}
      {confirm && (
        <div role="alertdialog" aria-label="Confirm restore" className="mt-2 rounded-md bg-amber-50 p-2.5 text-[12px] text-amber-950">
          <p>Restore the backup from {new Date(confirm.createdAt).toLocaleString()} ({Object.keys(confirm.data).length} items)? It <strong>replaces</strong> everything currently saved here. Back up first if you might need it.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={btn} onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className="h-8 rounded-md bg-red-600 px-3 text-[12px] font-semibold text-white hover:bg-red-500" onClick={() => {
              try { restoreBackup(confirm); window.location.reload(); } catch (e) { setErr((e as Error).message); setConfirm(null); }
            }}>Replace and restore</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Persistent warning while changes can't be saved. */
export function SaveFailedBanner({ flash, onHelp }: { flash: (m: string) => void; onHelp: () => void }) {
  const [state, setState] = useState<{ failing: boolean; reason: string; dismissed: boolean }>({ failing: false, reason: '', dismissed: false });
  useEffect(() => {
    const bad = (e: Event) => setState((s) => ({ failing: true, reason: (e as CustomEvent).detail?.reason ?? '', dismissed: s.failing ? s.dismissed : false }));
    const ok = () => setState({ failing: false, reason: '', dismissed: false });
    window.addEventListener(SAVE_FAILED, bad); window.addEventListener(SAVE_OK, ok);
    return () => { window.removeEventListener(SAVE_FAILED, bad); window.removeEventListener(SAVE_OK, ok); };
  }, []);
  if (!state.failing || state.dismissed) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[80] flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-red-300 bg-red-50 px-4 py-2 text-[12.5px] text-red-950">
      <strong>Your latest changes aren’t being saved.</strong>
      <span>{state.reason === 'quota' ? 'This browser’s storage is full.' : 'This browser is blocking storage (private mode or a setting).'} Back up now so nothing is lost, then delete old designs or studies{state.reason === 'quota' ? ' to free space' : ''}.</span>
      <span className="ml-auto flex gap-2">
        <button type="button" className="h-7 rounded-md bg-red-600 px-2.5 text-[12px] font-semibold text-white hover:bg-red-500" onClick={async () => flash(await backupNow())}>Back up now</button>
        <button type="button" className="h-7 rounded-md border border-red-300 px-2.5 text-[12px] font-medium hover:bg-red-100" onClick={onHelp}>Manage data</button>
        <button type="button" className="h-7 rounded-md px-2.5 text-[12px] font-medium hover:bg-red-100" onClick={() => setState((s) => ({ ...s, dismissed: true }))}>Dismiss</button>
      </span>
    </div>
  );
}
