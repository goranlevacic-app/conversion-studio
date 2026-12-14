// Design Intelligence inside the canvas: the page's structure (sections), every finding and recommendation,
// and the detected design system in the left panel; the selected element's decision evaluation, findings and
// applicable alternatives in the right panel; and, after each change, which scores and metrics rose or fell.
import { useMemo, type ReactNode } from 'react';
import type { Snapshot, Diff } from '../../intel/reanalyse';
import { findingsOf } from '../../intel/reanalyse';
import type { Proposal } from '../../intel/proposals';
import { buildDesignSystem } from '../../intel/designSystem';
import { QUESTIONS, ROLE_LABEL } from '../../intel/decisions';
import { Badge, Btn, cx } from '../ui';

export type ProposalState = Record<string, { status: 'applied' | 'rejected'; alt?: string; altLabel?: string; title: string; ops?: number }>;
const Small = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground">{children}</p>;
const BASIS: Record<string, [string, string]> = { measured: ['Observed', 'bg-info-100 text-info-text'], inferred: ['Inferred intent', 'bg-violet-100 text-violet-900'], predicted: ['Predicted behaviour', 'bg-warning-100 text-warning-text'] };
const Basis = ({ b }: { b: string }) => <span className={cx('rounded px-1 text-2xs font-medium', BASIS[b]?.[1])}>{BASIS[b]?.[0] ?? b}</span>;

// ---------------------------------------------------------------- left panel

export function SectionsList({ s, onIsolate, isolated }: { s: Snapshot | null; onIsolate: (viewId: string) => void; isolated: string | null }) {
  if (!s?.c) return <Small>Analysing the page…</Small>;
  if (!s.c.sections.length) return <Small>No full-width sections found.</Small>;
  return (
    <ul className="space-y-0.5">{s.c.sections.map((x, i) => (
      <li key={x.el}><button type="button" onClick={() => onIsolate(x.el)} className={cx('w-full rounded px-1.5 py-1 text-left hover:bg-hover', isolated === x.el && 'bg-primary-soft ring-1 ring-accent-300')}>
        <span className="font-medium">{i + 1}. {x.label.slice(0, 32) || 'Section'}</span>
        <span className="block text-2xs text-muted-foreground">{Math.round(x.box.h)}px high · {Math.round(x.coverage * 100)}% filled · space {x.padTop ?? '–'}/{x.padBottom ?? '–'}px</span>
      </button></li>))}</ul>
  );
}

export function IssuesList({ s, proposals, state, onPick }: { s: Snapshot | null; proposals: Proposal[]; state: ProposalState; onPick: (els: string[]) => void }) {
  const items = useMemo(() => {
    if (!s) return [];
    const f = findingsOf(s).map((x) => ({ key: x.id, title: x.title, cat: x.categories[0] ?? 'other', els: x.els, kind: 'finding' as const }));
    const d = (s.d?.decisions ?? []).flatMap((x) => x.recommendations.map((r) => ({ key: r.id, title: r.problem, cat: `decision: ${ROLE_LABEL[x.role].toLowerCase()}`, els: x.els, kind: 'decision' as const })));
    return [...f, ...d];
  }, [s]);
  if (!s) return <Small>Analysing the page…</Small>;
  if (!items.length) return <Small>No design findings on this copy.</Small>;
  const byCat = new Map<string, typeof items>(); for (const it of items) byCat.set(it.cat, [...(byCat.get(it.cat) ?? []), it]);
  return (
    <div className="space-y-2">{[...byCat].map(([cat, list]) => (
      <section key={cat} aria-label={`Issues: ${cat}`}>
        <h4 className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{cat}</h4>
        <ul className="space-y-0.5">{list.map((it) => { const p = proposals.find((x) => x.source === it.key || (it.key.startsWith('secondary') && x.id === 'rivals')); const st = p ? state[p.id] : undefined; return (
          <li key={`${it.kind}:${it.key}`}><button type="button" onClick={() => onPick(it.els)} className="w-full rounded px-1.5 py-1 text-left hover:bg-hover">
            <span>{it.title}</span>
            <span className="mt-0.5 flex flex-wrap gap-1">{it.kind === 'decision' && <Badge tone="neutral">Decision</Badge>}{p && !st && <Badge tone="good">{p.alternatives.length} alternative{p.alternatives.length === 1 ? '' : 's'}</Badge>}{st?.status === 'applied' && <Badge tone="good">Applied</Badge>}{st?.status === 'rejected' && <Badge tone="neutral">Rejected</Badge>}</span>
          </button></li>); })}</ul>
      </section>))}</div>
  );
}

