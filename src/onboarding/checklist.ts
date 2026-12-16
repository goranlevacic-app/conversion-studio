// First-run checklist. Each step ticks itself from what the person actually did, read from the app's own
// stores, never from clicks on the checklist: a page or design in a project, a finding opened, a decision
// recorded, a test planned or analytics connected. Work in the sample project counts as practice ("in the
// sample"), not as done on your own page. Things the sample created by itself never count.
import { readIndex, INDEX_KEY, AUDIT_INDEX_EVENT } from '../audit/pages';
import { readDecisions, readExperiments, readDatasets, LEDGER_EVENT } from '../decisions/store';
import { listProjects, projectOf, PROJECT_EVENT } from '../project/store';
import { useEffect, useState } from 'react';

export const ONBOARDING_KEY = 'conversion-studio/onboarding/v1';
export const ONBOARDING_EVENT = 'cs:onboarding';

export type StepId = 'open' | 'finding' | 'decision' | 'test';
export type Path = 'figma' | 'live' | 'sample';
/** Where a step was done: in one of your own projects, only in the sample, or not yet. */
export type Done = 'own' | 'sample' | null;

export interface OnboardingState {
  /** The answer to "What do you want to check first?" */
  path?: Path;
  /** The first question was answered (or skipped): the checklist shows from then on. */
  started?: boolean;
  /** The checklist was closed. Help opens it again. */
  dismissed?: boolean;
  /** Projects in which a finding was opened and read. */
  read?: string[];
  /** One-time explanations already shown. */
  seen?: string[];
}

export interface Facts {
  pages: { projectId?: string }[];
  decisions: { projectId?: string; seed?: boolean }[];
  experiments: { projectId?: string; seed?: boolean }[];
  datasets: { projectId?: string }[];
  read: string[];
  /** Ids of sample projects. */
  sample: Set<string>;
}

export const STEPS: { id: StepId; title: string; how: string }[] = [
  { id: 'open', title: 'Open a page or design', how: 'Capture a live page or import Figma frames in Page audits.' },
  { id: 'finding', title: 'Read a finding', how: 'Open any finding to see why it matters, the evidence and how to fix it.' },
  { id: 'decision', title: 'Record a decision', how: 'On a finding, choose Make a decision and write what you’ll do. Mark it Accepted to plan a test for it.' },
  { id: 'test', title: 'Plan or connect a test', how: 'In Decisions, choose Plan an experiment on an accepted decision, or bring in your analytics under Data.' },
];

const where = (items: { projectId?: string }[], sample: Set<string>): Done => {
  let inSample = false;
  for (const x of items) { if (!sample.has(projectOf(x))) return 'own'; inSample = true; }
  return inSample ? 'sample' : null;
};

/** Pure: what's done, and where. */
export function progress(f: Facts): Record<StepId, Done> {
  return {
    open: where(f.pages, f.sample),
    finding: where(f.read.map((projectId) => ({ projectId })), f.sample),
    decision: where(f.decisions.filter((d) => !d.seed), f.sample),
    test: where([...f.experiments.filter((e) => !e.seed), ...f.datasets], f.sample),
  };
}

/** The first step not yet done on your own work; null when all four are. */
export const nextStep = (p: Record<StepId, Done>): StepId | null => STEPS.find((s) => p[s.id] !== 'own')?.id ?? null;
export const countOwn = (p: Record<StepId, Done>) => STEPS.filter((s) => p[s.id] === 'own').length;

// ------------------------------------------------------------------ storage

export function readOnboarding(): OnboardingState {
  try { const v = JSON.parse(localStorage.getItem(ONBOARDING_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function writeOnboarding(patch: Partial<OnboardingState>) {
  const next = { ...readOnboarding(), ...patch };
  try { localStorage.setItem(ONBOARDING_KEY, JSON.stringify(next)); } catch { /* private mode: progress isn't kept */ }
  window.dispatchEvent(new CustomEvent(ONBOARDING_EVENT));
  return next;
}
/** A finding was opened in this project. */
export function markFindingRead(projectId: string) {
  const s = readOnboarding();
  if (!(s.read ?? []).includes(projectId)) writeOnboarding({ read: [...(s.read ?? []), projectId].slice(-50) });
}
/** One-time explanations: true the first time for this id, false afterwards. */
export const seen = (id: string) => (readOnboarding().seen ?? []).includes(id);
export function markSeen(id: string) { const s = readOnboarding(); if (!(s.seen ?? []).includes(id)) writeOnboarding({ seen: [...(s.seen ?? []), id] }); }

export function readFacts(): Facts {
  return {
    pages: readIndex(), decisions: readDecisions(), experiments: readExperiments(), datasets: readDatasets(),
    read: readOnboarding().read ?? [],
    sample: new Set(listProjects().filter((p) => p.sample).map((p) => p.id)),
  };
}

/** Live progress: follows the stores, so steps tick as soon as the work is saved. */
export function useOnboarding() {
  const [v, setV] = useState(() => ({ state: readOnboarding(), progress: progress(readFacts()) }));
  useEffect(() => {
    const up = () => setV({ state: readOnboarding(), progress: progress(readFacts()) });
    const st = (e: StorageEvent) => { if (!e.key || e.key === ONBOARDING_KEY || e.key === INDEX_KEY) up(); };
    const evs = [ONBOARDING_EVENT, LEDGER_EVENT, PROJECT_EVENT, AUDIT_INDEX_EVENT];
    evs.forEach((e) => window.addEventListener(e, up));
    window.addEventListener('storage', st);
    return () => { evs.forEach((e) => window.removeEventListener(e, up)); window.removeEventListener('storage', st); };
  }, []);
  return v;
}
