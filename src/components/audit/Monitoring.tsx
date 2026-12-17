// Audit → Monitoring: pages re-captured on a schedule, with what changed since the previous run.
import { useEffect, useState } from 'react';
import { useCloud } from '../../cloud/session';
import { openShare } from '../cloud/CloudPanel';
import { Btn, cx } from '../ui';
import { useMonitors, updateMonitor, removeMonitor, deviceId, addMonitor, addRun } from '../../monitor/store';
import { compareRuns, nextDue, regressions, runOf, type Monitor } from '../../monitor/model';
import { runMonitor, emailAlert } from '../../monitor/scheduler';
import { CATEGORIES, auditPage } from '../../audit/engine';
import { extensionVersion } from '../../live/extension';
import type { Capture } from '../../live/capture';

const LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
const when = (t: number | string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Spark({ values }: { values: (number | null)[] }) {
  const v = values.filter((x): x is number => x !== null);
  if (v.length < 2) return null;
  const w = 80, h = 20, pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - (x / 100) * h}`).join(' ');
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="flex-none text-primary-text"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

/** "Monitor this page" for a captured live page. */
/** Monitoring a page: offered for live captures not yet monitored (null otherwise). */
export function useMonitorAction(cap: Capture, flash: (m: string) => void): (() => void) | null {
  const list = useMonitors();
  if (cap.mode !== 'url' || cap.variant || list.some((m) => m.url === cap.url)) return null;
  return () => { const m = addMonitor({ url: cap.url, title: cap.title, sizes: cap.shots.map((s) => s.device), every: 'daily' }); addRun(m.id, runOf(cap, auditPage(cap)), 0); flash('Monitoring daily from this capture. Runs while this app is open in this browser; see Monitors in the Pages menu.'); };
}

/** Email alerts for one monitor: offered only when signed in and the server can send them. */
function EmailAlerts({ m, flash }: { m: Monitor; flash: (t: string) => void }) {
  const c = useCloud();
  const [ready, setReady] = useState<boolean | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { let stop = false; if (c.status === 'signed-in' && c.remote?.alerts) void c.remote.alerts.ready().then((r) => { if (!stop) setReady(r); }); else setReady(false); return () => { stop = true; }; }, [c.status, c.remote]);
  if (c.status !== 'signed-in') return <p className="text-2xs text-muted-foreground"><button type="button" className="font-medium text-primary-text underline" onClick={() => openShare('team')}>Sign in</button> to also get an email when this page gets worse.</p>;
  if (ready === null) return <p role="status" className="text-2xs text-muted-foreground">Checking email alerts…</p>;
  if (!ready) return <p className="text-2xs text-muted-foreground">Email alerts aren’t set up on this cloud project yet (the monitor-alert function; see supabase/README.md).</p>;
  const test = async () => { setBusy(true); const to = await emailAlert(m, ['This is a test of the alert email. No change was found.']); setBusy(false); if (to) flash(`Test email sent to ${to}`); };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-h-7 items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-primary" checked={!!m.email} onChange={(e) => updateMonitor(m.id, (x) => ({ ...x, email: e.target.checked }))} />Email me when it gets worse</label>
      {m.email && <button type="button" disabled={busy} className="text-2xs font-medium text-primary-text underline disabled:opacity-50" onClick={() => void test()}>{busy ? 'Sending…' : 'Send a test email'}</button>}
      <span className="w-full text-2xs text-muted-foreground">To {c.me?.email} only, at most 20 a day. Runs happen while this app is open in this browser, so the email arrives when a run here finds a regression.</span>
    </div>
  );
}

export function Monitoring({ flash }: { flash: (m: string) => void }) {
  const list = useMonitors();
  const [running, setRunning] = useState<string | null>(null), [progress, setProgress] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  if (!list.length) return null;
  const me = deviceId();
  const run = async (m: Monitor) => {
    setRunning(m.id); setProgress('');
    try { const r = await runMonitor(m, setProgress); flash(r.run.error ? `Run failed: ${r.run.error}` : `${m.title}: ${regressions(r.changes).length} regression${regressions(r.changes).length === 1 ? '' : 's'}`); }
    finally { setRunning(null); }
  };
  return (
    <section aria-labelledby="mon-h" className="mt-4 space-y-1.5">
      <h3 id="mon-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Monitoring ({list.length})</h3>
      <ul className="space-y-1.5">{list.map((m) => {
        const ok = m.runs.filter((r) => !r.error), last = m.runs[m.runs.length - 1];
        const changes = ok.length >= 2 ? compareRuns(ok[ok.length - 2], ok[ok.length - 1], LABELS) : [];
        const bad = regressions(changes);
        const mine = m.runner === me;
        return (
          <li key={m.id} className={cx('rounded-md border p-2 text-xs', m.unseen ? 'border-danger-300 bg-danger-50/40' : 'border-border')}>
            <button type="button" aria-expanded={open === m.id} onClick={() => { setOpen(open === m.id ? null : m.id); if (m.unseen) updateMonitor(m.id, (x) => ({ ...x, unseen: 0 })); }} className="flex w-full items-center gap-2 text-left">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-foreground">{m.title}</span><span className="block truncate text-2xs text-muted-foreground">{m.paused ? 'Paused' : `${m.every === 'daily' ? 'Daily' : 'Weekly'}`} · {last ? `last ${when(last.at)}${last.error ? ' (failed)' : ` · ${last.overall ?? '–'}`}` : 'not run yet'}</span></span>
              <Spark values={ok.map((r) => r.overall)} />
              {!!m.unseen && <span className="rounded-full bg-destructive px-1.5 text-2xs font-semibold text-white">{m.unseen}</span>}
            </button>
            {open === m.id && (
              <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                <p className="truncate text-muted-foreground">{m.url}</p>
                {last?.error && <p className="text-destructive-text">Last run failed: {last.error}</p>}
                {ok.length < 2 ? <p className="text-subtle-foreground">Changes appear after the second run.</p> : !changes.length ? <p className="text-success-text">No change since the previous run.</p> : (
                  <ul className="space-y-0.5">{changes.map((c, i) => <li key={i} className={c.kind === 'fixed' ? 'text-success-text' : c.severity === 'critical' ? 'font-medium text-destructive-text' : 'text-warning-text'}>{c.text}</li>)}</ul>
                )}
                {bad.length > 0 && <p className="text-2xs text-muted-foreground">Compared with the run of {when(ok[ok.length - 2].at)}. Differences are measured between the two captures; content that changes on its own (ads, rotating banners) can cause some.</p>}
                <p className="text-subtle-foreground">{mine ? (m.paused ? 'Paused.' : `Next run ${nextDue(m) <= Date.now() ? 'when due (now)' : when(nextDue(m))}, while this app is open here${extensionVersion() ? '' : ' (needs the Reader extension)'}.`) : 'Runs in a teammate’s browser; results appear here when the project syncs.'}</p>
                {running === m.id && <p role="status" className="text-subtle-foreground">{progress || 'Capturing…'}</p>}
                <div className="flex flex-wrap gap-1.5">
                  <Btn size="xs" variant="primary" disabled={!!running || !extensionVersion()} onClick={() => void run(m)}>Run now</Btn>
                  {mine ? <Btn size="xs" onClick={() => updateMonitor(m.id, (x) => ({ ...x, paused: !x.paused }))}>{m.paused ? 'Resume' : 'Pause'}</Btn> : <Btn size="xs" onClick={() => updateMonitor(m.id, (x) => ({ ...x, runner: me }))}>Run it in this browser</Btn>}
                  <Btn size="xs" onClick={() => updateMonitor(m.id, (x) => ({ ...x, every: x.every === 'daily' ? 'weekly' : 'daily' }))}>Make {m.every === 'daily' ? 'weekly' : 'daily'}</Btn>
                  <Btn size="xs" variant="ghost" onClick={() => { if (window.confirm(`Stop monitoring ${m.title}?`)) removeMonitor(m.id); }}>Remove</Btn>
                </div>
                {mine && <EmailAlerts m={m} flash={flash} />}
              </div>
            )}
          </li>
        );
      })}</ul>
      {'Notification' in window && Notification.permission === 'default' && <button type="button" className="text-xs text-primary-text underline" onClick={() => void Notification.requestPermission()}>Also notify me with a browser notification</button>}
    </section>
  );
}
