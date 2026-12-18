// The accuracy programme: people mark audit findings as correct or wrong, and each rule gets a measured
// precision. A rule needs at least 20 labelled occurrences to have a status; with 90% precision or more
// it is "verified", below that it is "below the bar" and kept out of scores until it is fixed.
import { track } from '../lib/usage';
import { useEffect, useState } from 'react';
import { persist } from '../lib/persist';
import { setExcludedRules, ruleId } from '../audit/engine';

export type Verdict = 'correct' | 'wrong' | 'unsure';
export interface Label { rule: string; captureId: string; url: string; title: string; verdict: Verdict; reviewer: string; at: string }
export interface Missed { id: string; captureId: string; url: string; category: string; note: string; reviewer: string; at: string }

export const LABELS_KEY = 'conversion-studio/accuracy/labels/v1';
export const MISSED_KEY = 'conversion-studio/accuracy/missed/v1';
const REVIEWER_KEY = 'conversion-studio/accuracy/reviewer/v1';
export const ACCURACY_EVENT = 'cs:accuracy';
export const MIN_LABELS = 20, BAR = 0.9;

/** Rule id for an issue id (paywall-scoring issues share one rule). */
export const ruleOf = (issueId: string) => ruleId(issueId);
const read = <T>(k: string): T[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const readLabels = () => read<Label>(LABELS_KEY);
export const readMissed = () => read<Missed>(MISSED_KEY);
export const reviewer = () => localStorage.getItem(REVIEWER_KEY) || 'Reviewer 1';
export const setReviewer = (n: string) => { localStorage.setItem(REVIEWER_KEY, n.trim().slice(0, 40) || 'Reviewer 1'); changed(); };
function changed() { applyExclusions(); window.dispatchEvent(new CustomEvent(ACCURACY_EVENT)); }

export function label(l: Omit<Label, 'at' | 'reviewer' | 'verdict'> & { reviewer?: string }, verdict: Verdict | null) {
  const who = l.reviewer ?? reviewer();
  const rest = readLabels().filter((x) => !(x.rule === l.rule && x.captureId === l.captureId && x.reviewer === who));
  if (verdict) track('finding_action', { action: `label_${verdict}` });
  persist(LABELS_KEY, JSON.stringify(verdict ? [...rest, { ...l, rule: ruleOf(l.rule), verdict, reviewer: who, at: new Date().toISOString() }] : rest));
  changed();
}
export const labelOf = (rule: string, captureId: string, who = reviewer()) => readLabels().find((x) => x.rule === ruleOf(rule) && x.captureId === captureId && x.reviewer === who)?.verdict ?? null;
export function addMissed(m: Omit<Missed, 'id' | 'at' | 'reviewer'>) { persist(MISSED_KEY, JSON.stringify([...readMissed(), { ...m, id: Math.random().toString(36).slice(2, 10), reviewer: reviewer(), at: new Date().toISOString() }])); changed(); }
export function removeMissed(id: string) { persist(MISSED_KEY, JSON.stringify(readMissed().filter((m) => m.id !== id))); changed(); }

/** Wilson score interval for a proportion (95%). */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

export type RuleStatus = 'verified' | 'below' | 'unmeasured';
export interface RuleStats { rule: string; correct: number; wrong: number; unsure: number; disputed: number; n: number; precision: number | null; interval: [number, number] | null; status: RuleStatus; example: string }

/**
 * One verdict per occurrence (a rule on a capture): the reviewers' majority; a tie is "disputed" and left
 * out; "unsure" is left out of precision.
 */
export function ruleStats(labels = readLabels()): RuleStats[] {
  const occ = new Map<string, Label[]>();
  for (const l of labels) { const k = `${l.rule}|${l.captureId}`; occ.set(k, [...(occ.get(k) ?? []), l]); }
  const by = new Map<string, RuleStats>();
  for (const ls of occ.values()) {
    const r = ls[0].rule;
    const s = by.get(r) ?? { rule: r, correct: 0, wrong: 0, unsure: 0, disputed: 0, n: 0, precision: null, interval: null, status: 'unmeasured' as RuleStatus, example: ls[0].title };
    const c = ls.filter((x) => x.verdict === 'correct').length, w = ls.filter((x) => x.verdict === 'wrong').length;
    if (c > w) s.correct++; else if (w > c) s.wrong++; else if (c === 0) s.unsure++; else s.disputed++;
    by.set(r, s);
  }
  for (const s of by.values()) {
    s.n = s.correct + s.wrong;
    if (s.n) { s.precision = s.correct / s.n; s.interval = wilson(s.correct, s.n); }
    s.status = s.n < MIN_LABELS ? 'unmeasured' : s.precision! >= BAR ? 'verified' : 'below';
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.rule.localeCompare(b.rule));
}

/** Cohen's kappa between two reviewers over the occurrences both labelled (correct / wrong / unsure). */
export function kappa(a: string, b: string, labels = readLabels()): { n: number; kappa: number | null; agree: number } {
  const A = new Map(labels.filter((l) => l.reviewer === a).map((l) => [`${l.rule}|${l.captureId}`, l.verdict]));
  const pairs = labels.filter((l) => l.reviewer === b && A.has(`${l.rule}|${l.captureId}`)).map((l) => [A.get(`${l.rule}|${l.captureId}`)!, l.verdict] as const);
  const n = pairs.length;
  if (!n) return { n, kappa: null, agree: 0 };
  const cats: Verdict[] = ['correct', 'wrong', 'unsure'];
  const po = pairs.filter(([x, y]) => x === y).length / n;
  const pe = cats.reduce((s, c) => s + (pairs.filter(([x]) => x === c).length / n) * (pairs.filter(([, y]) => y === c).length / n), 0);
  return { n, agree: po, kappa: pe === 1 ? 1 : (po - pe) / (1 - pe) };
}
export const reviewers = (labels = readLabels()) => [...new Set(labels.map((l) => l.reviewer))].sort();

/** Rules measured below the bar are kept out of scores (the engine marks their findings experimental). */
export function applyExclusions() { setExcludedRules(new Set(ruleStats().filter((s) => s.status === 'below').map((s) => s.rule))); }

/** Labels from another reviewer's export, merged (theirs replace the same reviewer's older ones). */
export function importLabels(json: string): number {
  const v = JSON.parse(json) as { labels?: Label[]; missed?: Missed[] };
  if (!Array.isArray(v.labels)) throw new Error('This file has no labels.');
  const ok = v.labels.filter((l) => l && typeof l.rule === 'string' && typeof l.captureId === 'string' && ['correct', 'wrong', 'unsure'].includes(l.verdict) && typeof l.reviewer === 'string');
  const key = (l: Label) => `${l.rule}|${l.captureId}|${l.reviewer}`;
  const merged = new Map(readLabels().map((l) => [key(l), l]));
  for (const l of ok) merged.set(key(l), l);
  persist(LABELS_KEY, JSON.stringify([...merged.values()]));
  if (Array.isArray(v.missed)) { const ids = new Set(readMissed().map((m) => m.id)); persist(MISSED_KEY, JSON.stringify([...readMissed(), ...v.missed.filter((m) => m && !ids.has(m.id))])); }
  changed();
  return ok.length;
}
export const exportLabels = () => JSON.stringify({ format: 'conversion-studio-labels', version: 1, exportedAt: new Date().toISOString(), labels: readLabels(), missed: readMissed() }, null, 1);

export function useAccuracy() {
  const [n, setN] = useState(0);
  useEffect(() => { const on = () => setN((x) => x + 1); window.addEventListener(ACCURACY_EVENT, on); return () => window.removeEventListener(ACCURACY_EVENT, on); }, []);
  return n;
}

/** A rule's labelled precision once it has enough labels (MIN_LABELS), else null. */
export function precisionOf(rule: string): number | null {
  const s = ruleStats().find((x) => x.rule === rule);
  return s && s.n >= MIN_LABELS ? s.precision : null;
}
