// Experiment statistics: two-proportion sample size, z-test, CI, SRM check.
// All maths is standard frequentist A/B testing; cross-check with evanmiller.org.

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Inverse normal CDF (Acklam's algorithm). */
export function normInv(p: number): number {
  if (p <= 0 || p >= 1) throw new Error('p must be in (0,1)');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q: number, r: number;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export interface PlanInput {
  baseline: number; // e.g. 0.05
  mde: number; // relative lift, e.g. 0.10 = +10%
  alpha: number; // 0.05
  power: number; // 0.8
  variants: number; // incl. control
  dailyTraffic: number; // eligible visitors / day
  allocation: number; // share of traffic in the experiment, 0-1
}

/** Per-variant sample size for a two-sided two-proportion z-test. Bonferroni-corrected for >2 variants. */
export function sampleSize(p: PlanInput): { perVariant: number; total: number; days: number; alphaAdj: number } {
  const p1 = p.baseline;
  const p2 = p1 * (1 + p.mde);
  const comparisons = Math.max(1, p.variants - 1);
  const alphaAdj = p.alpha / comparisons;
  if (p1 <= 0 || p1 >= 1 || p2 <= 0 || p2 >= 1 || p.mde === 0) return { perVariant: Infinity, total: Infinity, days: Infinity, alphaAdj };
  const za = normInv(1 - alphaAdj / 2);
  const zb = normInv(p.power);
  const pbar = (p1 + p2) / 2;
  const n = Math.pow(za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / Math.pow(p2 - p1, 2);
  const perVariant = Math.ceil(n);
  const total = perVariant * p.variants;
  const perDay = p.dailyTraffic * p.allocation;
  const days = perDay > 0 ? Math.ceil(total / perDay) : Infinity;
  return { perVariant, total, days, alphaAdj };
}

export interface ArmResult { name: string; visitors: number; conversions: number }

export interface Comparison {
  name: string; rateA: number; rateB: number; lift: number; diff: number; z: number; p: number;
  ciLow: number; ciHigh: number; significant: boolean;
}

export function compare(control: ArmResult, variant: ArmResult, alpha: number): Comparison {
  const ra = control.conversions / control.visitors;
  const rb = variant.conversions / variant.visitors;
  const pooled = (control.conversions + variant.conversions) / (control.visitors + variant.visitors);
  const se0 = Math.sqrt(pooled * (1 - pooled) * (1 / control.visitors + 1 / variant.visitors));
  const z = se0 > 0 ? (rb - ra) / se0 : 0;
  const p = 2 * (1 - normCdf(Math.abs(z)));
  const se = Math.sqrt((ra * (1 - ra)) / control.visitors + (rb * (1 - rb)) / variant.visitors);
  const zc = normInv(1 - alpha / 2);
  return { name: variant.name, rateA: ra, rateB: rb, lift: ra > 0 ? (rb - ra) / ra : 0, diff: rb - ra, z, p, ciLow: rb - ra - zc * se, ciHigh: rb - ra + zc * se, significant: p < alpha };
}

/** Sample-ratio mismatch: chi-square goodness of fit against planned allocation (equal split). */
export function srm(arms: ArmResult[]): { chi2: number; p: number; mismatch: boolean } {
  const total = arms.reduce((s, a) => s + a.visitors, 0);
  const exp = total / arms.length;
  const chi2 = arms.reduce((s, a) => s + Math.pow(a.visitors - exp, 2) / exp, 0);
  const df = arms.length - 1;
  // Wilson–Hilferty approximation for chi-square upper tail
  const zv = (Math.pow(chi2 / df, 1 / 3) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  const p = 1 - normCdf(zv);
  return { chi2, p, mismatch: p < 0.001 };
}

export type Verdict = { status: 'no-data' | 'invalid' | 'srm' | 'underpowered' | 'inconclusive' | 'winner' | 'loser'; message: string };

/**
 * Guarded decision. A winner is only declared when the result is significant at the
 * (corrected) alpha AND each arm reached the planned sample size AND there is no SRM.
 */
export function verdict(arms: ArmResult[], alpha: number, plannedPerVariant: number): { verdict: Verdict; comparisons: Comparison[] } {
  if (arms.length < 2 || arms.some((a) => !a.visitors)) return { verdict: { status: 'no-data', message: 'Enter visitors and conversions for at least two arms.' }, comparisons: [] };
  if (arms.some((a) => a.conversions > a.visitors || a.conversions < 0)) return { verdict: { status: 'invalid', message: 'Conversions cannot exceed visitors.' }, comparisons: [] };
  const alphaAdj = alpha / Math.max(1, arms.length - 1);
  const comparisons = arms.slice(1).map((v) => compare(arms[0], v, alphaAdj));
  const s = srm(arms);
  if (s.mismatch) return { verdict: { status: 'srm', message: `Sample ratio mismatch (χ²=${s.chi2.toFixed(1)}, p<0.001). Traffic split is broken; results are not trustworthy.` }, comparisons };
  const underpowered = arms.some((a) => a.visitors < plannedPerVariant);
  const sig = comparisons.filter((c) => c.significant);
  if (underpowered) return { verdict: { status: 'underpowered', message: `Not enough data yet: each arm needs ≥${plannedPerVariant.toLocaleString()} visitors. Don’t stop early; peeking inflates false positives.` }, comparisons };
  if (!sig.length) return { verdict: { status: 'inconclusive', message: `No statistically significant difference at α=${alphaAdj.toFixed(3)}. Treat the variants as equivalent for this metric.` }, comparisons };
  const best = sig.sort((a, b) => b.diff - a.diff)[0];
  if (best.diff > 0) return { verdict: { status: 'winner', message: `${best.name} beats control: ${(best.lift * 100).toFixed(1)}% relative lift (p=${best.p.toFixed(4)}). Check guardrail metrics before shipping.` }, comparisons };
  return { verdict: { status: 'loser', message: `${best.name} performs significantly worse than control (p=${best.p.toFixed(4)}).` }, comparisons };
}

export function parseResultsCSV(text: string): ArmResult[] {
  return text.trim().split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((x) => x.trim()))
    .filter((r) => r.length >= 3 && !isNaN(Number(r[1])))
    .map((r) => ({ name: r[0], visitors: Number(r[1]), conversions: Number(r[2]) }));
}
