// The decision ledger, experiments and imported analytics data. All local to this browser, all
// scoped to a project. Decisions keep a snapshot of the findings they were based on, so the record
// still makes sense after pages are re-audited or removed.
import { track } from '../lib/usage';
import { useEffect, useState } from 'react';
import { persist } from '../lib/persist';
import { activeProjectId, inProject, listProjects, PROJECT_EVENT } from '../project/store';
import type { Finding } from '../evidence/finding';
import type { ArmResult, PlanInput, Verdict } from '../engine/stats';

export const DECISIONS_KEY = 'conversion-studio/decisions/v1';
export const EXPERIMENTS_KEY = 'conversion-studio/experiments/v1';
export const DATASETS_KEY = 'conversion-studio/datasets/v1';
export const LEDGER_EVENT = 'cs:ledger';

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- decisions

export type DecisionStatus = 'proposed' | 'accepted' | 'shipped' | 'validated' | 'refuted' | 'dropped';
export const STATUS: Record<DecisionStatus, { label: string; help: string; tone: string }> = {
  proposed: { label: 'Proposed', help: 'Suggested, not agreed yet.', tone: 'bg-muted text-foreground' },
  accepted: { label: 'Accepted', help: 'Agreed; waiting to be built or tested.', tone: 'bg-info-100 text-info-text' },
  shipped: { label: 'Shipped', help: 'Live. Its effect is not known until an experiment or data shows it.', tone: 'bg-violet-100 text-violet-900' },
  validated: { label: 'Validated', help: 'An A/B test showed a significant improvement at the planned sample size.', tone: 'bg-success-100 text-success-text' },
  refuted: { label: 'Refuted', help: 'An A/B test showed it performed significantly worse.', tone: 'bg-danger-100 text-destructive-text' },
  dropped: { label: 'Dropped', help: 'Decided against, with a reason.', tone: 'bg-muted text-subtle-foreground' },
};
/** Moves a person can make by hand. Validated and refuted come only from an experiment's result. */
export const MANUAL_NEXT: Record<DecisionStatus, DecisionStatus[]> = {
  proposed: ['accepted', 'dropped'],
  accepted: ['shipped', 'dropped', 'proposed'],
  shipped: ['dropped', 'accepted'],
  validated: [],
  refuted: ['dropped'],
  dropped: ['proposed'],
};

export interface DecisionRecord {
  id: string; projectId?: string;
  title: string;
  /** Why: the team's reasoning in their own words. */
  rationale: string;
  findings: Finding[];
  status: DecisionStatus;
  history: { at: string; status: DecisionStatus; note?: string }[];
  experimentId?: string;
  /** Made by the sample project, not by a person: never counted as progress or evidence. */
  seed?: boolean;
  createdAt: string; updatedAt: string;
}

// ---------------------------------------------------------------- experiments

export type ExperimentDesign = 'ab' | 'before-after';
export interface ExperimentRecord {
  id: string; projectId?: string;
  name: string;
  decisionId?: string;
  hypothesis: { change: string; audience: string; metric: string; expected: string };
  design: ExperimentDesign;
  plan: PlanInput;
  /** Control first. For before/after: the "before" period, then "after". */
  arms: ArmResult[];
  status: 'draft' | 'running' | 'done';
  /** Set when results are concluded. */
  outcome?: Verdict['status'];
  /** Where the before/after numbers came from, when filled from PostHog. */
  measured?: { source: 'posthog' | 'posthog-sample'; path: string; metric: string; device: 'desktop' | 'mobile' | 'all'; before: [string, string]; after: [string, string]; at: string };
  /** Made by the sample project, not by a person. */
  seed?: boolean;
  createdAt: string; startedAt?: string; endedAt?: string;
}

// ---------------------------------------------------------------- datasets

export interface DataRow { path: string; sessions: number; conversions?: number; exits?: number }
export interface Dataset {
  id: string; projectId?: string;
  name: string; importedAt: string;
  /** What the columns were read as, in plain words. */
  mapping: string;
  /** Where the data came from. */
  source?: 'csv' | 'posthog' | 'ga4';
  rows: DataRow[];
  skipped: number;
  /** How many days the data covers, if the person said (gives visitors per day for test planning). */
  days?: number;
}

// ---------------------------------------------------------------- storage

