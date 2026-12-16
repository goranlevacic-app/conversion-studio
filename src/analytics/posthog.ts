// PostHog through the Reader extension (2.6+). The personal API key lives in the extension; this app
// only sends read-only queries for the connected project and reads the answers.
//
// Built to PostHog's documented query API (POST /api/projects/:id/query/ with HogQLQuery or
// FunnelsQuery). Answers are parsed defensively and anything unexpected is reported, not guessed.
import { ask, extensionVersion } from '../live/extension';
import { normPath } from '../decisions/data';
import type { DataRow } from '../decisions/store';
import { isSample, setSample, sampleQuery, SAMPLE_STATUS } from './posthogSample';
import { clicksHogQL, pageviewsHogQL, parseClickRows, parseCount, pageWhere, hogString, type ClickDevice, type ClickRow } from '../reality/clicks';

export const PH_MIN_VERSION = '2.6.0';
const newer = (v: string, min: string) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); } return true; };
/** True when PostHog can be used here: the Reader extension is new enough, or sample data is on. */
export const phSupported = () => { if (isSample()) return true; const v = extensionVersion(); return !!v && newer(v, PH_MIN_VERSION); };

export interface PhStatus { connected: boolean; host?: string; projectId?: string; hint?: string; sample?: boolean }
export const phStatus = (): Promise<PhStatus> => (isSample() ? Promise.resolve({ ...SAMPLE_STATUS, sample: true }) : ask<PhStatus>('cs-reader-analytics-status', {}, 10000));
/** Saves the key in the extension, then checks it with a tiny query; a refused key is removed again. */
export async function phConnect(host: string, projectId: string, key: string): Promise<PhStatus> {
  const st = await ask<PhStatus>('cs-reader-analytics-set', { host: host.trim().replace(/\/+$/, '') + '/', projectId: projectId.trim(), key: key.trim() }, 15000);
  try { await query({ kind: 'HogQLQuery', query: 'SELECT 1' }); }
  catch (e) { await phDisconnect().catch(() => {}); throw e; }
  return st;
}
export const phDisconnect = (): Promise<PhStatus> => { if (isSample()) { setSample(false); return Promise.resolve({ connected: false }); } return ask<PhStatus>('cs-reader-analytics-clear', {}, 10000); };
const query = (q: Record<string, unknown>) => (isSample() ? sampleQuery(q) : ask<{ columns: string[] | null; results: unknown }>('cs-reader-analytics-query', { query: q }, 90000));

