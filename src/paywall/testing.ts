// Paywall testing: moderated / unmoderated behaviour sessions on two design versions, and
// real-traffic results imported from analytics or payment exports. Everything here works on
// data the user actually collected; nothing is simulated.
import { wilson, medianCI, mannWhitney, fisherExact, median, type CI } from '../behavior/bstats';

export type Arm = 'A' | 'B';
export type Outcome = 'completed' | 'declined' | 'gave-up';

export interface StudySession {
  id: string;
  arm: Arm;
  designId: string;
  designName: string;
  startedAt: number;
  durationMs: number; // task start → end, hidden-tab time excluded
  outcome: Outcome;
  plan?: string; // plan chosen at completion
  errors: number; // validation errors shown
  steps: number; // checkout steps passed
  events: { t: number; e: string }[];
  ease?: number; // Single Ease Question, 1–7
  confidence?: number; // "confident I chose the right plan", 1–7
  device: 'desktop' | 'mobile';
}

export interface Study {
  id: string;
  name: string;
  aId: string;
  bId: string;
  task: string;
  createdAt: number;
  sessions: StudySession[];
}

/** Balanced assignment: the arm with fewer sessions, ties broken at random. */
export function nextArm(s: Study, rnd = Math.random): Arm {
  const a = s.sessions.filter((x) => x.arm === 'A').length, b = s.sessions.length - a;
  return a < b ? 'A' : b < a ? 'B' : rnd() < 0.5 ? 'A' : 'B';
}

export interface ArmSummary {
  arm: Arm; n: number; completed: number; completion: CI; declined: number; gaveUp: number;
  time: CI; errorsMean: number; ease: number; confidence: number; plans: Record<string, number>;
}

export function summarizeArm(s: Study, arm: Arm): ArmSummary {
  const list = s.sessions.filter((x) => x.arm === arm);
  const done = list.filter((x) => x.outcome === 'completed');
  const plans: Record<string, number> = {};
  for (const d of done) if (d.plan) plans[d.plan] = (plans[d.plan] ?? 0) + 1;
  const eases = list.map((x) => x.ease).filter((x): x is number => typeof x === 'number');
  const confs = list.map((x) => x.confidence).filter((x): x is number => typeof x === 'number');
  return {
    arm, n: list.length, completed: done.length, completion: wilson(done.length, list.length),
    declined: list.filter((x) => x.outcome === 'declined').length, gaveUp: list.filter((x) => x.outcome === 'gave-up').length,
    time: medianCI(done.map((x) => x.durationMs)),
    errorsMean: list.length ? list.reduce((t, x) => t + x.errors, 0) / list.length : NaN,
    ease: eases.length ? median(eases) : NaN, confidence: confs.length ? median(confs) : NaN, plans,
  };
}

export interface StudyVerdict { lines: string[]; pCompletion: number; pTime: number; pEase: number; enough: boolean }

/** Plain-language reading of the study. Never declares a winner on speed alone. */
export function readStudy(s: Study): StudyVerdict {
  const A = summarizeArm(s, 'A'), B = summarizeArm(s, 'B');
  const lines: string[] = [];
  const enough = A.n >= 5 && B.n >= 5;
  const pCompletion = A.n && B.n ? fisherExact(A.completed, A.n - A.completed, B.completed, B.n - B.completed) : NaN;
  const tA = s.sessions.filter((x) => x.arm === 'A' && x.outcome === 'completed').map((x) => x.durationMs);
  const tB = s.sessions.filter((x) => x.arm === 'B' && x.outcome === 'completed').map((x) => x.durationMs);
  const pTime = tA.length >= 3 && tB.length >= 3 ? mannWhitney(tA, tB).p : NaN;
  const eA = s.sessions.filter((x) => x.arm === 'A' && x.ease).map((x) => x.ease!), eB = s.sessions.filter((x) => x.arm === 'B' && x.ease).map((x) => x.ease!);
  const pEase = eA.length >= 3 && eB.length >= 3 ? mannWhitney(eA, eB).p : NaN;
  if (!enough) {
    lines.push(`Too few sessions to compare yet (A: ${A.n}, B: ${B.n}). Aim for at least 5 per version to spot big usability problems, and many more before reading differences in rates.`);
    return { lines, pCompletion, pTime, pEase, enough };
  }
  const sig = (p: number) => isFinite(p) && p < 0.05;
  const diff = (A.completion.est - B.completion.est) * 100;
  lines.push(sig(pCompletion)
    ? `Completion differs: ${Math.abs(diff).toFixed(0)} points higher for ${diff > 0 ? 'A' : 'B'} (Fisher exact p = ${pCompletion.toFixed(3)}).`
    : `No clear difference in completion (A ${Math.round(A.completion.est * 100)}%, B ${Math.round(B.completion.est * 100)}%, p = ${isFinite(pCompletion) ? pCompletion.toFixed(2) : 'n/a'}).`);
  if (isFinite(pEase)) lines.push(sig(pEase) ? `People rated ${A.ease > B.ease ? 'A' : 'B'} easier (median ${Math.max(A.ease, B.ease)} vs ${Math.min(A.ease, B.ease)} of 7, p = ${pEase.toFixed(3)}).` : `Ease ratings are similar (median A ${A.ease}, B ${B.ease} of 7).`);
  if (isFinite(pTime)) lines.push(sig(pTime) ? `Completed sessions were faster on ${A.time.est < B.time.est ? 'A' : 'B'} (Mann–Whitney p = ${pTime.toFixed(3)}). Faster isn’t better on its own: check completion, plan choice and confidence too.` : 'Time to complete is similar.');
  const topA = Object.entries(A.plans).sort((x, y) => y[1] - x[1])[0], topB = Object.entries(B.plans).sort((x, y) => y[1] - x[1])[0];
  if (topA && topB && topA[0] !== topB[0]) lines.push(`Most chosen plan differs: “${topA[0]}” on A, “${topB[0]}” on B. Check that each version leads people to the plan that actually fits them.`);
  lines.push('This is a small usability study. It shows how people handle each version, not how many real visitors would buy. Confirm important changes with a live A/B test.');
  return { lines, pCompletion, pTime, pEase, enough };
}

