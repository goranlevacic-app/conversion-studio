// Saved flows (local storage) and the screen facts a flow analysis needs.
import type { Flow } from './model';
import type { Capture } from '../live/capture';
import type { PageFacts } from '../live/facts';

export const FLOWS_KEY = 'conversion-studio/flows/v1';
export const readFlows = (): Flow[] => { try { const v = JSON.parse(localStorage.getItem(FLOWS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((f) => f && typeof f.id === 'string' && Array.isArray(f.nodes)).slice(0, 60) : []; } catch { return []; } };
export function flowFacts(flow: Flow, caps: Map<string, Capture>) {
  const m = new Map<string, { facts: PageFacts; fold: number }>();
  for (const n of flow.nodes) { const c = n.captureId ? caps.get(n.captureId) : undefined; const s = c?.shots.find((x) => x.device === n.device) ?? c?.shots[0]; if (s) m.set(n.id, { facts: s.facts, fold: s.height }); }
  return m;
}
