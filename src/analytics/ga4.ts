// Google Analytics 4 through Google's own sign-in in the browser (Google Identity Services, token
// model). The access token is read-only (analytics.readonly), kept in memory for its hour, and never
// stored or sent anywhere but Google's APIs.
//
// Needs an OAuth client ID for this site (a Google Cloud project, "Web application" client with this
// site as an authorised JavaScript origin): VITE_GOOGLE_CLIENT_ID at build time, or pasted in the app.
import { normPath } from '../decisions/data';
import type { DataRow } from '../decisions/store';

export const GA_CLIENT_KEY = 'conversion-studio/ga4/client/v1';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const gaClientId = (): string | null => localStorage.getItem(GA_CLIENT_KEY) || env.VITE_GOOGLE_CLIENT_ID || null;
export function setGaClientId(id: string) {
  const t = id.trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(t)) throw new Error('The client ID ends in .apps.googleusercontent.com');
  localStorage.setItem(GA_CLIENT_KEY, t);
}

interface TokenClient { requestAccessToken(o?: { prompt?: string }): void }
interface Gis { accounts: { oauth2: { initTokenClient(c: { client_id: string; scope: string; callback: (r: { access_token?: string; expires_in?: number; error?: string; error_description?: string }) => void; error_callback?: (e: { type?: string; message?: string }) => void }): TokenClient; revoke(token: string, done?: () => void): void } } }

let gis: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  gis ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => (w.google?.accounts?.oauth2 ? resolve(w.google) : reject(new Error('Google sign-in didn’t load.')));
    s.onerror = () => { gis = null; reject(new Error('Google sign-in couldn’t be loaded (blocked or offline).')); };
    document.head.appendChild(s);
  });
  return gis;
}

let token: { value: string; until: number } | null = null;
export const gaSignedIn = () => !!token && token.until > Date.now();
/** Asks Google for a read-only Analytics token (a Google window opens the first time). */
export async function gaToken(): Promise<string> {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const id = gaClientId();
  if (!id) throw new Error('Google Analytics isn’t set up for this copy: an OAuth client ID is needed.');
  const g = await loadGis();
  return new Promise((resolve, reject) => {
    const c = g.accounts.oauth2.initTokenClient({
      client_id: id, scope: SCOPE,
      callback: (r) => { if (!r.access_token) return reject(new Error(r.error_description || r.error || 'Google didn’t grant access.')); token = { value: r.access_token, until: Date.now() + (r.expires_in ?? 3600) * 1000 }; resolve(r.access_token); },
      error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'The Google window was closed.' : e.message || 'Google sign-in failed.')),
    });
    c.requestAccessToken();
  });
}
export async function gaSignOut() { const t = token?.value; token = null; if (t) { try { (await loadGis()).accounts.oauth2.revoke(t); } catch { /* ignore */ } } }

async function call<T>(url: string, body?: unknown): Promise<T> {
  const t = await gaToken();
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Analytics: ${(j as { error?: { message?: string } }).error?.message ?? r.status}`);
  return j as T;
}

export interface GaProperty { id: string; name: string; account: string }
export async function gaProperties(): Promise<GaProperty[]> {
  const j = await call<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[] }>('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200');
  return (j.accountSummaries ?? []).flatMap((a) => (a.propertySummaries ?? []).map((p) => ({ id: p.property.replace(/^properties\//, ''), name: p.displayName ?? p.property, account: a.displayName ?? '' })));
}

export function pagesReportBody(n: number) {
  return { dateRanges: [{ startDate: `${Math.max(1, Math.min(365, Math.round(n)))}daysAgo`, endDate: 'today' }], dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'sessions' }, { name: 'sessionKeyEventRate' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 5000 };
}
export function parsePagesReport(j: { rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[] }): DataRow[] {
  const by = new Map<string, DataRow>();
  for (const r of j.rows ?? []) {
    // Converted sessions = sessions × the share of sessions with a key event (GA4 gives the rate per page).
    const raw = r.dimensionValues?.[0]?.value; const s = Number(r.metricValues?.[0]?.value); const c = Math.round(s * Number(r.metricValues?.[1]?.value));
    if (!raw || raw === '(not set)' || !Number.isFinite(s)) continue;
    const path = normPath(raw); const prev = by.get(path);
    by.set(path, { path, sessions: (prev?.sessions ?? 0) + s, conversions: (prev?.conversions ?? 0) + (Number.isFinite(c) ? c : 0) });
  }
  return [...by.values()].sort((a, b) => b.sessions - a.sessions);
}
export async function gaPages(propertyId: string, n: number): Promise<DataRow[]> {
  if (!/^\d{4,15}$/.test(propertyId)) throw new Error('Choose a Google Analytics 4 property.');
  return parsePagesReport(await call(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, pagesReportBody(n)));
}