function readList<T>(key: string): T[] { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string') : []; } catch { return []; } }
function writeList<T>(key: string, list: T[]) { const ok = persist(key, JSON.stringify(list)); window.dispatchEvent(new CustomEvent(LEDGER_EVENT, { detail: key })); return ok; }

export const readDecisions = () => readList<DecisionRecord>(DECISIONS_KEY);
export const readExperiments = () => readList<ExperimentRecord>(EXPERIMENTS_KEY);
export const readDatasets = () => readList<Dataset>(DATASETS_KEY);

export function addDecision(d: { title: string; rationale?: string; findings: Finding[]; status?: DecisionStatus }): DecisionRecord {
  const status = d.status ?? 'proposed';
  const r: DecisionRecord = { id: uid(), projectId: activeProjectId(), title: d.title.trim().slice(0, 160) || 'Untitled decision', rationale: (d.rationale ?? '').slice(0, 4000), findings: d.findings.slice(0, 50), status, history: [{ at: now(), status, note: 'Created' }], createdAt: now(), updatedAt: now() };
  writeList(DECISIONS_KEY, [r, ...readDecisions()]);
  track('finding_action', { action: 'decision', sample: !!listProjects().find((p) => p.id === r.projectId)?.sample });
  return r;
}
export function updateDecision(id: string, fn: (d: DecisionRecord) => DecisionRecord) {
  writeList(DECISIONS_KEY, readDecisions().map((d) => (d.id === id ? { ...fn(d), updatedAt: now() } : d)));
}
/** A status change by hand. Refuses moves that need evidence (validated, refuted). */
export function moveDecision(id: string, to: DecisionStatus, note?: string): boolean {
  const d = readDecisions().find((x) => x.id === id);
  if (!d || !MANUAL_NEXT[d.status].includes(to)) return false;
  updateDecision(id, (x) => ({ ...x, status: to, history: [...x.history, { at: now(), status: to, note: note?.trim() || undefined }] }));
  return true;
}
export function removeDecision(id: string) {
  writeList(DECISIONS_KEY, readDecisions().filter((d) => d.id !== id));
  writeList(EXPERIMENTS_KEY, readExperiments().map((e) => (e.decisionId === id ? { ...e, decisionId: undefined } : e)));
}
/** Which findings already have a decision in the active project (by finding key). */
export const decidedKeys = (): Map<string, DecisionRecord> => {
  const m = new Map<string, DecisionRecord>();
  for (const d of readDecisions().filter((x) => inProject(x))) for (const f of d.findings) if (!m.has(f.key)) m.set(f.key, d);
  return m;
};

export function addExperiment(e: Omit<ExperimentRecord, 'id' | 'projectId' | 'createdAt' | 'status'>): ExperimentRecord {
  const r: ExperimentRecord = { ...e, id: uid(), projectId: activeProjectId(), status: 'draft', createdAt: now() };
  writeList(EXPERIMENTS_KEY, [r, ...readExperiments()]);
  if (r.decisionId) updateDecision(r.decisionId, (d) => ({ ...d, experimentId: r.id, history: [...d.history, { at: now(), status: d.status, note: `Experiment planned: ${r.name}` }] }));
  return r;
}
export function updateExperiment(id: string, fn: (e: ExperimentRecord) => ExperimentRecord) {
  writeList(EXPERIMENTS_KEY, readExperiments().map((e) => (e.id === id ? fn(e) : e)));
}
export function removeExperiment(id: string) {
  writeList(EXPERIMENTS_KEY, readExperiments().filter((e) => e.id !== id));
  writeList(DECISIONS_KEY, readDecisions().map((d) => (d.experimentId === id ? { ...d, experimentId: undefined } : d)));
}

/**
 * Records an experiment's result and, for an A/B test with a clear verdict, moves its decision:
 * a significant win validates it, a significant loss refutes it. Anything else (not enough data,
 * no difference, broken split, before/after comparisons) leaves the status alone and adds a note.
 */
export function concludeExperiment(id: string, v: Verdict): DecisionStatus | null {
  const e = readExperiments().find((x) => x.id === id);
  if (!e) return null;
  updateExperiment(id, (x) => ({ ...x, status: 'done', outcome: v.status, endedAt: now() }));
  if (!e.decisionId) return null;
  const to: DecisionStatus | null = e.design === 'ab' && v.status === 'winner' ? 'validated' : e.design === 'ab' && v.status === 'loser' ? 'refuted' : null;
  updateDecision(e.decisionId, (d) => ({ ...d, status: to ?? d.status, history: [...d.history, { at: now(), status: to ?? d.status, note: `${e.name}: ${v.message}${!to && e.design === 'before-after' ? ' (A before/after comparison can’t validate a change: other things changed too.)' : ''}` }] }));
  return to;
}

export function addDataset(d: Omit<Dataset, 'id' | 'projectId' | 'importedAt'>): Dataset {
  const r: Dataset = { ...d, id: uid(), projectId: activeProjectId(), importedAt: now() };
  writeList(DATASETS_KEY, [r, ...readDatasets()]);
  return r;
}
export const removeDataset = (id: string) => writeList(DATASETS_KEY, readDatasets().filter((d) => d.id !== id));

/** The active project's decisions, experiments and datasets, kept current. */
export function useLedger() {
  const read = () => ({ decisions: readDecisions().filter((x) => inProject(x)), experiments: readExperiments().filter((x) => inProject(x)), datasets: readDatasets().filter((x) => inProject(x)) });
  const [s, setS] = useState(read);
  useEffect(() => {
    const on = () => setS(read());
    window.addEventListener(LEDGER_EVENT, on); window.addEventListener(PROJECT_EVENT, on); window.addEventListener('storage', on);
    return () => { window.removeEventListener(LEDGER_EVENT, on); window.removeEventListener(PROJECT_EVENT, on); window.removeEventListener('storage', on); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
