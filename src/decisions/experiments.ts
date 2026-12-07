// Experiment planning on top of engine/stats.ts (two-proportion z-test, Bonferroni for >2 arms).
import { sampleSize, verdict, compare, type PlanInput, type ArmResult, type Comparison, type Verdict } from '../engine/stats';
import type { ExperimentDesign } from './store';

export const MAX_DAYS = 56;
export const MIN_DAYS = 7;

export interface PlanAdvice { perVariant: number; total: number; days: number; notes: { tone: 'ok' | 'warn' | 'bad'; text: string }[]; detectableIn28: number | null }

/** The smallest relative lift detectable within `days` (bisection on sampleSize), or null if none under +500%. */
export function detectableLift(p: PlanInput, days: number): number | null {
  const fits = (mde: number) => sampleSize({ ...p, mde }).days <= days;
  // The largest possible relative change is limited by the rate reaching 100%.
  const top = Math.min(5, (1 / Math.max(p.baseline, 1e-6) - 1) * 0.999);
  if (!(top > 0) || !fits(top)) return null;
  let lo = 0.001, hi = top;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
  return Math.ceil(hi * 1000) / 1000;
}

export function advise(p: PlanInput, design: ExperimentDesign): PlanAdvice {
  const s = sampleSize(p);
  const notes: PlanAdvice['notes'] = [];
  const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
  if (!Number.isFinite(s.perVariant)) {
    notes.push({ tone: 'bad', text: 'Enter a baseline rate between 0% and 100% and an expected change other than 0.' });
    return { ...s, notes, detectableIn28: null };
  }
  if (p.baseline * (1 + p.mde) >= 1) notes.push({ tone: 'bad', text: 'The expected rate would exceed 100%. Lower the expected change.' });
  if (design === 'before-after') notes.push({ tone: 'warn', text: 'A before/after comparison can’t prove the change caused a difference: seasons, campaigns and other releases change too. Use it to look for large effects; it won’t validate a decision.' });
  if (s.days > MAX_DAYS) notes.push({ tone: 'bad', text: `About ${s.days.toLocaleString()} days at this traffic. Tests running longer than ${MAX_DAYS / 7} weeks are exposed to cookie loss, seasonality and other releases. Test a bolder change, include more of the traffic, test on a busier page, or try the design with people first (Paywall & Checkout → Test).` });
  else if (s.days < MIN_DAYS) notes.push({ tone: 'warn', text: `The sample is reached in ${s.days} day${s.days === 1 ? '' : 's'}, but run at least ${MIN_DAYS} full days so weekdays and weekends are both included (common practice).` });
  else notes.push({ tone: 'ok', text: `About ${s.days} days at ${Math.round(p.dailyTraffic * p.allocation).toLocaleString()} visitors a day in the test. Decide the end date now and don’t stop early when it looks good: checking repeatedly inflates false positives.` });
  if (p.variants > 2) notes.push({ tone: 'warn', text: `${p.variants - 1} comparisons against control: the significance level is split between them (α ${p.alpha} → ${s.alphaAdj.toFixed(3)}), which needs more visitors.` });
  const detectableIn28 = detectableLift(p, 28);
  if (detectableIn28 !== null && s.days > 28) notes.push({ tone: 'warn', text: `In 4 weeks this traffic can detect a change of about ${pct(detectableIn28)} or more (relative).` });
  if (detectableIn28 === null) notes.push({ tone: 'bad', text: 'Even a very large change couldn’t be detected in 4 weeks at this traffic. A moderated test with a handful of people will tell you more.' });
  return { ...s, notes, detectableIn28 };
}

/**
 * Reads results. A/B tests use the guarded verdict (sample size reached, no sample-ratio mismatch,
 * Bonferroni). Before/after periods are not expected to be the same size, so the split check is
 * skipped, and a difference is reported as a difference, never as proof.
 */
export function evaluate(design: ExperimentDesign, arms: ArmResult[], alpha: number, perVariant: number): { verdict: Verdict; comparisons: Comparison[] } {
  if (design === 'ab') return verdict(arms, alpha, perVariant);
  const [before, after] = arms;
  if (!before?.visitors || !after?.visitors) return { verdict: { status: 'no-data', message: 'Enter visitors and conversions for both periods.' }, comparisons: [] };
  if (arms.some((x) => x.conversions > x.visitors || x.conversions < 0)) return { verdict: { status: 'invalid', message: 'Conversions cannot exceed visitors.' }, comparisons: [] };
  const c = compare(before, after, alpha);
  if (before.visitors < perVariant || after.visitors < perVariant) return { verdict: { status: 'underpowered', message: `Not enough data yet: each period needs ≥${perVariant.toLocaleString()} visitors.` }, comparisons: [c] };
  if (!c.significant) return { verdict: { status: 'inconclusive', message: `No statistically significant difference between the periods at α=${alpha}.` }, comparisons: [c] };
  return { verdict: { status: c.diff > 0 ? 'winner' : 'loser', message: `The after period converted ${c.diff > 0 ? 'better' : 'worse'}: ${(c.lift * 100).toFixed(1)}% relative (p=${c.p.toFixed(4)}). This shows a difference, not that the change caused it.` }, comparisons: [c] };
}
