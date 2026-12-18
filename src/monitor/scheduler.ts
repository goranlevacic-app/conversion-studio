// Runs due monitors while the app is open in the browser that runs them, through the Reader extension
// (a capture window opens briefly, as for any capture). Nothing runs when the app is closed.
import { inTrash } from '../audit/library';
import { capturePage, saveCapture, deleteCapture, DEVICE_SIZES } from '../live/capture';
import { extensionVersion } from '../live/extension';
import { auditPage, CATEGORIES } from '../audit/engine';
import { readIndex } from '../audit/pages';
import { readMonitors, addRun, deviceId } from './store';
import { cloudState } from '../cloud/session';
import { compareRuns, isDue, regressions, runOf, type Change, type Monitor, type MonitorRun } from './model';

export const MONITOR_ALERT = 'cs:monitor-alert';

/** Emails the signed-in user about a monitor's regressions; a failure is shown in the app, not thrown. */
export async function emailAlert(m: Pick<Monitor, 'title' | 'url'>, lines: string[]): Promise<string | null> {
  const remote = cloudState().remote;
  if (cloudState().status !== 'signed-in' || !remote?.alerts) { window.dispatchEvent(new CustomEvent(MONITOR_ALERT, { detail: `${m.title}: no email sent (sign in to get alerts by email)` })); return null; }
  try { return await remote.alerts.send({ page: m.title, url: m.url, lines: lines.slice(0, 12), app: location.origin + location.pathname }); }
  catch (e) { window.dispatchEvent(new CustomEvent(MONITOR_ALERT, { detail: `${m.title}: the alert email wasn’t sent (${(e as Error).message})` })); return null; }
}
const LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
let busy = false;

export async function runMonitor(m: Monitor, onProgress?: (t: string) => void): Promise<{ run: MonitorRun; changes: Change[] }> {
  const sizes = DEVICE_SIZES.filter((d) => m.sizes.includes(d.id));
  const prev = [...m.runs].reverse().find((r) => !r.error);
  let run: MonitorRun;
  try {
    const cap = await capturePage({ url: m.url }, sizes.length ? sizes : DEVICE_SIZES.filter((d) => ['m390', 'd1440'].includes(d.id)), onProgress);
    await saveCapture(cap);
    run = runOf(cap, auditPage(cap));
  } catch (e) {
    run = { at: new Date().toISOString(), error: (e as Error).message.slice(0, 300), overall: null, scores: {}, counts: { critical: 0, major: 0, minor: 0, info: 0 }, issues: [], perf: null };
  }
  const changes = prev && !run.error ? compareRuns(prev, run, LABELS) : [];
  const bad = regressions(changes);
  addRun(m.id, run, bad.length);
  // Keep only the newest capture of a monitor (older ones are summarised in the run), unless it is an audited page (or one waiting in Recently deleted).
  if (!run.error && prev?.captureId && !readIndex().some((p) => p.captureId === prev.captureId) && !inTrash(prev.captureId)) void deleteCapture(prev.captureId).catch(() => {});
  if (bad.length) {
    const text = `${m.title}: ${bad.length} regression${bad.length === 1 ? '' : 's'} (${bad[0].text}${bad.length > 1 ? ', …' : ''})`;
    window.dispatchEvent(new CustomEvent(MONITOR_ALERT, { detail: text }));
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Conversion Studio', { body: text }); } catch { /* ignore */ }
    if (m.email) void emailAlert(m, bad.map((c) => c.text));
  }
  return { run, changes };
}

/** Runs every due monitor this browser runs, one after another. */
export async function runDue(): Promise<number> {
  if (busy || !extensionVersion()) return 0;
  busy = true;
  let n = 0;
  try {
    for (const m of readMonitors().filter((x) => x.runner === deviceId() && isDue(x))) { await runMonitor(m); n++; }
  } finally { busy = false; }
  return n;
}

let started = false;
export function startMonitorScheduler() {
  if (started) return;
  started = true;
  setTimeout(() => void runDue(), 20_000);
  setInterval(() => void runDue(), 15 * 60_000);
}
