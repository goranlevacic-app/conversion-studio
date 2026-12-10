// Weights per project: how much each dimension counts in the overall score. Weights change the overall
// only; every dimension's own score stays the same. Dimensions that weren't evaluated are left out of the
// overall rather than counted as zero.
import { useEffect, useState } from 'react';
import { DIMENSIONS, type DimId, type DimensionScore } from './dimensions';

export type Weights = Record<DimId, number>;
const ALL = (v: number): Weights => Object.fromEntries(DIMENSIONS.map((d) => [d.id, v])) as Weights;
export interface Preset { id: string; label: string; hint: string; weights: Weights }
export const PRESETS: Preset[] = [
  { id: 'balanced', label: 'Balanced', hint: 'Every dimension counts the same', weights: ALL(1) },
  { id: 'ecommerce', label: 'E-commerce and checkout', hint: 'Conversion, trust and interaction count double', weights: { ...ALL(1), conversion: 2, trust: 2, interaction: 2, responsive: 1.5, cognitive: 1.5, system: 0.5 } },
  { id: 'saas', label: 'SaaS marketing site', hint: 'Hierarchy, conversion and navigation weigh more', weights: { ...ALL(1), hierarchy: 2, conversion: 2, navigation: 1.5, trust: 1.5, platform: 0.5 } },
  { id: 'content', label: 'Content and media', hint: 'Readability, cognitive load and navigation weigh more', weights: { ...ALL(1), usability: 2, cognitive: 2, navigation: 2, accessibility: 1.5, conversion: 0.5 } },
  { id: 'app', label: 'Web app or product UI', hint: 'Interaction, platform, accessibility and the design system weigh more', weights: { ...ALL(1), interaction: 2, platform: 2, accessibility: 1.5, system: 1.5, conversion: 0.5 } },
  { id: 'accessibility', label: 'Accessibility first', hint: 'Accessibility counts triple', weights: { ...ALL(1), accessibility: 3 } },
];
export const MAX_WEIGHT = 3;

export interface WeightSetting { preset: string; weights: Weights }
const KEY = 'conversion-studio/weights/v1';
export const WEIGHTS_EVENT = 'cs-weights-changed';
const read = (): Record<string, WeightSetting> => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const clean = (w: Partial<Record<string, unknown>>): Weights => Object.fromEntries(DIMENSIONS.map((d) => { const n = Number(w[d.id]); return [d.id, Number.isFinite(n) ? Math.max(0, Math.min(MAX_WEIGHT, Math.round(n * 2) / 2)) : 1]; })) as Weights;
export function weightsFor(projectId: string): WeightSetting {
  const s = read()[projectId];
  if (!s || typeof s !== 'object') return { preset: 'balanced', weights: ALL(1) };
  return { preset: typeof s.preset === 'string' ? s.preset : 'custom', weights: clean(s.weights ?? {}) };
}
export function setWeights(projectId: string, s: WeightSetting) {
  const all = read(); all[projectId] = { preset: s.preset, weights: clean(s.weights) };
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new Event(WEIGHTS_EVENT));
}
export function useWeights(projectId: string): WeightSetting {
  const [v, setV] = useState(() => weightsFor(projectId));
  useEffect(() => { setV(weightsFor(projectId)); const on = () => setV(weightsFor(projectId)); window.addEventListener(WEIGHTS_EVENT, on); window.addEventListener('storage', on); return () => { window.removeEventListener(WEIGHTS_EVENT, on); window.removeEventListener('storage', on); }; }, [projectId]);
  return v;
}

/** The weighted mean of evaluated dimensions; null when none was evaluated or every weight is zero. */
export function weightedOverall(dims: Pick<DimensionScore, 'id' | 'score'>[] | Partial<Record<DimId, number | null>>, w: Weights): number | null {
  const list = Array.isArray(dims) ? dims : (Object.entries(dims) as [DimId, number | null][]).map(([id, score]) => ({ id, score }));
  let sum = 0, total = 0;
  for (const d of list) { if (d.score === null || d.score === undefined) continue; const k = w[d.id] ?? 1; sum += d.score * k; total += k; }
  return total ? Math.round(sum / total) : null;
}
export const isBalanced = (w: Weights) => DIMENSIONS.every((d) => w[d.id] === 1);

/** A listed page's overall with the project's weights; pages audited before dimensions keep their stored score. */
export const refOverall = (p: { overall: number | null; dims?: Partial<Record<DimId, number | null>> }, w: Weights) => (p.dims ? weightedOverall(p.dims, w) : p.overall);
