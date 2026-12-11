// The design canvas's change model. Every edit is an operation on one element of a captured page's
// snapshot (by its data-cs-id); the effective state, the change list, the CSS and the edits sent to
// the extension for a re-capture are all derived from the operations, so undo/redo is just a cursor.
import type { PageEdit } from '../live/capture';

export type Op = (
  | { el: string; kind: 'style'; prop: string; value: string; before: string }
  | { el: string; kind: 'text'; value: string; before: string }
  | { el: string; kind: 'hide' }
  | { el: string; kind: 'duplicate' }) & {
  /** Operations made by one action share a step: undo and redo take them together. */
  step?: number };

export interface ElState { styles: Record<string, string>; text?: string; hide?: boolean; duplicate?: boolean }
export interface Version { name: string; at: string; ops: Op[] }
/** A set of changes measured on the live page: the scores the re-capture got. */
export interface Iteration { at: string; label: string; captureId: string; changes: number; overall: number | null; dims: Record<string, number | null>; issues: number; critical: number }
export interface CanvasDoc { ops: Op[]; cursor: number; versions: Version[]; iterations?: Iteration[] }

export const emptyDoc = (): CanvasDoc => ({ ops: [], cursor: 0, versions: [] });
/** The operations in force: everything before the cursor. */
export const live = (d: CanvasDoc) => d.ops.slice(0, d.cursor);

/** Adds operations as one undo step's worth (anything after the cursor is dropped, as in any editor). */
export function apply(d: CanvasDoc, ops: Op[]): CanvasDoc {
  if (!ops.length) return d;
  const kept = d.ops.slice(0, d.cursor);
  // Typing into one field makes many operations on the same property: keep only the last.
  const last = kept[kept.length - 1], first = ops[0];
  if (ops.length === 1 && last && first.kind === 'style' && last.kind === 'style' && last.el === first.el && last.prop === first.prop) {
    const merged = { ...first, before: last.before, step: last.step };
    const next = [...kept.slice(0, -1), ...(merged.value === merged.before ? [] : [merged])];
    return { ...d, ops: next, cursor: next.length };
  }
  const step = (last?.step ?? kept.length) + 1;
  const next = [...kept, ...ops.map((o) => ({ ...o, step }))];
  return { ...d, ops: next, cursor: next.length };
}
export const canUndo = (d: CanvasDoc) => d.cursor > 0;
export const canRedo = (d: CanvasDoc) => d.cursor < d.ops.length;
export function undo(d: CanvasDoc): CanvasDoc {
  if (!canUndo(d)) return d;
  let c = d.cursor - 1; const s = d.ops[c].step;
  while (s !== undefined && c > 0 && d.ops[c - 1].step === s) c--;
  return { ...d, cursor: c };
}
export function redo(d: CanvasDoc): CanvasDoc {
  if (!canRedo(d)) return d;
  let c = d.cursor + 1; const s = d.ops[d.cursor].step;
  while (s !== undefined && c < d.ops.length && d.ops[c].step === s) c++;
  return { ...d, cursor: c };
}

export function effective(ops: Op[]): Map<string, ElState> {
  const m = new Map<string, ElState>();
  const of = (el: string) => { let s = m.get(el); if (!s) { s = { styles: {} }; m.set(el, s); } return s; };
  for (const o of ops) {
    const s = of(o.el);
    if (o.kind === 'style') s.styles[o.prop] = o.value;
    else if (o.kind === 'text') s.text = o.value;
    else if (o.kind === 'hide') s.hide = true;
    else s.duplicate = true;
  }
  return m;
}

/** One row per element and property: the value it started with and the value it has now. Changes that
 *  were made and then put back are left out. */
export interface ChangeRow { el: string; selector: string; prop: string; before: string; after: string }
export function changeList(ops: Op[], map: string[]): ChangeRow[] {
  const rows = new Map<string, ChangeRow>();
  for (const o of ops) {
    const prop = o.kind === 'style' ? o.prop : o.kind === 'text' ? 'text' : o.kind === 'hide' ? 'visibility' : 'duplicate';
    const key = `${o.el}\u0000${prop}`;
    const before = o.kind === 'style' || o.kind === 'text' ? o.before : o.kind === 'hide' ? 'shown' : '';
    const after = o.kind === 'style' || o.kind === 'text' ? o.value : o.kind === 'hide' ? 'hidden' : 'one copy added';
    const r = rows.get(key);
    if (r) r.after = after; else rows.set(key, { el: o.el, selector: map[Number(o.el)] ?? `[data-cs-id="${o.el}"]`, prop, before, after });
  }
  return [...rows.values()].filter((r) => r.before !== r.after);
}

const decl = (styles: Record<string, string>) => Object.entries(styles).map(([k, v]) => `${k}: ${v} !important;`).join(' ');
/** CSS for the canvas copy (addressed by data-cs-id). Duplicates are made in the DOM, not here. */
export function canvasCss(eff: Map<string, ElState>): string {
  const out: string[] = [];
  for (const [el, s] of eff) {
    const sel = `[data-cs-id="${el}"]`;
    if (Object.keys(s.styles).length) out.push(`${sel} { ${decl(s.styles)} }`);
    if (s.hide) out.push(`${sel} { display: none !important; }`);
  }
  return out.join('\n');
}
/** CSS for whoever builds the page, addressed by the live page's selectors. Which original rules each change
 *  must beat isn't known, so !important is kept, and the header says so. */