export function sessionsCSV(s: Study): string {
  const esc = (v: unknown) => { const t = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['session', 'version', 'design', 'started', 'duration_ms', 'outcome', 'plan', 'errors', 'steps', 'ease_1to7', 'confidence_1to7', 'device'];
  const rows = s.sessions.map((x) => [x.id, x.arm, x.designName, new Date(x.startedAt).toISOString(), Math.round(x.durationMs), x.outcome, x.plan, x.errors, x.steps, x.ease, x.confidence, x.device].map(esc).join(','));
  return [head.join(','), ...rows].join('\n');
}

// ---------------------------------------------------------------- real-traffic results

/** Minimal CSV parser: commas, semicolons or tabs; quoted fields with "" escapes. */
export function parseCSV(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some((x) => x !== '')) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

export interface Mapping { group: number | null; visitors: number | 'manual'; conversions: number | 'count' }

/** Aggregate CSV rows into visitors/conversions per group value (or one total when group is null). */
export function aggregate(rows: string[][], m: Mapping): { key: string; visitors: number | null; conversions: number }[] {
  const body = rows.slice(1);
  const num = (v: string) => { const n = Number(String(v).replace(/[^\d.-]/g, '')); return isFinite(n) ? n : 0; };
  const out = new Map<string, { visitors: number; conversions: number }>();
  for (const r of body) {
    const key = m.group === null ? 'All rows' : (r[m.group] ?? '').trim() || '(blank)';
    const cur = out.get(key) ?? { visitors: 0, conversions: 0 };
    if (m.visitors !== 'manual') cur.visitors += num(r[m.visitors] ?? '0');
    cur.conversions += m.conversions === 'count' ? 1 : num(r[m.conversions] ?? '0');
    out.set(key, cur);
  }
  return [...out.entries()].map(([key, v]) => ({ key, visitors: m.visitors === 'manual' ? null : v.visitors, conversions: v.conversions }));
}

/** Guess sensible columns from common export headers (GA4, Stripe, RevenueCat, generic). */
export function guessMapping(header: string[]): Mapping {
  const find = (re: RegExp) => { const i = header.findIndex((h) => re.test(h)); return i < 0 ? null : i; };
  const group = find(/variant|version|experiment|paywall|offering|design|page|landing/i);
  const visitors = find(/visitors|users|sessions|views|impressions/i);
  const conversions = find(/conversions?|purchases?|transactions?|trials?|subscri|orders?|key events/i);
  return { group, visitors: visitors ?? 'manual', conversions: conversions ?? 'count' };
}

/** Spearman rank correlation (average ranks for ties). */
export function spearman(x: number[], y: number[]): number {
  const rank = (a: number[]) => {
    const idx = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array(a.length).fill(0);
    for (let i = 0; i < idx.length;) {
      let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const n = x.length; if (n < 2) return NaN;
  const rx = rank(x), ry = rank(y);
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : NaN;
}
