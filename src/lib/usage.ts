// Opt-in usage counts, for measuring whether the product works (time to a first finding, actions per
// review, weekly use). Off until the person says yes; nothing is queued or sent before that.
//
// What is sent: an event name from the fixed list below, a few fixed-choice properties (no free text),
// a random install id made when you opt in, a session id, the time and the app version. Never page
// addresses, titles, screenshots, findings' text, project names or anything you typed.
// Where: only the Supabase project this copy of the app was built with (the site owner's), never a
// project you connected yourself. Turning it off deletes the install id and anything not yet sent.
import { cloudConfig } from '../cloud/config';

export const CONSENT_KEY = 'conversion-studio/usage/consent/v1';
const INSTALL_KEY = 'conversion-studio/usage/install/v1';
const QUEUE_KEY = 'conversion-studio/usage/queue/v1';
const FIRST_KEY = 'conversion-studio/usage/first-seen/v1';
const SENT_KEY = 'conversion-studio/usage/sent/v1';
export const USAGE_EVENT = 'cs:usage';
export const APP_VERSION = '2026.12';

type Val = string | number | boolean;
/** Every event and the properties it may carry, each with its allowed values ('n' = a whole number 0–1000). */
const SCHEMA: Record<string, Record<string, readonly Val[] | 'n'>> = {
  first_visit: {},
  app_open: {},
  sample_opened: {},
  analysis_started: { kind: ['live', 'figma', 'screen'] },
  analysis_saved: { kind: ['live', 'figma', 'screen'], sizes: 'n', sample: [true, false] },
  finding_opened: { from: ['list', 'fix_first', 'overview', 'backlog'], basis: ['measured', 'judged', 'predicted'], sample: [true, false] },
  finding_action: { action: ['decision', 'ticket', 'fix', 'recheck', 'label_correct', 'label_wrong', 'label_unsure'], sample: [true, false] },
  fix_first_shown: { count: 'n', where: ['page', 'overview'], sample: [true, false] },
  goal_set: { outcome: ['signups', 'purchases', 'subscriptions', 'leads', 'activation', 'engagement'], device: ['phone', 'desktop', 'both'] },
  ticket_created: { target: ['github', 'linear', 'jira', 'markdown'] },
  digest_viewed: { email: [true, false] },
  report_exported: { format: ['html', 'pdf', 'markdown', 'csv', 'link'] },
  library_action: { action: ['rename', 'duplicate', 'archive', 'delete', 'restore', 'purge'] },
};
export const USAGE_EVENTS = Object.keys(SCHEMA);
export type UsageName = keyof typeof SCHEMA;

export interface UsageRow { install_id: string; session_id: string; name: string; props: Record<string, Val>; at: string; app_version: string }

const ls = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
const get = (k: string) => ls()?.getItem(k) ?? null;
const set = (k: string, v: string) => { try { ls()?.setItem(k, v); } catch { /* full or blocked: counts are optional */ } };
const del = (k: string) => { try { ls()?.removeItem(k); } catch { /* ignore */ } };
const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.floor(Math.random() * 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
const session = (() => { let s: string | null = null; return () => (s ??= uuid()); })();

export type Consent = 'yes' | 'no' | null;
export const consent = (): Consent => { const v = get(CONSENT_KEY); return v === 'yes' || v === 'no' ? v : null; };

/** Remembers when this browser first opened the app (kept locally; sent only as the time of `first_visit`, after opting in). */
export function noteFirstSeen(now = new Date()) { if (!get(FIRST_KEY)) set(FIRST_KEY, now.toISOString()); }

/** Keeps only known properties with allowed values. */
export function clean(name: string, props: Record<string, unknown> = {}): Record<string, Val> | null {
  const spec = SCHEMA[name]; if (!spec) return null;
  const out: Record<string, Val> = {};
  for (const [k, allowed] of Object.entries(spec)) {
    const v = props[k];
    if (v === undefined) continue;
    if (allowed === 'n') { if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.min(1000, Math.round(v))); }
    else if ((allowed as readonly Val[]).includes(v as Val)) out[k] = v as Val;
  }
  return out;
}

export const readQueue = (): UsageRow[] => { try { const v = JSON.parse(get(QUEUE_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeQueue = (q: UsageRow[]) => set(QUEUE_KEY, JSON.stringify(q.slice(-500)));

/** Records one event, if (and only if) the person has opted in. */
export function track(name: UsageName, props: Record<string, unknown> = {}, at = new Date()) {
  if (consent() !== 'yes') return;
  const p = clean(name, props); if (!p) return;
  const install = get(INSTALL_KEY); if (!install) return;
  writeQueue([...readQueue(), { install_id: install, session_id: session(), name, props: p, at: at.toISOString(), app_version: APP_VERSION }]);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(USAGE_EVENT));
}

export function setConsent(v: 'yes' | 'no') {
  set(CONSENT_KEY, v);
  if (v === 'yes') {
    if (!get(INSTALL_KEY)) set(INSTALL_KEY, uuid());
    const first = get(FIRST_KEY);
    track('first_visit', {}, first ? new Date(first) : new Date());
    void flush();
  } else { del(INSTALL_KEY); del(QUEUE_KEY); }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(USAGE_EVENT));
}

/** Where counts would go: the build's own project only. Null when this copy has none. */
export const usageEndpoint = (): { url: string; key: string } | null => {
  const c = cloudConfig();
  return c && c.source === 'build' ? { url: `${c.url}/rest/v1/usage_events`, key: c.anonKey } : null;
};

/** Sends queued events (up to 100). Keeps them if the server can't be reached. */
export async function flush(fetchFn: typeof fetch | undefined = typeof fetch === 'undefined' ? undefined : fetch, keepalive = false): Promise<number> {
  const q = readQueue(), end = usageEndpoint();
  if (consent() !== 'yes' || !q.length || !end || !fetchFn) return 0;
  const batch = q.slice(0, 100);
  try {
    const r = await fetchFn(end.url, { method: 'POST', keepalive, headers: { apikey: end.key, authorization: `Bearer ${end.key}`, 'content-type': 'application/json', prefer: 'return=minimal' }, body: JSON.stringify(batch) });
    if (!r.ok) return 0;
  } catch { return 0; }
  writeQueue(readQueue().slice(batch.length));
  set(SENT_KEY, new Date().toISOString());
  return batch.length;
}

export const lastSent = () => get(SENT_KEY);

/** Starts periodic sending (every minute, and when the tab is hidden). Call once. */
export function startUsage() {
  noteFirstSeen();
  track('app_open');
  if (typeof window === 'undefined') return;
  window.setInterval(() => { void flush(); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(undefined, true); });
}
