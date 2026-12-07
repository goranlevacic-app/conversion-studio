// Scenario explorer: change an assumption (who visits, on which devices, how much traffic, how sure a
// finding must be, the smallest change worth testing) and see how the backlog and its testability change.
// Assumptions are the person's; nothing here is measured unless it comes from imported data.
import { priorityOf, CONFIDENCE, type Finding } from '../evidence/finding';
import { reachOfUrls } from './data';
import { sampleSize } from '../engine/stats';
import { presetOf } from '../live/capture';
import type { Dataset } from './store';

export type DeviceClass = 'phone' | 'tablet' | 'desktop';
export interface Scenario {
  name: string;
  /** Share of visitors per device class; null = no assumption (every finding counts fully). */
  devices: Record<DeviceClass, number> | null;
  /** Multiplies the imported traffic (e.g. 2 = a campaign doubles visits). */
  traffic: number;
  /** Findings below this confidence factor are left out. */
  minConfidence: number;
  /** Relative change a test should be able to detect. */
  mde: number;
  /** Conversion rate to plan with when the data has none. */
  fallbackRate: number;
}
export const BASELINE: Scenario = { name: 'As measured', devices: null, traffic: 1, minConfidence: 0, mde: 0.1, fallbackRate: 0.03 };
export const PRESETS: Scenario[] = [
  BASELINE,
  { ...BASELINE, name: 'Mostly phones', devices: { phone: 0.7, tablet: 0.08, desktop: 0.22 } },
  { ...BASELINE, name: 'Desktop-heavy (B2B)', devices: { phone: 0.2, tablet: 0.05, desktop: 0.75 } },
  { ...BASELINE, name: 'Campaign: twice the traffic', traffic: 2 },
  { ...BASELINE, name: 'Measured evidence only', minConfidence: 0.85 },
];

export const classOf = (device: string): DeviceClass => {
  const g = presetOf(device)?.group;
  if (g) return g === 'mobile' ? 'phone' : g === 'tablet' ? 'tablet' : 'desktop';
  const w = Number(/^custom-(\d+)x/.exec(device)?.[1] ?? 1440);
  return w < 600 ? 'phone' : w < 1024 ? 'tablet' : 'desktop';
};

/** The share of visitors a finding affects under the scenario's device mix (1 when it's the whole page). */
export function deviceWeight(f: Finding, s: Scenario): number {
  if (!s.devices || !f.devices?.length) return 1;
  const classes = new Set(f.devices.map(classOf));
  return [...classes].reduce((n, c) => n + s.devices![c], 0);
}

export interface Row { finding: Finding; score: number; weight: number; sessionsPerDay: number | null; testDays: number | null; formula: string }

export function rank(findings: Finding[], sets: Dataset[], s: Scenario): Row[] {
  return findings
    .filter((f) => CONFIDENCE[f.evidence].factor >= s.minConfidence && f.severity !== 'info')
    .map((f) => {
      const p = priorityOf(f), w = deviceWeight(f, s), reach = reachOfUrls(f.urls ?? [], sets);
      const set = reach ? sets.find((d) => d.name === reach.dataset) : null;
      const share = reach ? reach.share : 1;
      const score = Math.round(p.points * w * share * 100) / 100;
      const perDay = reach && set?.days ? (reach.sessions / set.days) * s.traffic * w : null;
      const rate = reach?.rate && reach.rate > 0 ? reach.rate : s.fallbackRate;
      const plan = perDay ? sampleSize({ baseline: rate, mde: s.mde, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: perDay, allocation: 1 }) : null;
      const formula = `${p.points} priority × ${(w * 100).toFixed(0)}% of visitors on the affected devices${reach ? ` × ${(share * 100).toFixed(1)}% of sessions` : ''} = ${score}`;
      return { finding: f, score, weight: w, sessionsPerDay: perDay, testDays: plan && Number.isFinite(plan.days) ? Math.max(7, plan.days) : null, formula };
    })
    .sort((a, b) => b.score - a.score || a.finding.title.localeCompare(b.finding.title));
}

export interface Move { key: string; from: number | null; to: number | null }
/** How each item's position changed between two rankings (1-based; null = not in that ranking). */
export function moves(base: Row[], next: Row[]): Map<string, Move> {
  const a = new Map(base.map((r, i) => [r.finding.key, i + 1])), b = new Map(next.map((r, i) => [r.finding.key, i + 1]));
  const out = new Map<string, Move>();
  for (const k of new Set([...a.keys(), ...b.keys()])) out.set(k, { key: k, from: a.get(k) ?? null, to: b.get(k) ?? null });
  return out;
}
