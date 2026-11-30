// Version history per design: automatic snapshots while you work, plus named versions you save.
// Stored under conversion-studio/ so it's included in backups and cloud sync.
import type { Paywall } from '../paywall/types';
import { evaluatePaywall } from '../paywall/scoring';
import { persist } from './persist';
import { localHash } from './sync';

export const HISTORY_KEY = 'conversion-studio/history/v1';
export const AUTO_EVERY_MS = 10 * 60 * 1000; // at most one automatic snapshot per 10 minutes of changes
export const MAX_AUTO = 25, MAX_NAMED = 30;

export interface Snapshot { id: string; at: number; label: string; auto: boolean; score: number; design: Paywall }
type Store = Record<string, Snapshot[]>;

const load = (): Store => { try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}') as Store; } catch { return {}; } };
const save = (s: Store) => persist(HISTORY_KEY, JSON.stringify(s));
const sid = () => Math.random().toString(36).slice(2, 10);
const same = (a: Paywall, b: Paywall) => localHash({ x: JSON.stringify(a) }) === localHash({ x: JSON.stringify(b) });

export const listVersions = (designId: string): Snapshot[] => (load()[designId] ?? []).slice().sort((a, b) => b.at - a.at);

function add(p: Paywall, label: string, auto: boolean, now = Date.now()): Snapshot {
  const st = load();
  const snap: Snapshot = { id: sid(), at: now, label, auto, score: evaluatePaywall(p).overall, design: JSON.parse(JSON.stringify(p)) };
  let list = [...(st[p.id] ?? []), snap];
  const autos = list.filter((x) => x.auto), named = list.filter((x) => !x.auto);
  list = [...named.slice(-MAX_NAMED), ...autos.slice(-MAX_AUTO)];
  st[p.id] = list; save(st);
  return snap;
}

/** Saves a named version. */
export const saveVersion = (p: Paywall, label: string) => add(p, label.trim() || 'Saved version', false);

/** Called as you edit: keeps a snapshot when the design changed and the last one is old enough. */
export function autoSnapshot(p: Paywall, now = Date.now()): Snapshot | null {
  const list = load()[p.id] ?? [];
  const last = list.reduce<Snapshot | null>((m, x) => (!m || x.at > m.at ? x : m), null);
  if (last && same(last.design, p)) return null;
  if (last && now - last.at < AUTO_EVERY_MS) return null;
  return add(p, list.length ? 'Autosave' : 'First saved state', true, now);
}

export function deleteVersion(designId: string, snapId: string) { const st = load(); st[designId] = (st[designId] ?? []).filter((x) => x.id !== snapId); save(st); }
export function forgetDesign(designId: string) { const st = load(); if (st[designId]) { delete st[designId]; save(st); } }

/** Which parts of a design differ between two versions, in the editor's words. */
const AREAS: [string, (p: Paywall) => unknown][] = [
  ['Name', (p) => p.name], ['Experience', (p) => [p.kind, p.platform, p.market]], ['Plans', (p) => p.plans], ['Pricing', (p) => [p.pricing, p.regions]],
  ['Copy', (p) => p.copy], ['Comparison table', (p) => p.features], ['Trust', (p) => p.trust], ['Checkout', (p) => p.checkout],
  ['Style', (p) => p.style], ['Main button', (p) => p.cta], ['Audience', (p) => [p.segments, p.activeSegment]], ['Strategy', (p) => p.strategy], ['Live results', (p) => p.measured],
];
export function changedAreas(a: Paywall, b: Paywall): string[] {
  return AREAS.filter(([, f]) => JSON.stringify(f(a)) !== JSON.stringify(f(b))).map(([n]) => n);
}
