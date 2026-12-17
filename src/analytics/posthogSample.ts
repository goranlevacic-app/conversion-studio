// PostHog sample data: a stand-in for a PostHog project, to try and test every PostHog feature of the
// app without an account or the extension. Turned on in Decisions → Data → PostHog → “Use sample data”.
// Every answer is made up, labelled as sample data wherever it is shown, and the same for the same
// question (seeded by page, period and device), so tests and screenshots are repeatable.
//
// The story it tells, so a tester knows what to expect:
// - Pages: the project's audited pages plus a few common ones, 120–950 sessions a day each, about 56%
//   desktop and 44% phones and tablets; 2–6% of sessions convert (any event name counts).
// - A change shipped SHIP_DAYS_AGO days ago (SAMPLE_SHIP_DATE) lifted conversions on every page by
//   about 18%: a before/after measurement around that date shows it, and around other dates it doesn't.
// - Clicks: for a page open in Visual hierarchy, clicks follow the predicted prominence of its buttons
//   and links (squared), with noise, except that one element ranked 4th–8th gets four times its share
//   (people look for it) and the second-ranked one gets a sixth (passed over). Clicks on a cookie
//   banner and a menu are added, which the capture doesn't show.
// - Funnels: 35–70% of people continue at each step.
import type { Target } from '../reality/compare';

export const SAMPLE_KEY = 'conversion-studio/posthog/sample/v1';
export const SHIP_DAYS_AGO = 21, LIFT = 1.18;
export const isSample = () => { try { return localStorage.getItem(SAMPLE_KEY) === '1'; } catch { return false; } };
export const setSample = (on: boolean) => { try { if (on) localStorage.setItem(SAMPLE_KEY, '1'); else localStorage.removeItem(SAMPLE_KEY); } catch { /* storage refused */ } };
export const SAMPLE_STATUS = { connected: true, host: 'sample data', projectId: 'sample', hint: 'none' };
const dayMs = 864e5;
export const sampleShipDate = (now = Date.now()) => new Date(now - SHIP_DAYS_AGO * dayMs).toISOString().slice(0, 10);

// ---------------------------------------------------------------- seeded randomness
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: string) { let a = hash(seed); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const between = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);

// ---------------------------------------------------------------- pages
const EXTRA = ['/', '/pricing', '/signup', '/features', '/blog', '/about', '/contact', '/checkout'];
const norm = (p: string) => { try { p = new URL(p, 'https://x.invalid').pathname; } catch { /* keep */ } return p.length > 1 ? p.replace(/\/+$/, '') : '/'; };
function samplePaths(): string[] {
  let audited: string[] = [];
  try { const v = JSON.parse(localStorage.getItem('conversion-studio/audit/pages/v1') ?? '[]'); if (Array.isArray(v)) audited = v.map((p) => (p && typeof p.url === 'string' ? norm(p.url) : '')).filter(Boolean); } catch { /* none */ }
  return [...new Set([...audited, ...EXTRA])];
}
/** Sessions a day on a page: the home page gets the most. */
export const perDay = (path: string) => (path === '/' || /^\/index/.test(path) ? 950 : Math.round(between(rng(`pd:${path}`), 120, 600)));
export const baseRate = (path: string) => between(rng(`cr:${path}`), 0.02, 0.06);
const share = (device: string) => (device === 'desktop' ? 0.56 : device === 'mobile' ? 0.44 : 1);
const lifted = (from: string) => from >= sampleShipDate();

// ---------------------------------------------------------------- clicks follow the page's own elements
const registered = new Map<string, Target[]>();
/** The buttons and links of a page open in Visual hierarchy, so its sample clicks follow them. */
export const registerSampleTargets = (path: string, targets: Target[]) => { registered.set(norm(path), targets); };

