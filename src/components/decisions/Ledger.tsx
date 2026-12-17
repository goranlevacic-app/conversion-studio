// The decision ledger: what the team decided, why, based on which findings, and what happened since.
import { readRechecks, RECHECK_EVENT, type RecheckResult } from '../../audit/recheck';
import { useEffect, useRef, useState } from 'react';
import { Btn, Text, cx } from '../ui';
import { useLedger, moveDecision, removeDecision, updateDecision, STATUS, MANUAL_NEXT, type DecisionRecord, type DecisionStatus } from '../../decisions/store';
import { CONFIDENCE, SEVERITY_LABEL } from '../../evidence/finding';
import { SEV_DOT, openSource } from './shared';
import { CommentCount, CommentThread } from '../cloud/Comments';
import { weigh, type Context, type Point } from '../../decisions/intelligence';
import { collectFindings } from '../../evidence/collect';
import { useActiveProject } from '../../project/store';
import { useMonitors } from '../../monitor/store';
import { readIndex } from '../../audit/pages';
import { readFlows } from '../../flows/store';
import type { Finding } from '../../evidence/finding';

const readPaywallIds = (): string[] => { try { return (JSON.parse(localStorage.getItem('conversion-studio/paywalls/v1') ?? '{}').items ?? []).map((x: { id: string }) => x.id); } catch { return []; } };
const SIDE: Record<Point['side'], { title: string; cls: string; mark: string }> = {
  for: { title: 'For', cls: 'text-success-text', mark: '+' },
  against: { title: 'Against', cls: 'text-destructive-text', mark: '−' },
  open: { title: 'Open questions', cls: 'text-subtle-foreground', mark: '?' },
};
function Weighing({ points }: { points: Point[] | null }) {
  if (!points) return <p className="mt-2 text-xs text-muted-foreground">Weighing the evidence…</p>;
  if (!points.length) return null;
  const n = (s: Point['side']) => points.filter((p) => p.side === s).length;
  return (
    <details className="mt-2 text-xs" open={n('against') > 0}>
      <summary className="cursor-pointer font-medium text-subtle-foreground">Evidence: {n('for')} for, {n('against')} against, {n('open')} open</summary>
      <div className="mt-1 grid gap-2 sm:grid-cols-3">{(['for', 'against', 'open'] as const).map((side) => (
        <section key={side} aria-label={SIDE[side].title}>
          <h4 className={`text-2xs font-semibold uppercase tracking-wide ${SIDE[side].cls}`}>{SIDE[side].title}</h4>
          {n(side) ? <ul className="mt-0.5 space-y-0.5">{points.filter((p) => p.side === side).map((p, i) => <li key={i} className="flex gap-1"><span aria-hidden className={SIDE[side].cls}>{SIDE[side].mark}</span><span>{p.text}</span></li>)}</ul> : <p className="text-muted-foreground">None</p>}
        </section>
      ))}</div>
    </details>
  );
}

const ORDER: DecisionStatus[] = ['proposed', 'accepted', 'shipped', 'validated', 'refuted', 'dropped'];
const VERB: Record<DecisionStatus, string> = { proposed: 'Back to proposed', accepted: 'Accept', shipped: 'Mark shipped', validated: '', refuted: '', dropped: 'Drop' };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function Ledger({ focus, flash, onPlan, onExperiment }: { focus: string | null; flash: (m: string) => void; onPlan: (id: string) => void; onExperiment: () => void }) {
  const { decisions, experiments, datasets } = useLedger();
  const project = useActiveProject();
  const monitors = useMonitors();
  // What the project shows now, to weigh each decision against.
  const [now, setNow] = useState<{ current: Finding[]; sources: Set<string> } | null>(null);
  useEffect(() => { let stop = false; void collectFindings(project.id).then((r) => { if (!stop) setNow({ current: r.findings, sources: new Set([...readIndex().map((p) => p.captureId), ...readFlows().map((f) => f.id), ...readPaywallIds()]) }); }); return () => { stop = true; }; }, [project.id, decisions.length]);
  const ctx: Context | null = now ? { ...now, experiments, datasets, monitors, decisions } : null;
  const [filter, setFilter] = useState<DecisionStatus | 'all'>('all');
  const shown = decisions.filter((d) => filter === 'all' || d.status === filter);
  const count = (s: DecisionStatus) => decisions.filter((d) => d.status === s).length;
  if (!decisions.length) return <div className="rounded-lg border border-dashed border-border-strong p-6 text-center text-sm text-subtle-foreground">No decisions yet. Pick findings in the Backlog, or use “Make a decision” on an audit or flow issue.</div>;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Filter by status" className="flex flex-wrap gap-1">
        {(['all', ...ORDER] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={filter === s} onClick={() => setFilter(s)} className={cx('rounded-full border px-2.5 py-0.5 text-xs font-medium', filter === s ? 'border-primary bg-primary-soft text-accent-800' : 'border-border text-subtle-foreground hover:bg-hover')}>
            {s === 'all' ? `All (${decisions.length})` : `${STATUS[s].label} (${count(s)})`}
          </button>
        ))}
      </div>
      <ul className="space-y-2">{shown.map((d) => <DecisionCard key={d.id} d={d} ctx={ctx} focus={focus === d.id} hasExperiment={!!d.experimentId && experiments.some((e) => e.id === d.experimentId)} flash={flash} onPlan={() => onPlan(d.id)} onExperiment={onExperiment} />)}</ul>
    </div>
  );
}