export function SystemSummary({ s }: { s: Snapshot | null }) {
  const ds = useMemo(() => (s ? buildDesignSystem({ t: s.t, k: s.k, c: s.c, p: s.p }) : null), [s]);
  if (!ds) return <Small>Analysing the page…</Small>;
  return (
    <div className="space-y-2 text-xs">
      <div><h4 className="font-semibold">Colours</h4><div className="mt-0.5 flex flex-wrap gap-1">{ds.colours.slice(0, 14).map((c) => <span key={c.name} title={`${c.name} ${c.value}`} className="h-5 w-5 rounded border border-border" style={{ background: c.value }} />)}</div></div>
      {ds.type && <div><h4 className="font-semibold">Type</h4><p>{ds.type.bodyFamily}, {ds.type.ratioName} from {ds.type.body}px: {ds.type.styles.map((x) => x.px).join(' · ')}px</p></div>}
      <div><h4 className="font-semibold">Spacing</h4><p>Base {ds.spacing.base}px: {ds.spacing.scale.join(' · ')}px</p></div>
      <div><h4 className="font-semibold">Radii</h4><p>{ds.radius.length ? ds.radius.map((r) => `${r.name} ${r.px === 9999 ? 'pill' : `${r.px}px`}`).join(' · ') : '–'}</p></div>
      {ds.grid && <div><h4 className="font-semibold">Grid</h4><p>{ds.grid.columns} columns, {ds.grid.gutter}px gutters</p></div>}
      <div><h4 className="font-semibold">Components</h4><p>{ds.components.length} styles: {[...new Set(ds.components.map((c) => c.type))].join(', ')}</p></div>
      <Small>The full system, editable and exportable, is in Design analysis → Components.</Small>
    </div>
  );
}

// ---------------------------------------------------------------- right panel

/** Alternatives for a proposal: apply one, reject, revert or customise. */
function ProposalCard({ p, state, onApply, onReject, onRevert, onCustomise }: { p: Proposal; state: ProposalState; onApply: (p: Proposal, altId: string) => void; onReject: (p: Proposal) => void; onRevert: (p: Proposal) => void; onCustomise: (p: Proposal) => void }) {
  const st = state[p.id];
  return (
    <section aria-label={`Proposal: ${p.title}`} className="rounded-md border border-border p-2">
      <h4 className="font-semibold">{p.title}</h4>
      <p className="text-xs text-subtle-foreground">{p.why}</p>
      {st?.status === 'applied' ? (
        <div className="mt-1.5 rounded bg-success-50 p-1.5 text-xs text-success-text border border-success-200">Applied: {st.altLabel}. <span className="mt-1 flex flex-wrap gap-1"><Btn size="xs" onClick={() => onRevert(p)}>Revert</Btn><Btn size="xs" onClick={() => onCustomise(p)}>Customise</Btn></span></div>
      ) : st?.status === 'rejected' ? (
        <div className="mt-1.5 text-xs text-muted-foreground">Rejected. <button type="button" className="text-primary-text underline" onClick={() => onRevert(p)}>Reconsider</button></div>
      ) : (
        <>
          <ul className="mt-1.5 space-y-1">{p.alternatives.map((a, i) => (
            <li key={a.id} className="rounded border border-border p-1.5">
              <p className="font-medium">{String.fromCharCode(65 + i)}. {a.label}</p>
              <p className="text-xs">{a.description}</p>
              <p className="text-2xs text-muted-foreground">Trade-off: {a.tradeoff}</p>
              <Btn size="xs" className="mt-1" onClick={() => onApply(p, a.id)} aria-label={`Apply ${a.label}`}>Apply</Btn>
            </li>))}</ul>
          <button type="button" className="mt-1 text-xs text-subtle-foreground underline" onClick={() => onReject(p)}>Reject this proposal</button>
        </>
      )}
    </section>
  );
}