function sampleClicks(path: string, from: string, to: string, device: string): unknown[][] {
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / dayMs));
  const sessions = perDay(path) * days * share(device);
  const r = rng(`ck:${path}:${from}:${to}:${device}`);
  const targets = [...(registered.get(path) ?? [])].sort((a, b) => b.prominence - a.prominence);
  const rows: [string, string | null, number][] = [];
  if (targets.length) {
    const pick = rng(`pick:${path}`), surprise = Math.min(targets.length - 1, 3 + Math.floor(pick() * 5));
    const seen = new Set<string>();
    targets.forEach((t, i) => {
      const key = `${t.label}|${t.href ?? ''}`; if (seen.has(key)) return; seen.add(key);
      let w = Math.pow(Math.max(1, t.prominence) / 100, 2) * between(r, 0.7, 1.4);
      // The surprise: an element predicted well down the list that people click most, whatever the day's jitter.
      if (i === surprise) w = Math.pow(Math.max(1, targets[0].prominence) / 100, 2) * 1.6; else if (i === 1) w /= 6;
      rows.push([t.label, t.href, w]);
    });
  } else {
    for (const [label, href, w] of [['Get started', null, 1], ['Pricing', '/pricing', 0.6], ['Log in', '/login', 0.45], ['Learn more', null, 0.3], ['Contact', '/contact', 0.15]] as const) rows.push([label, href, w * between(r, 0.8, 1.2)]);
  }
  const total = rows.reduce((s, x) => s + x[2], 0) || 1, clicks = sessions * 0.35;
  const out = rows.map(([text, href, w]) => [text, href, Math.round((w / total) * clicks)] as [string, string | null, number]).filter((x) => x[2] > 0);
  out.push(['Accept all', null, Math.round(sessions * 0.05)], ['Menu', null, Math.round(sessions * 0.02)]);
  return out.sort((a, b) => b[2] - a[2]).map(([t, h, c]) => [t, h, c, Math.round(c * between(r, 0.7, 0.85))]);
}

// ---------------------------------------------------------------- answering queries
const lit = (s: string | undefined) => (s ?? '').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
const after = (q: string, re: RegExp) => lit(q.match(re)?.[1]);
const deviceOf = (q: string) => (/\$device_type = 'Desktop'/.test(q) ? 'desktop' : /\$device_type IN \('Mobile'/.test(q) ? 'mobile' : 'all');
const datesOf = (q: string) => [...q.matchAll(/toDateTime\('(\d{4}-\d{2}-\d{2}) 00:00:00'\)/g)].map((m) => m[1]);

/** Answers a query the way PostHog would, from the sample data. */
export async function sampleQuery(q: Record<string, unknown>): Promise<{ columns: string[] | null; results: unknown }> {
  await new Promise((ok) => setTimeout(ok, 250)); // a short wait, so loading states show as they would
  if (q.kind === 'FunnelsQuery') {
    const series = (q.series as { custom_name?: string }[]) ?? [];
    const days = Number(String((q.dateRange as { date_from?: string })?.date_from ?? '-30d').replace(/[^\d]/g, '')) || 30;
    let n = Math.round(perDay(norm(series[0]?.custom_name ?? '/')) * days * 0.9);
    const r = rng(`fn:${series.map((s) => s.custom_name).join('>')}:${days}`);
    return { columns: null, results: series.map((s, i) => { if (i) n = Math.round(n * between(r, 0.35, 0.7)); return { order: i, count: n, name: '$pageview', custom_name: s.custom_name }; }) };
  }
  const hq = String(q.query ?? '');
  const path = norm(after(hq, /properties\.\$pathname IN \('((?:[^'\\]|\\.)*)'/));
  const [from, to] = datesOf(hq), device = deviceOf(hq);
  if (/GROUP BY text, href/.test(hq)) return { columns: ['text', 'href', 'clicks', 'people'], results: sampleClicks(path, from, to, device) };
  if (/AS pageviews/.test(hq)) { const days = Math.round((Date.parse(to) - Date.parse(from)) / dayMs); return { columns: ['pageviews'], results: [[Math.round(perDay(path) * days * share(device) * 1.3)]] }; }
  if (/AS visitors/.test(hq)) {
    const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / dayMs));
    const r = rng(`pp:${path}:${from}:${to}:${device}:${hq.length}`);
    const visitors = Math.round(perDay(path) * days * share(device) * between(r, 0.96, 1.04));
    const click = after(hq, /lower\(trim\(ifNull\(properties\.\$el_text, ''\)\)\) = '((?:[^'\\]|\\.)*)'/);
    const rate = (click ? between(rng(`cl:${path}:${click}`), 0.04, 0.12) : baseRate(path)) * (lifted(from) ? LIFT : 1) * between(r, 0.97, 1.03);
    return { columns: ['visitors', 'conversions'], results: [[visitors, Math.round(visitors * rate)]] };
  }
  if (/GROUP BY p\.path/.test(hq)) {
    const days = Number(hq.match(/INTERVAL (\d+) DAY/)?.[1] ?? 30), conv = /AS conversions/.test(hq);
    return { columns: conv ? ['path', 'sessions', 'conversions'] : ['path', 'sessions'], results: samplePaths().map((p) => { const s = perDay(p) * days; return conv ? [p, s, Math.round(s * baseRate(p))] : [p, s]; }) };
  }
  throw new Error('The sample data doesn’t answer this kind of query.');
}