function DecisionCard({ d, ctx, focus, hasExperiment, flash, onPlan, onExperiment }: { d: DecisionRecord; ctx: Context | null; focus: boolean; hasExperiment: boolean; flash: (m: string) => void; onPlan: () => void; onExperiment: () => void }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focus) { ref.current?.scrollIntoView?.({ block: 'center' }); ref.current?.focus(); } }, [focus]);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [why, setWhy] = useState(d.rationale);
  const move = (to: DecisionStatus) => {
    if (to === 'dropped' && !note.trim()) { flash('Add a note saying why it was dropped'); return; }
    if (moveDecision(d.id, to, note)) { setNote(''); flash(`Marked ${STATUS[to].label.toLowerCase()}`); }
  };
  return (
    <li ref={ref} tabIndex={-1} className={cx('rounded-lg border bg-card p-3 focus:outline-none', focus ? 'border-primary ring-2 ring-ring/30' : 'border-border')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">{d.title} <CommentCount kind="decision" id={d.id} /></h3>
        <span title={STATUS[d.status].help} className={cx('rounded px-1.5 py-px text-xs font-medium', STATUS[d.status].tone)}>{STATUS[d.status].label}</span>
      </div>
      {editing ? (
        <div className="mt-2 space-y-2"><Text label="Why" value={why} onChange={setWhy} multiline /><div className="flex gap-2"><Btn size="xs" variant="primary" onClick={() => { updateDecision(d.id, (x) => ({ ...x, rationale: why })); setEditing(false); }}>Save</Btn><Btn size="xs" onClick={() => { setWhy(d.rationale); setEditing(false); }}>Cancel</Btn></div></div>
      ) : <p className="mt-1 text-sm text-subtle-foreground">{d.rationale || <span className="text-muted-foreground">No reasoning recorded.</span>} <button type="button" onClick={() => setEditing(true)} className="text-xs text-primary-text underline">Edit</button></p>}
      <Weighing points={ctx ? weigh(d, ctx) : null} />
      <Rechecks keys={d.findings.map((f) => f.key)} />
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer font-medium text-subtle-foreground">Based on {d.findings.length} finding{d.findings.length === 1 ? '' : 's'}</summary>
        <ul className="mt-1 space-y-1">{d.findings.map((f) => (
          <li key={f.key} className="flex items-start gap-1.5"><span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', SEV_DOT[f.severity])} /><span><span className="sr-only">{SEVERITY_LABEL[f.severity]}: </span><strong className="font-medium">{f.title}</strong> <span className="text-muted-foreground">· {f.source.label} · {CONFIDENCE[f.evidence].label}</span> <button type="button" onClick={() => openSource(f)} className="text-primary-text underline">Open</button></span></li>
        ))}</ul>
      </details>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer font-medium text-subtle-foreground">History ({d.history.length})</summary>
        <ol className="mt-1 space-y-0.5 border-l border-border pl-3">{d.history.map((h, i) => <li key={i}><span className="text-muted-foreground">{when(h.at)}</span> · {STATUS[h.status].label}{h.note ? `: ${h.note}` : ''}</li>)}</ol>
      </details>
      <div className="mt-2"><CommentThread kind="decision" id={d.id} flash={flash} /></div>
      <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
        {MANUAL_NEXT[d.status].length > 0 && <div className="min-w-[180px] flex-1"><Text label="Note for the next change (optional; required to drop)" value={note} onChange={setNote} /></div>}
        {MANUAL_NEXT[d.status].map((s) => <Btn key={s} size="xs" variant={s === 'dropped' ? 'danger' : 'default'} onClick={() => move(s)}>{VERB[s]}</Btn>)}
        {hasExperiment ? <Btn size="xs" onClick={onExperiment}>View experiment</Btn> : (d.status === 'accepted' || d.status === 'shipped') && <Btn size="xs" variant="primary" onClick={onPlan}>Plan an experiment…</Btn>}
        <Btn size="xs" variant="ghost" onClick={() => { if (window.confirm('Delete this decision and its history?')) { removeDecision(d.id); flash('Decision deleted'); } }}>Delete</Btn>
      </div>
      {(d.status === 'shipped') && !hasExperiment && <p className="mt-1.5 text-xs text-muted-foreground">Shipped, effect unknown. An A/B test result is what moves a decision to validated or refuted.</p>}
    </li>
  );
}

/** Measured re-checks of this decision's findings (Page audits → finding → Re-check): the before and after. */
function Rechecks({ keys }: { keys: string[] }) {
  const [all, setAll] = useState(readRechecks);
  useEffect(() => { const on = () => setAll(readRechecks()); window.addEventListener(RECHECK_EVENT, on); return () => window.removeEventListener(RECHECK_EVENT, on); }, []);
  const list = keys.map((k) => all[k]).filter((r): r is RecheckResult => !!r);
  if (!list.length) return null;
  return (
    <ul aria-label="Re-checks" className="mt-2 space-y-1 text-xs">
      {list.map((r) => <li key={r.key} className={cx('rounded-md border px-2 py-1', r.status === 'fixed' ? 'border-success-200 bg-success-50 text-success-text' : 'border-warning-200 bg-warning-50 text-warning-text')}>
        <strong className="font-semibold">{r.status === 'fixed' ? 'Re-checked: fixed' : 'Re-checked: still found'}</strong> <span className="text-foreground">· {r.title}</span> <span className="text-subtle-foreground">· overall {r.overall[0] ?? '–'} → {r.overall[1] ?? '–'} · {new Date(r.at).toLocaleDateString()}</span>
      </li>)}
    </ul>
  );
}
