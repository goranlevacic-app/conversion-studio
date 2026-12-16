// Real clicks per element, to check the predicted order of attention against what visitors do.
//
// Sources:
// - PostHog autocapture ($autocapture events with $event_type = click), through the Reader extension:
//   the clicked element's text ($el_text) and link (elements_chain_href), counted per page path, device
//   type and period;
// - a CSV from any tool with one row per element: its text and/or link, and a click count.
// Clicks show what people acted on, not everything they looked at: a comparison with the predicted
// attention is a check of the model on clickable elements only, and is labelled that way.
import { persist } from '../lib/persist';
import { activeProjectId, inProject } from '../project/store';
import { parseCsv, normPath } from '../decisions/data';

export type ClickDevice = 'desktop' | 'mobile' | 'all';
export interface ClickRow { text: string; href: string; clicks: number; people: number | null }
export interface ClickData {
  id: string; projectId?: string;
  path: string; device: ClickDevice;
  source: 'posthog' | 'csv'; sourceLabel: string;
  /** Period, YYYY-MM-DD, inclusive start and exclusive end (CSV: as entered, may be empty). */
  from: string; to: string;
  /** Page views in the same period and device, when known (clicks per view). */
  pageviews: number | null;
  rows: ClickRow[];
  /** Made up by the PostHog sample data: shown, never counted in Prediction accuracy. */
  sample?: boolean;
  at: string;
}

