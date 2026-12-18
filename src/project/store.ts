// The project spine: one project groups everything about one product or site, across every workspace
// (audited pages, flows, paywall designs, CTA projects, Test Lab studies, findings, decisions,
// experiments and data). Objects carry a projectId; objects saved before projects existed have none
// and belong to the first project, so nothing is lost or moved on upgrade.
import { useEffect, useState } from 'react';
import { persist } from '../lib/persist';

export interface Project {
  id: string;
  name: string;
  /** What the team is trying to improve, in their own words (optional). */
  goal?: string;
  /** What the project should make people do, the screens they use, who they are (src/project/goal.ts). */
  outcome?: import('./goal').Outcome;
  device?: import('./goal').DeviceFocus;
  audience?: string;
  /** The bundled sample project (a fictional company), shown with a label so it isn't mistaken for real work. */
  sample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export const PROJECTS_KEY = 'conversion-studio/projects/v1';
export const DEFAULT_PROJECT = 'default';
export const PROJECT_EVENT = 'cs:project';

interface Stored { items: Project[]; activeId: string }

const now = () => new Date().toISOString();
const first = (): Project => ({ id: DEFAULT_PROJECT, name: 'My first project', createdAt: now(), updatedAt: now() });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function load(): Stored {
  try {
    const v = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? 'null') as Stored | null;
    if (v && Array.isArray(v.items)) {
      const items = v.items.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string').slice(0, 100);
      // The first project always exists: it owns everything saved without a projectId.
      if (!items.some((p) => p.id === DEFAULT_PROJECT)) items.unshift(first());
      return { items, activeId: items.some((p) => p.id === v.activeId) ? v.activeId : DEFAULT_PROJECT };
    }
  } catch { /* fall through */ }
  return { items: [first()], activeId: DEFAULT_PROJECT };
}
function save(s: Stored) { persist(PROJECTS_KEY, JSON.stringify(s)); window.dispatchEvent(new CustomEvent(PROJECT_EVENT, { detail: s.activeId })); }

export const listProjects = (): Project[] => load().items;
export const activeProjectId = (): string => load().activeId;
export const activeProject = (): Project => { const s = load(); return s.items.find((p) => p.id === s.activeId)!; };
export const projectOf = (x: { projectId?: string } | null | undefined): string => x?.projectId || DEFAULT_PROJECT;
/** True when an object belongs to the given project (default: the active one). */
export const inProject = (x: { projectId?: string } | null | undefined, id = activeProjectId()) => projectOf(x) === id;
/** Gives a new object the active project. */
export const stamp = <T extends object>(x: T, id = activeProjectId()): T & { projectId: string } => ({ ...x, projectId: id });

export function setActiveProject(id: string) { const s = load(); if (!s.items.some((p) => p.id === id)) return; save({ ...s, activeId: id }); }

export function createProject(name: string, goal?: string, opts: { sample?: boolean } = {}): Project {
  const s = load();
  const p: Project = { id: uid(), name: name.trim().slice(0, 80) || `Project ${s.items.length + 1}`, goal: goal?.trim().slice(0, 300) || undefined, ...(opts.sample ? { sample: true } : {}), createdAt: now(), updatedAt: now() };
  save({ items: [...s.items, p], activeId: p.id });
  return p;
}

export function updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'goal' | 'outcome' | 'device' | 'audience'>>) {
  const s = load();
  save({ ...s, items: s.items.map((p) => (p.id === id ? { ...p, ...patch, name: (patch.name ?? p.name).trim().slice(0, 80) || p.name, ...(patch.audience !== undefined ? { audience: patch.audience.trim().slice(0, 200) || undefined } : {}), updatedAt: now() } : p)) });
}

/** Removes a project's entry. The first project can't be removed. Callers check it is empty first (see projectCounts). */
export function removeProject(id: string) {
  if (id === DEFAULT_PROJECT) return;
  const s = load();
  const items = s.items.filter((p) => p.id !== id);
  save({ items, activeId: s.activeId === id ? DEFAULT_PROJECT : s.activeId });
}

/** The active project, kept current when it changes anywhere in the app. */
export function useActiveProject(): Project {
  const [p, setP] = useState<Project>(activeProject);
  useEffect(() => {
    const on = () => setP(activeProject());
    window.addEventListener(PROJECT_EVENT, on); window.addEventListener('storage', on);
    return () => { window.removeEventListener(PROJECT_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return p;
}
export function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>(listProjects);
  useEffect(() => {
    const on = () => setList(listProjects());
    window.addEventListener(PROJECT_EVENT, on); window.addEventListener('storage', on);
    return () => { window.removeEventListener(PROJECT_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return list;
}

// ---------------------------------------------------------------- what's in a project

const readArr = (k: string, pick?: (v: any) => unknown[]): any[] => {
  try { const v = JSON.parse(localStorage.getItem(k) ?? 'null'); const a = pick ? pick(v) : v; return Array.isArray(a) ? a : []; } catch { return []; }
};
/** How many objects of each kind belong to a project (read straight from storage, so it works from anywhere). */
export function projectCounts(id: string): Record<'pages' | 'flows' | 'paywalls' | 'cta' | 'studies' | 'decisions' | 'experiments' | 'datasets', number> {
  const n = (a: any[]) => a.filter((x) => projectOf(x) === id).length;
  return {
    pages: n(readArr('conversion-studio/audit/pages/v1')),
    flows: n(readArr('conversion-studio/flows/v1')),
    paywalls: n(readArr('conversion-studio/paywalls/v1', (v) => v?.items)),
    cta: n(readArr('cta-lab/projects/v1')),
    studies: n(readArr('conversion-studio/studies/v1')),
    decisions: n(readArr('conversion-studio/decisions/v1')),
    experiments: n(readArr('conversion-studio/experiments/v1')),
    datasets: n(readArr('conversion-studio/datasets/v1')),
  };
}
