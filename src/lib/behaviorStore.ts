// Local, private persistence for behavioural data. Kept outside the undo history so that
// recorded participant sessions can never be "undone" or silently overwritten.
import { useEffect, useState } from 'react';
import type { Session, Study } from '../behavior/types';
import type { Factors, DimWeights } from '../behavior/factors';
import { DEFAULT_DIM_WEIGHTS } from '../behavior/factors';
import { purgeExpired } from '../behavior/study';
import type { Calibration } from '../behavior/principles';

export interface BehaviorData {
  studies: Study[];
  activeStudyId: string | null;
  sessions: Session[];
  overrides: Record<string, Factors>; // per variant id
  weights: DimWeights;
}

export interface LearnData {
  calibration: Calibration | null;
  fitts: { id: number; w: number; d: number; mt: number; miss: boolean }[];
  hick: { n: number; rt: number; ok: boolean }[];
  wording: { cond: 'vague' | 'specific'; rt: number; ok: boolean }[];
  hierarchy: { cond: 'flat' | 'clear'; rt: number }[];
  trust: { cond: 'plain' | 'signals'; rating: number }[];
  steps: { cond: 'one' | 'three'; ms: number }[];
}

const key = (projectId: string) => `cta-lab/behavior/v1/${projectId}`;
const LEARN_KEY = 'cta-lab/learn/v1';

const empty = (): BehaviorData => ({ studies: [], activeStudyId: null, sessions: [], overrides: {}, weights: { ...DEFAULT_DIM_WEIGHTS } });
export const emptyLearn = (): LearnData => ({ calibration: null, fitts: [], hick: [], wording: [], hierarchy: [], trust: [], steps: [] });

function read<T>(k: string, fb: T): T {
  try { const r = localStorage.getItem(k); return r ? { ...fb, ...JSON.parse(r) } : fb; } catch { return fb; }
}
function write(k: string, v: unknown): boolean {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}

export function useBehavior(projectId: string): [BehaviorData, (fn: (d: BehaviorData) => BehaviorData) => void, boolean] {
  const load = () => { const d = read(key(projectId), empty()); return { ...d, sessions: purgeExpired(d.sessions, d.studies) }; };
  const [data, setData] = useState<BehaviorData>(load);
  const [saveOk, setSaveOk] = useState(true);
  useEffect(() => { setData(load()); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSaveOk(write(key(projectId), data)); }, [data, projectId]);
  return [data, (fn) => setData((d) => fn(d)), saveOk];
}

export function useLearn(): [LearnData, (fn: (d: LearnData) => LearnData) => void] {
  const [d, set] = useState<LearnData>(() => read(LEARN_KEY, emptyLearn()));
  useEffect(() => { write(LEARN_KEY, d); }, [d]);
  return [d, (fn) => set((x) => fn(x))];
}

export const readCalibration = (): Calibration | null => read(LEARN_KEY, emptyLearn()).calibration;

/** Non-reactive read used by exports. */
export function loadBehaviorData(projectId: string): BehaviorData {
  const d = read(key(projectId), empty());
  return { ...d, sessions: purgeExpired(d.sessions, d.studies) };
}