export const CLICKS_KEY = 'conversion-studio/reality/clicks/v1';
export const CLICKS_EVENT = 'cs:clicks';
const read = (): ClickData[] => { try { const v = JSON.parse(localStorage.getItem(CLICKS_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const readClicks = () => read().filter((c) => inProject(c));
/** Latest click data for a page path and device ('all' data is used when there is none for the device). */
export function clicksFor(path: string, device: ClickDevice): ClickData | null {
  const p = normPath(path);
  const mine = readClicks().filter((c) => c.path === p);
  return mine.find((c) => c.device === device) ?? mine.find((c) => c.device === 'all') ?? null;
}
export function saveClicks(d: Omit<ClickData, 'id' | 'projectId' | 'at'>): ClickData {
  const r: ClickData = { ...d, path: normPath(d.path), id: Math.random().toString(36).slice(2, 10), projectId: activeProjectId(), at: new Date().toISOString() };
  const rest = read().filter((c) => !(inProject(c) && c.path === r.path && c.device === r.device));
  persist(CLICKS_KEY, JSON.stringify([r, ...rest].slice(0, 300)));
  window.dispatchEvent(new CustomEvent(CLICKS_EVENT));
  return r;
}
export function removeClicks(id: string) { persist(CLICKS_KEY, JSON.stringify(read().filter((c) => c.id !== id))); window.dispatchEvent(new CustomEvent(CLICKS_EVENT)); }

/** Device of a captured size: phones and small tablets count as mobile. */
export const deviceOfWidth = (w: number): ClickDevice => (w < 768 ? 'mobile' : 'desktop');

// ---------------------------------------------------------------- PostHog (HogQL)

/** A string literal for HogQL. */
export const hogString = (s: string) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const dayString = (d: Date) => d.toISOString().slice(0, 10);
export function pageWhere(path: string, from: string, to: string, device: ClickDevice) {
  if (!DATE.test(from) || !DATE.test(to)) throw new Error('Dates must be YYYY-MM-DD.');
  const p = normPath(path), alt = p === '/' ? '/' : `${p}/`;
  const dev = device === 'desktop' ? ` AND properties.$device_type = 'Desktop'` : device === 'mobile' ? ` AND properties.$device_type IN ('Mobile', 'Tablet')` : '';
  return `properties.$pathname IN (${hogString(p)}, ${hogString(alt)}) AND timestamp >= toDateTime(${hogString(`${from} 00:00:00`)}) AND timestamp < toDateTime(${hogString(`${to} 00:00:00`)})${dev}`;
}
/** Clicks per element (text and link) on one page. */
export const clicksHogQL = (path: string, from: string, to: string, device: ClickDevice) =>
  `SELECT properties.$el_text AS text, elements_chain_href AS href, count() AS clicks, count(DISTINCT person_id) AS people FROM events WHERE event = '$autocapture' AND properties.$event_type = 'click' AND ${pageWhere(path, from, to, device)} GROUP BY text, href ORDER BY clicks DESC LIMIT 300`;
export const pageviewsHogQL = (path: string, from: string, to: string, device: ClickDevice) =>
  `SELECT count() AS pageviews FROM events WHERE event = '$pageview' AND ${pageWhere(path, from, to, device)}`;

export function parseClickRows(r: { columns: string[] | null; results: unknown }): ClickRow[] {
  if (!Array.isArray(r.results)) throw new Error('PostHog’s answer had no rows.');
  const cols = r.columns ?? ['text', 'href', 'clicks', 'people'];
  const ti = cols.indexOf('text'), hi = cols.indexOf('href'), ci = cols.indexOf('clicks'), pi = cols.indexOf('people');
  if (ci < 0 || (ti < 0 && hi < 0)) throw new Error('PostHog’s answer didn’t have the expected columns.');
  const out: ClickRow[] = [];
  for (const row of r.results as unknown[]) {
    if (!Array.isArray(row)) continue;
    const clicks = Number(row[ci]); if (!(clicks > 0)) continue;
    const text = ti >= 0 && typeof row[ti] === 'string' ? (row[ti] as string).trim().slice(0, 200) : '';
    const href = hi >= 0 && typeof row[hi] === 'string' ? (row[hi] as string).trim().slice(0, 500) : '';
    if (!text && !href) continue;
    const people = pi >= 0 ? Number(row[pi]) : NaN;
    out.push({ text, href, clicks, people: Number.isFinite(people) ? people : null });
  }
  return out;
}
export function parseCount(r: { columns: string[] | null; results: unknown }, col: string): number {
  const cols = r.columns ?? [col]; const i = Math.max(0, cols.indexOf(col));
  const row = Array.isArray(r.results) ? (r.results as unknown[])[0] : null;
  const n = Array.isArray(row) ? Number(row[i]) : NaN;
  if (!Number.isFinite(n)) throw new Error('PostHog’s answer had no count.');
  return n;
}

// ---------------------------------------------------------------- CSV

const TEXT = /^(text|element|element text|label|\$el_text|button|link text|name|element name)$/i;
const HREF = /^(href|link|url|target|destination|link url|element href)$/i;
const CLICKS = /^(clicks|count|click count|total clicks|events|\$autocapture|taps)$/i;
const PEOPLE = /^(people|users|unique clicks|persons|unique users|visitors)$/i;
/** Rows of a click export: a text and/or link column and a click count. */
export function parseClicksCsv(text: string): ClickRow[] {
  const rows = parseCsv(text); if (rows.length < 2) throw new Error('The file has no rows.');
  const head = rows[0].map((h) => h.replace(/^"|"$/g, '').trim());
  const ti = head.findIndex((h) => TEXT.test(h)), hi = head.findIndex((h) => HREF.test(h)), ci = head.findIndex((h) => CLICKS.test(h)), pi = head.findIndex((h) => PEOPLE.test(h));
  if (ci < 0) throw new Error('No click count column found (named clicks, count or click count).');
  if (ti < 0 && hi < 0) throw new Error('No element column found (named text, element or label, and/or href or link).');
  const num = (s: string | undefined) => Number(String(s ?? '').replace(/[\s,'’]/g, ''));
  const out: ClickRow[] = [];
  for (const r of rows.slice(1)) {
    const clicks = num(r[ci]); if (!(clicks > 0)) continue;
    const t = ti >= 0 ? (r[ti] ?? '').trim().slice(0, 200) : '', h = hi >= 0 ? (r[hi] ?? '').trim().slice(0, 500) : '';
    if (!t && !h) continue;
    if (/^(total|totals|sum)$/i.test(t)) continue;
    const people = pi >= 0 ? num(r[pi]) : NaN;
    out.push({ text: t, href: h, clicks, people: Number.isFinite(people) && people > 0 ? people : null });
  }
  if (!out.length) throw new Error('No rows with a click count above zero.');
  return out;
}
