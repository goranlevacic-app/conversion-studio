// Descriptive & inferential statistics for behavioural data.
// Task times are right-skewed: for n < 25 we report the geometric mean (log-scale CI),
// for n >= 25 the median with a bootstrap CI (Sauro, MeasuringU "Average Task Times").

import { normCdf, normInv } from '../engine/stats';

export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : NaN);
export function sd(a: number[]) {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1));
}
export function quantile(a: number[], q: number) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (a: number[]) => quantile(a, 0.5);

/** Student t quantile (Cornish–Fisher expansion; accurate to ~1e-3 for df >= 3). */
export function tInv(p: number, df: number) {
  const z = normInv(p);
  if (!isFinite(df) || df > 1e6) return z;
  const z3 = z ** 3, z5 = z ** 5, z7 = z ** 7, z9 = z ** 9;
  return z + (z3 + z) / (4 * df) + (5 * z5 + 16 * z3 + 3 * z) / (96 * df ** 2) + (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * df ** 3) + (79 * z9 + 776 * z7 + 1482 * z5 - 1920 * z3 - 945 * z) / (92160 * df ** 4);
}

export interface CI { est: number; lo: number; hi: number; n: number; method: string }

export function meanCI(a: number[], level = 0.95): CI {
  const n = a.length;
  if (n < 2) return { est: n ? a[0] : NaN, lo: NaN, hi: NaN, n, method: 'mean' };
  const m = mean(a), se = sd(a) / Math.sqrt(n), t = tInv(1 - (1 - level) / 2, n - 1);
  return { est: m, lo: m - t * se, hi: m + t * se, n, method: 'mean ± t·SE' };
}

export function geoMeanCI(a: number[], level = 0.95): CI {
  const pos = a.filter((x) => x > 0);
  const n = pos.length;
  if (!n) return { est: NaN, lo: NaN, hi: NaN, n: 0, method: 'geometric mean' };
  const logs = pos.map(Math.log);
  const c = meanCI(logs, level);
  return { est: Math.exp(c.est), lo: Math.exp(c.lo), hi: Math.exp(c.hi), n, method: 'geometric mean (log-t CI)' };
}

/** Deterministic PRNG so bootstrap CIs don't jitter between renders. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function medianCI(a: number[], level = 0.95, reps = 2000): CI {
  const n = a.length;
  if (n < 2) return { est: n ? a[0] : NaN, lo: NaN, hi: NaN, n, method: 'median' };
  const rnd = mulberry32(n * 7919 + Math.round(sum(a)));
  const meds: number[] = [];
  for (let r = 0; r < reps; r++) {
    const s: number[] = [];
    for (let i = 0; i < n; i++) s.push(a[Math.floor(rnd() * n)]);
    meds.push(median(s));
  }
  return { est: median(a), lo: quantile(meds, (1 - level) / 2), hi: quantile(meds, 1 - (1 - level) / 2), n, method: 'median (bootstrap CI)' };
}

/** Central tendency for task times, chosen by sample size. */
export function timeSummary(a: number[]): CI {
  return a.length < 25 ? geoMeanCI(a) : medianCI(a);
}

/** Wilson score interval for a proportion. */
export function wilson(k: number, n: number, level = 0.95): CI {
  if (!n) return { est: NaN, lo: NaN, hi: NaN, n, method: 'Wilson' };
  const z = normInv(1 - (1 - level) / 2), p = k / n;
  const den = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / den;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { est: p, lo: Math.max(0, c - h), hi: Math.min(1, c + h), n, method: 'Wilson' };
}

/** Mann–Whitney U (two-sided, normal approximation with tie correction). */
export function mannWhitney(a: number[], b: number[]): { U: number; z: number; p: number; effect: number } {
  const n1 = a.length, n2 = b.length;
  if (!n1 || !n2) return { U: NaN, z: NaN, p: NaN, effect: NaN };
  const all = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const ranks = new Array(all.length);
  let tie = 0;
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].v === all[i].v) j++;
    const r = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) ranks[k] = r;
    const t = j - i + 1; tie += t ** 3 - t;
    i = j + 1;
  }
  const r1 = sum(all.map((x, i) => (x.g === 0 ? ranks[i] : 0)));
  const U1 = r1 - (n1 * (n1 + 1)) / 2;
  const U = Math.min(U1, n1 * n2 - U1);
  const N = n1 + n2;
  const sigma = Math.sqrt(((n1 * n2) / 12) * (N + 1 - tie / (N * (N - 1))));
  const z = sigma > 0 ? (U1 - (n1 * n2) / 2) / sigma : 0;
  const p = sigma > 0 ? 2 * (1 - normCdf(Math.abs(z))) : 1;
  return { U, z, p, effect: U1 / (n1 * n2) }; // effect = P(A > B), common-language effect size
}

const lf = (() => { const c: number[] = [0]; return (n: number) => { for (let i = c.length; i <= n; i++) c[i] = c[i - 1] + Math.log(i); return c[n]; }; })();

/** Fisher's exact test (two-sided) for a 2×2 table [[a,b],[c,d]]. */
export function fisherExact(a: number, b: number, c: number, d: number): number {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const pOf = (x: number) => Math.exp(lf(r1) + lf(r2) + lf(c1) + lf(n - c1) - lf(n) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(r2 - c1 + x));
  const p0 = pOf(a);
  let p = 0;
  for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) { const px = pOf(x); if (px <= p0 * (1 + 1e-7)) p += px; }
  return Math.min(1, p);
}

export const fmtMs = (ms: number) => (!isFinite(ms) ? '—' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
export const fmtPct = (p: number) => (!isFinite(p) ? '—' : `${(p * 100).toFixed(0)}%`);