export function IntelPanel({ s, sel, proposals, state, contains, onApply, onReject, onRevert, onCustomise, busy }: {
  s: Snapshot | null; sel: string | null; proposals: Proposal[]; state: ProposalState; contains: (a: string, b: string) => boolean;
  onApply: (p: Proposal, altId: string) => void; onReject: (p: Proposal) => void; onRevert: (p: Proposal) => void; onCustomise: (p: Proposal) => void; busy: boolean;
}) {
  if (!s) return <Small>{busy ? 'Analysing the page…' : 'The analysis hasn’t run on this copy yet.'}</Small>;
  const touches = (els: string[]) => !!sel && els.some((e) => contains(e, sel) || contains(sel, e));
  const decision = sel ? s.d?.decisions.find((d) => touches(d.els)) : undefined;
  const findings = sel ? findingsOf(s).filter((f) => touches(f.els)) : [];
  const props = sel ? proposals.filter((p) => touches(p.els)) : proposals;
  const applied = Object.entries(state).filter(([id, v]) => v.status === 'applied' && !proposals.some((p) => p.id === id));
  return (
    <div className="space-y-3">
      {!sel && <Small>Select an element for its decision evaluation and findings. All proposals for the page are listed below.</Small>}
      {decision && (
        <section aria-label="Decision evaluation" className="space-y-1">
          <h4 className="font-semibold">Decision: {ROLE_LABEL[decision.role]} <Badge tone={decision.status === 'concern' ? 'warn' : 'good'}>{decision.status === 'concern' ? 'Concern' : 'Fits'}</Badge></h4>
          <p className="text-xs"><Basis b="measured" /> {decision.facts.join(' · ')}</p>
          <p className="text-xs"><Basis b="inferred" /> {decision.intent}</p>
          <p className="text-xs"><Basis b="predicted" /> {decision.predicted}</p>
          <table className="w-full text-xs"><tbody>{decision.answers.map((a) => (
            <tr key={a.q} className="border-t border-border align-top"><th scope="row" className="w-[38%] py-0.5 pr-1 text-left font-medium">{QUESTIONS[a.q]}</th><td className="py-0.5"><Badge tone={a.verdict === 'fits' ? 'good' : a.verdict === 'concern' ? 'warn' : 'neutral'}>{a.verdict === 'fits' ? 'Fits' : a.verdict === 'concern' ? 'Concern' : 'Not evaluated'}</Badge> {a.text}</td></tr>))}</tbody></table>
          {decision.recommendations.map((r) => <div key={r.id} className="rounded bg-warning-50/60 p-1.5 text-xs"><p className="font-medium">{r.problem}</p><p>Impact: {r.impact} · Complexity: {r.complexity.level} · Confidence: {r.confidence.level}</p><p className="text-subtle-foreground">Validate: {r.validate}</p></div>)}
        </section>
      )}
      {sel && findings.length > 0 && (
        <section aria-label="Findings on this element"><h4 className="font-semibold">Findings</h4><ul className="list-disc pl-4 text-xs">{findings.map((f) => <li key={f.id}>{f.title} <span className="text-muted-foreground">({f.categories.join(', ')})</span></li>)}</ul></section>
      )}
      {sel && !decision && !findings.length && <Small>No decision or finding involves this element.</Small>}
      <section aria-label="Proposals" className="space-y-2">
        <h4 className="font-semibold">{sel ? 'Alternatives for this element' : 'Proposals'} <span className="font-normal text-muted-foreground">{props.length}</span></h4>
        {!props.length && <Small>{sel ? 'None that can be applied as an edit here.' : 'No proposals: the findings left need changes outside the copy (wording, navigation, stylesheets).'}</Small>}
        {props.map((p) => <ProposalCard key={p.id} p={p} state={state} onApply={onApply} onReject={onReject} onRevert={onRevert} onCustomise={onCustomise} />)}
        {!sel && applied.map(([id, v]) => <div key={id} className="rounded-md border border-success-200 bg-success-50 p-2 text-xs"><p className="font-medium">{v.title}</p><p>Applied: {v.altLabel}; its finding no longer appears.</p></div>)}
      </section>
      <Small>Alternatives are style edits on this copy only, built from the page’s own colours, scale and radii. Changes that need new wording, a different navigation or stylesheet rules (focus styles) stay as advice in Design analysis.</Small>
    </div>
  );
}