export function handoffCss(ops: Op[], map: string[], url: string): string {
  const eff = effective(ops);
  const blocks: string[] = [];
  for (const [el, s] of eff) {
    const sel = map[Number(el)]; if (!sel) continue;
    const d = Object.entries(s.styles).map(([k, v]) => `  ${k}: ${v} !important;`);
    if (s.hide) d.push('  display: none !important;');
    if (d.length) blocks.push(`${sel} {\n${d.join('\n')}\n}`);
    if (s.text !== undefined) blocks.push(`/* ${sel}: text changed to “${s.text.replace(/\*\//g, '* /')}” */`);
    if (s.duplicate) blocks.push(`/* ${sel}: duplicated on the canvas (markup change, not CSS) */`);
  }
  return `/* Design canvas changes for ${url}\n * Selectors were taken from the captured page; they follow its structure, so check them\n * against your source. !important is kept because the original rules' specificity is unknown. */\n\n${blocks.join('\n\n')}\n`;
}

/** The edits the extension applies to the live page before measuring it again. */
export function toEdits(ops: Op[], map: string[]): PageEdit[] {
  const out: PageEdit[] = [];
  for (const [el, s] of effective(ops)) {
    const sel = map[Number(el)]; if (!sel) continue;
    out.push({ sel, styles: s.styles, ...(s.text !== undefined ? { text: s.text } : {}), ...(s.hide ? { hide: true } : {}), ...(s.duplicate ? { duplicate: true } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------- storage

const KEY = 'conversion-studio/canvas/v1';
type Store = Record<string, CanvasDoc>;
const read = (): Store => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const okOp = (o: unknown): o is Op => { const x = o as Record<string, unknown>; return !!x && typeof x.el === 'string' && ['style', 'text', 'hide', 'duplicate'].includes(x.kind as string) && (x.kind !== 'style' || (typeof x.prop === 'string' && typeof x.value === 'string')) && (x.kind !== 'text' || typeof x.value === 'string'); };
export function loadDoc(captureId: string): CanvasDoc {
  const d = read()[captureId];
  if (!d || !Array.isArray(d.ops)) return emptyDoc();
  const ops = d.ops.filter(okOp);
  const its = (Array.isArray(d.iterations) ? d.iterations : []).filter((i) => i && typeof i.captureId === 'string' && typeof i.at === 'string').slice(-50);
  return { iterations: its, ops, cursor: Math.max(0, Math.min(ops.length, Number(d.cursor) || 0)), versions: (Array.isArray(d.versions) ? d.versions : []).filter((v) => v && typeof v.name === 'string' && Array.isArray(v.ops)).map((v) => ({ name: v.name, at: String(v.at ?? ''), ops: v.ops.filter(okOp) })) };
}
export function saveDoc(captureId: string, d: CanvasDoc) {
  const all = read();
  if (!d.ops.length && !d.versions.length && !d.iterations?.length) delete all[captureId]; else all[captureId] = d;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full: the canvas keeps working for this visit */ }
}
export function saveVersion(d: CanvasDoc, name: string): CanvasDoc {
  const v: Version = { name: name.trim().slice(0, 60) || `Version ${d.versions.length + 1}`, at: new Date().toISOString(), ops: live(d) };
  return { ...d, versions: [...d.versions.filter((x) => x.name !== v.name), v] };
}
export const restoreVersion = (d: CanvasDoc, v: Version): CanvasDoc => ({ ...d, ops: v.ops.map((o) => ({ ...o, step: 1 })), cursor: v.ops.length });

export const addIteration = (d: CanvasDoc, it: Iteration): CanvasDoc => ({ ...d, iterations: [...(d.iterations ?? []), it].slice(-50) });

/** Several versions as one: their changes in order, the later version winning where two set the same
 *  property of the same element differently (counted as conflicts so they can be reviewed). */
export function combineVersions(vs: Version[]): { ops: Op[]; conflicts: number } {
  const seen = new Map<string, string>(); let conflicts = 0;
  const ops: Op[] = [];
  vs.forEach((v, vi) => {
    for (const [el, st] of effective(v.ops)) {
      for (const [prop, value] of Object.entries(st.styles)) { const k = `${el}|${prop}`; const prev = seen.get(k); if (prev !== undefined && prev !== `${vi}|${value}` && !prev.endsWith(`|${value}`)) conflicts++; seen.set(k, `${vi}|${value}`); }
      if (st.text !== undefined) { const k = `${el}|text`; const prev = seen.get(k); if (prev !== undefined && !prev.endsWith(`|${st.text}`)) conflicts++; seen.set(k, `${vi}|${st.text}`); }
    }
    ops.push(...v.ops);
  });
  return { ops: ops.map((o) => ({ ...o, step: 1 })), conflicts };
}
