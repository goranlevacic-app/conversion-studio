// Local, private persistence. Nothing leaves the browser; no analytics or personal data.
import type { CTAConfig, Weights } from '../engine/types';
import type { ExperimentPlan } from '../engine/export';
import type { ArmResult } from '../engine/stats';
import type { Preset } from '../engine/presets';
import { DEFAULT_WEIGHTS, defaultCTA, uid } from '../engine/defaults';
import { persist } from './persist';

export interface Project {
  /** The workspace project (see project/store.ts) this CTA project belongs to. */
  projectId?: string;
  id: string;
  name: string;
  variants: CTAConfig[];
  activeId: string;
  weights: Weights;
  plan: ExperimentPlan;
  results: ArmResult[];
  updatedAt: number;
}

const KEY = 'cta-lab/projects/v1';
const PRESET_KEY = 'cta-lab/presets/v1';
const ACTIVE_KEY = 'cta-lab/active/v1';

export const defaultPlan = (): ExperimentPlan => ({
  hypothesis: '', primaryMetric: 'CTA click-through → completed conversion', secondaryMetrics: 'Time to convert; scroll depth',
  guardrails: 'Bounce rate; refund/cancellation rate; support contacts', audience: 'All new visitors (anonymous)',
  baseline: 0.04, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 5000, allocation: 1,
});

export function newProject(name = 'Untitled project'): Project {
  const v = defaultCTA();
  return { id: uid(), name, variants: [v], activeId: v.id, weights: { ...DEFAULT_WEIGHTS }, plan: defaultPlan(), results: [], updatedAt: Date.now() };
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  return persist(key, JSON.stringify(v));
}

export const loadProjects = (): Project[] => read<Project[]>(KEY, []);
export const saveProjects = (p: Project[]) => write(KEY, p);
export const loadActiveId = () => read<string | null>(ACTIVE_KEY, null);
export const saveActiveId = (id: string) => write(ACTIVE_KEY, id);
export const loadPresets = (): Preset[] => read<Preset[]>(PRESET_KEY, []);
export const savePresets = (p: Preset[]) => write(PRESET_KEY, p);

export function validateProject(x: any): x is Project {
  return x && typeof x === 'object' && Array.isArray(x.variants) && x.variants.length > 0 && x.variants.every((v: any) => v.visual && v.copy && v.context && v.trigger && v.interaction);
}
