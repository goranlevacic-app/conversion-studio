// The week in a project: what was analysed, fixed, decided and found worse in the last 7 days. Built
// only from what this browser holds; the sample project's seeded records never count as progress.
import { readIndex, isActive } from '../audit/pages';
import { readScreens } from '../audit/screens';
import { readRechecks } from '../audit/recheck';
import { readDecisions, readExperiments } from './store';
import { readMonitors } from '../monitor/store';
import { compareRuns, regressions } from '../monitor/model';
import { projectOf } from '../project/store';
import { readSentAll } from './tickets';

export interface DigestLine { kind: 'analysed' | 'fixed' | 'still' | 'regression' | 'decided' | 'shipped' | 'concluded' | 'ticket'; n: number; text: string; tone: 'good' | 'bad' | 'neutral' }
export interface Digest { since: string; until: string; lines: DigestLine[] }

const WEEK = 7 * 86_400_000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function weeklyDigest(projectId: string, now = Date.now()): Digest {
  const since = now - WEEK, inWeek = (iso?: string) => !!iso && Date.parse(iso) >= since && Date.parse(iso) <= now;
  const mine = <T extends { projectId?: string }>(x: T) => projectOf(x) === projectId;
  const lines: DigestLine[] = [];

  const pages = readIndex().filter((p) => mine(p) && !p.variant);
  const pageIds = new Set(pages.map((p) => p.captureId));
  const analysed = pages.filter((p) => isActive(p) && inWeek(p.capturedAt)).length + readScreens().filter((s) => mine(s) && inWeek(s.createdAt)).length;
  if (analysed) lines.push({ kind: 'analysed', n: analysed, text: `${plural(analysed, 'analysis', 'analyses')} saved`, tone: 'neutral' });

  const checks = Object.values(readRechecks()).filter((r) => pageIds.has(r.captureId) && inWeek(r.at));
  const fixed = checks.filter((r) => r.status === 'fixed').length, still = checks.length - fixed;
  if (fixed) lines.push({ kind: 'fixed', n: fixed, text: `${plural(fixed, 'fix', 'fixes')} confirmed by a re-check`, tone: 'good' });
  if (still) lines.push({ kind: 'still', n: still, text: `${plural(still, 'finding')} re-checked and still there`, tone: 'bad' });

  for (const m of readMonitors().filter(mine)) {
    let bad = 0;
    m.runs.forEach((r, i) => { const prev = m.runs[i - 1]; if (prev && inWeek(r.at) && !r.error && !prev.error) bad += regressions(compareRuns(prev, r)).length; });
    if (bad) lines.push({ kind: 'regression', n: bad, text: `${plural(bad, 'regression')} on ${m.title} (monitoring)`, tone: 'bad' });
  }

  const decisions = readDecisions().filter((d) => mine(d) && !d.seed);
  const made = decisions.filter((d) => inWeek(d.createdAt)).length;
  const shipped = decisions.filter((d) => d.history.some((h) => inWeek(h.at) && ['shipped', 'validated', 'refuted'].includes(h.status))).length;
  if (made) lines.push({ kind: 'decided', n: made, text: `${plural(made, 'decision')} recorded`, tone: 'neutral' });
  if (shipped) lines.push({ kind: 'shipped', n: shipped, text: `${plural(shipped, 'decision')} shipped or measured`, tone: 'good' });

  const concluded = readExperiments().filter((x) => mine(x) && !x.seed && x.status === 'done' && inWeek(x.endedAt));
  if (concluded.length) lines.push({ kind: 'concluded', n: concluded.length, text: `${plural(concluded.length, 'experiment')} concluded${concluded.length === 1 && concluded[0].outcome ? `: ${concluded[0].outcome}` : ''}`, tone: 'neutral' });

  const keys = Object.entries(readSentAll()).filter(([k, v]) => inWeek(v.at) && (k.startsWith('audit:') ? pageIds.has(k.split(':')[1]) : true)).length;
  if (keys) lines.push({ kind: 'ticket', n: keys, text: `${plural(keys, 'ticket')} drafted for the team`, tone: 'neutral' });

  return { since: new Date(since).toISOString(), until: new Date(now).toISOString(), lines };
}

/** The digest as plain lines for the weekly email (no page addresses or finding text). */
export const digestLines = (d: Digest, open: number) => [...d.lines.map((l) => l.text), `${plural(open, 'finding')} open now`];

// ---------------------------------------------------------------- weekly email

const EMAIL_KEY = 'conversion-studio/digest/email/v1';
type EmailState = Record<string, { on: boolean; last?: string }>;
const readEmail = (): EmailState => { try { const v = JSON.parse(localStorage.getItem(EMAIL_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const writeEmail = (s: EmailState) => { try { localStorage.setItem(EMAIL_KEY, JSON.stringify(s)); } catch { /* ignore */ } };
export const digestEmailOn = (projectId: string) => !!readEmail()[projectId]?.on;
export const digestEmailLast = (projectId: string) => readEmail()[projectId]?.last ?? null;
export function setDigestEmail(projectId: string, on: boolean) { const s = readEmail(); s[projectId] = { ...s[projectId], on }; writeEmail(s); }
export function markDigestSent(projectId: string, at = new Date().toISOString()) { const s = readEmail(); s[projectId] = { ...s[projectId], on: s[projectId]?.on ?? true, last: at }; writeEmail(s); }

/** Monday 00:00 local time of the week containing `now`. */
export const weekStart = (now = new Date()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
/** Due when it's on and nothing was sent since this week's Monday. */
export const digestDue = (projectId: string, now = new Date()) => { const s = readEmail()[projectId]; return !!s?.on && (!s.last || Date.parse(s.last) < weekStart(now).getTime()); };