export function ImpactPanel({ diff, busy, stale, auto, onAuto, onRun, ms, changes }: { diff: Diff | null; busy: boolean; stale: boolean; auto: boolean; onAuto: (v: boolean) => void; onRun: () => void; ms: number | null; changes: number }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={auto} onChange={(e) => onAuto(e.target.checked)} className="accent-primary" />Re-analyse after each change</label>
        <Btn size="xs" onClick={onRun} disabled={busy}>{busy ? 'Analysing…' : 'Re-analyse now'}</Btn>
        {ms !== null && <span className="text-2xs text-muted-foreground">{ms} ms</span>}
      </div>
      {stale && diff && <p role="status" className="rounded bg-warning-50 px-2 py-1 text-xs text-warning-text border border-warning-200">Re-analysing your last change… the figures below are from before it.</p>}
      {!diff ? <Small>{busy ? 'Analysing the original and the edited copy…' : 'Make a change to see what it does to the design scores.'}</Small> : (
        <>
          <p className={stale ? 'opacity-50' : undefined}>Overall design quality: <strong className="tabular-nums">{diff.overall.before ?? '–'}</strong> → <strong className="tabular-nums">{diff.overall.after ?? '–'}</strong>{diff.overall.before !== null && diff.overall.after !== null && diff.overall.after !== diff.overall.before && <span className={diff.overall.after > diff.overall.before ? ' text-success-text' : ' text-destructive-text'}> ({diff.overall.after > diff.overall.before ? '+' : ''}{diff.overall.after - diff.overall.before})</span>} <span className="text-muted-foreground">after {changes} change{changes === 1 ? '' : 's'}</span></p>
          <section aria-label="Scores before and after">
            <h4 className="font-semibold">Scores that moved</h4>
            {!diff.scores.some((x) => x.delta) ? <Small>No category score changed.</Small> : (
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Category</th><th className="font-medium">Before</th><th className="font-medium">After</th><th className="font-medium">Why</th></tr></thead>
                <tbody>{diff.scores.filter((x) => x.delta).map((x) => (
                  <tr key={x.id} className="border-t border-border align-top"><td className="py-0.5">{x.label}</td><td className="tabular-nums">{x.before ?? '–'}</td><td className={cx('tabular-nums font-semibold', x.delta > 0 ? 'text-success-text' : 'text-destructive-text')}>{x.after ?? '–'} ({x.delta > 0 ? '+' : ''}{x.delta})</td>
                    <td className="text-xs">{x.resolved.length > 0 && <span className="block text-success-text">Resolved: {x.resolved.join('; ')}</span>}{x.added.length > 0 && <span className="block text-destructive-text">New: {x.added.join('; ')}</span>}{x.changed.map((c) => <span key={c} className="block">Changed: {c}</span>)}{!x.resolved.length && !x.added.length && !x.changed.length && 'A finding’s severity changed.'}</td></tr>))}</tbody></table>
            )}
          </section>
          {(diff.decisions.resolved.length > 0 || diff.decisions.added.length > 0) && (
            <section aria-label="Decisions before and after"><h4 className="font-semibold">Decision recommendations</h4>
              {diff.decisions.resolved.map((r) => <p key={r} className="text-xs text-success-text">No longer needed: {r}</p>)}
              {diff.decisions.added.map((r) => <p key={r} className="text-xs text-destructive-text">New: {r}</p>)}</section>)}
          <section aria-label="Metrics before and after">
            <h4 className="font-semibold">Key metrics</h4>
            <table className="w-full text-xs"><tbody>{diff.metrics.map((m) => (
              <tr key={m.id} className="border-t border-border align-top"><th scope="row" className="py-0.5 pr-1 text-left font-medium">{m.label}</th>
                <td className="text-xs"><span className="tabular-nums">{m.before}</span> → <span className={cx('tabular-nums font-semibold', m.better === true && 'text-success-text', m.better === false && 'text-destructive-text')}>{m.after}</span> {m.better === true ? '▲' : m.better === false ? '▼' : ''}<span className="block text-muted-foreground">{m.why}</span></td></tr>))}</tbody></table>
          </section>
          <Small>Measured on this copy, before and after your changes, with the same analyses. Findings from the live-page audit don’t change until you measure the edited page live (Changes → Measure on the live page). What the changes do for people is a prediction until you test it.</Small>
        </>
      )}
    </div>
  );
}
