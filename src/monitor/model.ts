// Continuous audit: the same page captured again on a schedule, each run compared with the one before.
// A regression is a measured difference between two captures of the same page at the same sizes.
import type { PageAudit, Severity } from '../audit/engine';
import type { Capture } from '../live/capture';

export interface MonitorRun {
  at: string;
  captureId?: string;
  error?: string;
  overall: number | null;
  scores: Record<string, number | null>;
  counts: Record<Severity, number>;
  /** Rule ids with their severity and title (to tell new problems from old ones). */
  issues: { id: string; severity: Severity; title: string; category: string }[];
  /** Narrowest size's loading measurements. */
  perf: { lcp: number; cls: number; tbt: number } | null;
}
export interface Monitor {
  id: string; projectId?: string;
  url: string; title: string;
  sizes: string[];
  every: 'daily' | 'weekly';
  /** The browser that runs it (other members' browsers only show results). */
  runner: string;
  createdAt: string;
  runs: MonitorRun[];
  /** Regressions not yet looked at. */
  unseen?: number;
  paused?: boolean;
  /** Email the signed-in user when a run finds regressions (needs an account and the monitor-alert function). */
  email?: boolean;
}

export const RUNS_KEPT = 30;
export const PERIOD_MS = { daily: 24 * 3600_000, weekly: 7 * 24 * 3600_000 } as const;

export function runOf(c: Capture, a: PageAudit): MonitorRun {
  const narrow = [...c.shots].sort((x, y) => x.width - y.width)[0];
  const p = narrow?.perf;
  return {
    at: new Date().toISOString(), captureId: c.id, overall: a.overall,
    scores: Object.fromEntries(a.scores.map((s) => [s.id, s.score])),
    counts: { critical: a.counts.critical, major: a.counts.major, minor: a.counts.minor, info: a.counts.info },
    issues: a.issues.map((i) => ({ id: i.id, severity: i.severity, title: i.title, category: i.category })).slice(0, 300),
    perf: p ? { lcp: p.lcp, cls: p.cls, tbt: p.tbt } : null,
  };
}

export const nextDue = (m: Monitor): number => {
  const last = [...m.runs].reverse().find((r) => !r.error) ?? m.runs[m.runs.length - 1];
  return last ? Date.parse(last.at) + PERIOD_MS[m.every] : 0;
};
export const isDue = (m: Monitor, now = Date.now()) => !m.paused && nextDue(m) <= now;

export interface Change { kind: 'new-issue' | 'score-drop' | 'perf' | 'fixed'; severity: 'critical' | 'major' | 'minor' | 'good'; text: string }

/**
 * What changed between two runs. Thresholds: a category falling 10+ points or the page 5+ points;
 * a new critical or major problem; LCP 25% and 500 ms slower; CLS up by 0.05; TBT 200 ms more.
 * Resolved problems are listed too.
 */
export function compareRuns(prev: MonitorRun, cur: MonitorRun, labels: Record<string, string> = {}): Change[] {
  const out: Change[] = [];
  const had = new Set(prev.issues.map((i) => i.id)), has = new Set(cur.issues.map((i) => i.id));
  for (const i of cur.issues) if (!had.has(i.id) && (i.severity === 'critical' || i.severity === 'major')) out.push({ kind: 'new-issue', severity: i.severity, text: `New ${i.severity} problem: ${i.title}` });
  for (const [id, s] of Object.entries(cur.scores)) {
    const b = prev.scores[id];
    if (s !== null && b !== null && b !== undefined && b - s >= 10) out.push({ kind: 'score-drop', severity: b - s >= 25 ? 'critical' : 'major', text: `${labels[id] ?? id} fell from ${b} to ${s}` });
  }
  if (cur.overall !== null && prev.overall !== null && prev.overall - cur.overall >= 5) out.push({ kind: 'score-drop', severity: prev.overall - cur.overall >= 15 ? 'critical' : 'major', text: `Page score fell from ${prev.overall} to ${cur.overall}` });
  if (prev.perf && cur.perf) {
    const { lcp: a, cls: c, tbt: t } = prev.perf, { lcp: a2, cls: c2, tbt: t2 } = cur.perf;
    if (a > 0 && a2 - a >= 500 && a2 >= a * 1.25) out.push({ kind: 'perf', severity: a2 > 4000 ? 'critical' : 'major', text: `Largest contentful paint slower: ${(a / 1000).toFixed(1)} s → ${(a2 / 1000).toFixed(1)} s (narrowest size)` });
    if (c2 - c >= 0.05) out.push({ kind: 'perf', severity: c2 > 0.25 ? 'critical' : 'major', text: `Layout shift up: ${c.toFixed(2)} → ${c2.toFixed(2)}` });
    if (t2 - t >= 200) out.push({ kind: 'perf', severity: t2 > 600 ? 'critical' : 'minor', text: `Main thread blocked longer: ${Math.round(t)} ms → ${Math.round(t2)} ms` });
  }
  for (const i of prev.issues) if (!has.has(i.id) && (i.severity === 'critical' || i.severity === 'major')) out.push({ kind: 'fixed', severity: 'good', text: `Resolved: ${i.title}` });
  return out;
}
/** Changes that count as regressions (everything except resolved problems). */
export const regressions = (c: Change[]) => c.filter((x) => x.kind !== 'fixed');
