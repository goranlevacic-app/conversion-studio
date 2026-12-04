// Local persistence + undo history for paywall designs. Separate from CTA projects so
// existing data is untouched.
import { useEffect, useRef, useState } from 'react';
import type { Paywall } from '../paywall/types';
import { newPaywall } from '../paywall/templates';
import { clone, uid } from '../engine/defaults';
import { persist } from './persist';
import { useOnSynced } from '../cloud/onSynced';
import { inProject, stamp, useActiveProject } from '../project/store';

const KEY = 'conversion-studio/paywalls/v1';
interface Stored { items: Paywall[]; activeId: string }

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw) as Stored; if (Array.isArray(s.items) && s.items.length) return s; }
  } catch { /* ignore */ }
  const p = newPaywall('saas-3tier');
  return { items: [p], activeId: p.id };
}

export function validatePaywall(x: any): x is Paywall {
  return x && typeof x === 'object' && Array.isArray(x.plans) && x.pricing && x.copy && x.checkout && x.style && x.trust && x.cta;
}

export function usePaywalls() {
  const [state, setState] = useState<Stored>(load);
  useOnSynced('paywall', () => setState(load()));
  const [past, setPast] = useState<Paywall[]>([]);
  const [future, setFuture] = useState<Paywall[]>([]);
  const last = useRef({ key: '', t: 0 });
  useEffect(() => { const t = setTimeout(() => { persist(KEY, JSON.stringify(state)); }, 250); return () => clearTimeout(t); }, [state]);

  // Only the active project's designs are listed and opened; a project without designs gets a starter one.
  const project = useActiveProject();
  const mine = state.items.filter((x) => inProject(x, project.id));
  useEffect(() => {
    if (!mine.length) { const p = stamp(newPaywall('saas-3tier'), project.id); setState((s) => ({ items: [...s.items, p], activeId: p.id })); setPast([]); setFuture([]); }
    else if (!mine.some((x) => x.id === state.activeId)) setState((s) => ({ ...s, activeId: mine[0].id }));
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = mine.find((x) => x.id === state.activeId) ?? mine[0] ?? state.items[0];

  /** Rapid edits with the same key coalesce into one undo step. */
  /** Records an undo step for the active design. Rapid edits with the same key coalesce. */
  const record = (key: string) => {
    const now = Date.now();
    const co = last.current.key === key && now - last.current.t < 700;
    last.current = { key, t: now };
    if (!co) { setPast((h) => [...h.slice(-80), active]); setFuture([]); }
  };
  const update = (fn: (p: Paywall) => Paywall, key = String(Math.random())) => {
    record(key);
    setState((s) => ({ ...s, items: s.items.map((x) => (x.id === active.id ? fn(x) : x)) }));
  };
  const swap = (p: Paywall) => setState((s) => ({ ...s, items: s.items.map((x) => (x.id === p.id ? p : x)) }));
  const undo = () => { const prev = past[past.length - 1]; if (!prev) return; setPast(past.slice(0, -1)); const cur = state.items.find((x) => x.id === prev.id); if (cur) setFuture([cur, ...future]); swap(prev); last.current = { key: '', t: 0 }; };
  const redo = () => { const nxt = future[0]; if (!nxt) return; setFuture(future.slice(1)); const cur = state.items.find((x) => x.id === nxt.id); if (cur) setPast([...past, cur]); swap(nxt); last.current = { key: '', t: 0 }; };
  const open = (id: string) => { setState((s) => ({ ...s, activeId: id })); setPast([]); setFuture([]); };
  const add = (p: Paywall) => { p = stamp(p, project.id); setState((s) => ({ items: [...s.items, p], activeId: p.id })); setPast([]); setFuture([]); };
  const create = (templateId: string) => add(newPaywall(templateId));
  const duplicate = () => add({ ...clone(active), id: uid(), name: `${active.name} (copy)` });
  const remove = () => {
    const rest = state.items.filter((x) => x.id !== active.id);
    const left = rest.filter((x) => inProject(x, project.id));
    const items = left.length ? rest : [...rest, stamp(newPaywall('saas-3tier'), project.id)];
    setState({ items, activeId: (left[0] ?? items[items.length - 1]).id }); setPast([]); setFuture([]);
  };
  const importOne = (p: Paywall, keepName = false) => add({ ...p, id: uid(), name: keepName ? p.name : `${p.name} (imported)` });
  /** Adds a design without switching to it (e.g. a competitor audited from Strategy). Returns its id. */
  const addInBackground = (p: Paywall) => { const id = uid(); setState((s) => ({ ...s, items: [...s.items, stamp({ ...p, id }, project.id)] })); return id; };
  /** Update any design without touching undo history (used for measured results). */
  /** Edits any design. Edits to the active design are undoable like any other change
   *  (undo restores a whole-design snapshot, so every change must be in the history). */
  const updateById = (id: string, fn: (p: Paywall) => Paywall, key = String(Math.random())) => {
    if (id === active.id) record(key);
    setState((s) => ({ ...s, items: s.items.map((x) => (x.id === id ? fn(x) : x)) }));
  };
  return { items: mine.length ? mine : [active], active, update, updateById, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, open, create, duplicate, remove, importOne, addInBackground };
}