/** Event names are interpolated into HogQL, so only plain names are accepted. */
export function eventName(e: string): string {
  const t = e.trim();
  if (!/^[\w$][\w$ .:\-/]{0,99}$/.test(t)) throw new Error('Use the event’s exact name (letters, numbers, $ _ - . : / and spaces).');
  return `'${t.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}
const days = (n: number) => Math.max(1, Math.min(365, Math.round(n)));

/** Sessions per page path over the last `n` days; with a conversion event, sessions that also had it. */
export function pagesHogQL(n: number, conversionEvent?: string): string {
  const d = days(n);
  const pv = `SELECT DISTINCT properties.$pathname AS path, properties.$session_id AS sid FROM events WHERE event = '$pageview' AND timestamp > now() - INTERVAL ${d} DAY AND notEmpty(ifNull(properties.$session_id, ''))`;
  if (!conversionEvent?.trim()) return `SELECT p.path AS path, count() AS sessions FROM (${pv}) AS p GROUP BY p.path ORDER BY sessions DESC LIMIT 2000`;
  const conv = `SELECT DISTINCT properties.$session_id AS sid FROM events WHERE event = ${eventName(conversionEvent)} AND timestamp > now() - INTERVAL ${d} DAY`;
  return `SELECT p.path AS path, count() AS sessions, countIf(notEmpty(ifNull(c.sid, ''))) AS conversions FROM (${pv}) AS p LEFT JOIN (${conv}) AS c ON p.sid = c.sid GROUP BY p.path ORDER BY sessions DESC LIMIT 2000`;
}

export function parsePagesResult(r: { columns: string[] | null; results: unknown }): DataRow[] {
  if (!Array.isArray(r.results)) throw new Error('PostHog’s answer had no rows.');
  const cols = r.columns ?? ['path', 'sessions', 'conversions'];
  const pi = cols.indexOf('path'), si = cols.indexOf('sessions'), ci = cols.indexOf('conversions');
  if (pi < 0 || si < 0) throw new Error('PostHog’s answer didn’t have the expected columns.');
  const by = new Map<string, DataRow>();
  for (const row of r.results as unknown[]) {
    if (!Array.isArray(row) || typeof row[pi] !== 'string' || !row[pi]) continue;
    const s = Number(row[si]); if (!Number.isFinite(s)) continue;
    const path = normPath(row[pi]); const prev = by.get(path); const c = ci >= 0 ? Number(row[ci]) : NaN;
    by.set(path, { path, sessions: (prev?.sessions ?? 0) + s, ...(ci >= 0 ? { conversions: (prev?.conversions ?? 0) + (Number.isFinite(c) ? c : 0) } : {}) });
  }
  return [...by.values()].sort((a, b) => b.sessions - a.sessions);
}

export async function phPages(n: number, conversionEvent?: string): Promise<DataRow[]> {
  return parsePagesResult(await query({ kind: 'HogQLQuery', query: pagesHogQL(n, conversionEvent) }));
}

/** A strict, ordered funnel over page views of the given paths (same person, within one day). */
export function funnelQuery(paths: string[], n: number) {
  return {
    kind: 'FunnelsQuery',
    series: paths.map((p) => ({ kind: 'EventsNode', event: '$pageview', name: '$pageview', custom_name: p, properties: [{ key: '$pathname', value: p, operator: 'exact', type: 'event' }] })),
    dateRange: { date_from: `-${days(n)}d` },
    funnelsFilter: { funnelWindowInterval: 1, funnelWindowIntervalUnit: 'day', funnelOrderType: 'ordered' },
  };
}

/** Step counts from a funnel answer: a list of steps, or one list per breakdown (then the first). */
export function parseFunnel(results: unknown, steps: number): number[] {
  let list = results as unknown[];
  if (Array.isArray(list) && Array.isArray(list[0])) list = list[0] as unknown[];
  if (!Array.isArray(list) || list.length !== steps) throw new Error('PostHog’s funnel answer didn’t match the steps asked for.');
  const sorted = [...list].sort((a, b) => Number((a as { order?: number }).order ?? 0) - Number((b as { order?: number }).order ?? 0));
  return sorted.map((s) => { const c = Number((s as { count?: unknown }).count); if (!Number.isFinite(c)) throw new Error('A funnel step had no count.'); return c; });
}

export async function phFunnel(paths: string[], n: number): Promise<number[]> {
  const r = await query(funnelQuery(paths, n));
  return parseFunnel(r.results, paths.length);
}

// ---------------------------------------------------------------- real clicks and before/after measurement


/** Clicks per element on one page, and its page views, for a period (YYYY-MM-DD, end exclusive). */
export async function phClicks(path: string, from: string, to: string, device: ClickDevice): Promise<{ rows: ClickRow[]; pageviews: number }> {
  const rows = parseClickRows(await query({ kind: 'HogQLQuery', query: clicksHogQL(path, from, to, device) }));
  const pageviews = parseCount(await query({ kind: 'HogQLQuery', query: pageviewsHogQL(path, from, to, device) }), 'pageviews');
  return { rows, pageviews };
}

/** What counts as a conversion in a before/after measurement: an event anywhere, or a click on an element of the page. */
export type PeriodMetric = { kind: 'event'; event: string } | { kind: 'click'; text: string };
/** Sessions that viewed the page in the period, and how many of them converted. */
export function periodHogQL(path: string, from: string, to: string, device: ClickDevice, m: PeriodMetric): string {
  const w = pageWhere(path, from, to, device);
  const win = `timestamp >= toDateTime(${hogString(`${from} 00:00:00`)}) AND timestamp < toDateTime(${hogString(`${to} 00:00:00`)})`;
  const pv = `SELECT DISTINCT properties.$session_id AS sid FROM events WHERE event = '$pageview' AND ${w} AND notEmpty(ifNull(properties.$session_id, ''))`;
  const t = m.kind === 'click' ? m.text.trim().toLowerCase().slice(0, 200) : '';
  if (m.kind === 'click' && !t) throw new Error('Enter the text of the element.');
  const conv = m.kind === 'event'
    ? `SELECT DISTINCT properties.$session_id AS sid FROM events WHERE event = ${eventName(m.event)} AND ${win}`
    : `SELECT DISTINCT properties.$session_id AS sid FROM events WHERE event = '$autocapture' AND properties.$event_type = 'click' AND lower(trim(ifNull(properties.$el_text, ''))) = ${hogString(t)} AND ${w}`;
  return `SELECT count() AS visitors, countIf(notEmpty(ifNull(c.sid, ''))) AS conversions FROM (${pv}) AS p LEFT JOIN (${conv}) AS c ON p.sid = c.sid`;
}
export async function phPeriod(path: string, from: string, to: string, device: ClickDevice, m: PeriodMetric): Promise<{ visitors: number; conversions: number }> {
  const r = await query({ kind: 'HogQLQuery', query: periodHogQL(path, from, to, device, m) });
  return { visitors: parseCount(r, 'visitors'), conversions: parseCount(r, 'conversions') };
}
