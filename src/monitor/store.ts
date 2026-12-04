// Monitors, stored in this browser and shared with the project like its other objects.
import { useEffect, useState } from 'react';
import { persist } from '../lib/persist';
import { activeProjectId, inProject, PROJECT_EVENT } from '../project/store';
const SYNCED_EVENT = 'cs:synced'; // (cloud/kinds.ts; not imported to avoid a cycle)
import { RUNS_KEPT, type Monitor, type MonitorRun } from './model';

export const MONITORS_KEY = 'conversion-studio/monitors/v1';
export const MONITOR_EVENT = 'cs:monitors';
// Which browser this is: monitors run only in the browser that runs them. Local only (never synced or backed up).
const DEVICE_KEY = 'conversion-studio/cloud/device/v1';
export const deviceId = (): string => { let d = localStorage.getItem(DEVICE_KEY); if (!d) { d = Math.random().toString(36).slice(2, 12); localStorage.setItem(DEVICE_KEY, d); } return d; };

export const readMonitors = (): Monitor[] => { try { const v = JSON.parse(localStorage.getItem(MONITORS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((m) => m && typeof m.id === 'string' && typeof m.url === 'string') : []; } catch { return []; } };
const write = (list: Monitor[]) => { persist(MONITORS_KEY, JSON.stringify(list)); window.dispatchEvent(new CustomEvent(MONITOR_EVENT)); };

export function addMonitor(m: Pick<Monitor, 'url' | 'title' | 'sizes' | 'every'>): Monitor {
  const r: Monitor = { ...m, id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4), projectId: activeProjectId(), runner: deviceId(), createdAt: new Date().toISOString(), runs: [] };
  write([r, ...readMonitors()]);
  void import('./scheduler').then((m) => m.startMonitorScheduler());
  return r;
}
export const updateMonitor = (id: string, fn: (m: Monitor) => Monitor) => write(readMonitors().map((m) => (m.id === id ? fn(m) : m)));
export const removeMonitor = (id: string) => write(readMonitors().filter((m) => m.id !== id));
export const addRun = (id: string, run: MonitorRun, unseen: number) => updateMonitor(id, (m) => ({ ...m, runs: [...m.runs, run].slice(-RUNS_KEPT), unseen: (m.unseen ?? 0) + unseen }));

export function useMonitors(): Monitor[] {
  const [list, setList] = useState(() => readMonitors().filter((m) => inProject(m)));
  useEffect(() => {
    const on = () => setList(readMonitors().filter((m) => inProject(m)));
    for (const e of [MONITOR_EVENT, PROJECT_EVENT, SYNCED_EVENT, 'storage']) window.addEventListener(e, on);
    return () => { for (const e of [MONITOR_EVENT, PROJECT_EVENT, SYNCED_EVENT, 'storage']) window.removeEventListener(e, on); };
  }, []);
  return list;
}
