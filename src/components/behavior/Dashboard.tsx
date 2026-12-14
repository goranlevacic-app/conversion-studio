import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CTAConfig } from '../../engine/types';
import type { Session, BEvent, DataKind } from '../../behavior/types';
import { aggregate, sessionMetrics, type Aggregate } from '../../behavior/metrics';
import { fmtMs, fmtPct, type CI } from '../../behavior/bstats';
import { friction, resolveFactors, assessments, type Factors, type DimWeights } from '../../behavior/factors';
import { behaviorRecommendations, applyRec, type BehaviorRec } from '../../behavior/recommend';
import { KindBadge, TimeStrip, RateBars, Funnel, SessionTimeline, ReplayView, colorOf } from './charts';
import { Btn, Icon, I, cx } from '../ui';
import { CTAButton } from '../CTAButton';
import { SourceLinks } from '../AnalysisPanel';
import { FACTORS } from '../../behavior/factors';

interface Props {
  variants: CTAConfig[];
  active: CTAConfig;
  sessions: Session[];
  overrides: Record<string, Factors>;
  weights: DimWeights;
  onApplyRec: (c: CTAConfig, label: string) => void;
  onOverride: (variantId: string, f: Factors) => void;
  onDeleteSession: (id: string) => void;
  onRunTest: () => void;
}

function Metric({ label, value, sub, kind, hint }: { label: string; value: ReactNode; sub?: ReactNode; kind: DataKind; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-2.5" title={hint}>
      <div className="flex items-start justify-between gap-1"><span className="text-2xs text-muted-foreground">{label}</span><KindBadge k={kind} /></div>
      <div className="mt-1 text-xl font-bold tabular-nums leading-tight">{value}</div>
      {sub && <div className="text-2xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
const ciText = (c: CI, f: (x: number) => string) => (isFinite(c.lo) ? `95% CI ${f(c.lo)}–${f(c.hi)} · n=${c.n}` : `n=${c.n}`);

export function Dashboard({ variants, active, sessions, overrides, weights, onApplyRec, onOverride, onDeleteSession, onRunTest }: Props) {
  const [filter, setFilter] = useState<string>('all');
  const scoped = filter === 'all' ? sessions : sessions.filter((s) => s.variantId === filter);
  const agg = useMemo(() => aggregate(scoped), [scoped]);
  const target = filter === 'all' ? active : variants.find((v) => v.id === filter) ?? active;
  const f = useMemo(() => resolveFactors(target, overrides[target.id]), [target, overrides]);
  const r = useMemo(() => friction(f, weights), [f, weights]);
  const as = assessments(f, r);
  const varAgg = useMemo(() => variants.map((v) => ({ v, a: aggregate(sessions.filter((s) => s.variantId === v.id)) })), [variants, sessions]);
  const recs = useMemo(() => behaviorRecommendations(target, f, r, filter === 'all' ? aggregate(sessions.filter((s) => s.variantId === target.id)) : agg), [target, f, r, agg, filter, sessions]);
  const [sel, setSel] = useState<string | null>(null);
  const selSession = scoped.find((s) => s.id === sel) ?? null;
  const n = agg.n;
  const timeLabel = n < 25 ? 'geometric mean' : 'median';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-subtle-foreground" htmlFor="dvf">Show</label>
        <select id="dvf" className="h-7 rounded-md border border-border bg-card px-2 text-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All variants ({sessions.length} sessions)</option>
          {variants.map((v) => <option key={v.id} value={v.id}>{v.name} ({sessions.filter((s) => s.variantId === v.id).length})</option>)}
        </select>
        <span className="text-2xs text-muted-foreground">{agg.participants} anonymous participant(s) · times exclude hidden-tab periods · {timeLabel} for times (n{n < 25 ? ' < ' : ' ≥ '}25)</span>
      </div>

      {n === 0 ? (
        <div className="rounded-lg border border-dashed border-border-strong bg-card p-6 text-center">
          <p className="text-base font-semibold">No participant data yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-subtle-foreground">Measured metrics only appear after real people complete the task. Nothing here is simulated. Heuristic assessments below are available now.</p>
          <Btn className="mt-3" variant="primary" onClick={onRunTest}>Set up a participant test</Btn>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Metric kind="measured" label="Time to click / tap" value={fmtMs(agg.timeToActivate.est)} sub={ciText(agg.timeToActivate, fmtMs)} hint="From the CTA becoming ≥50% visible to activation" />
            <Metric kind="measured" label="Action completion time" value={fmtMs(agg.timeToComplete.est)} sub={ciText(agg.timeToComplete, fmtMs)} hint="From activation to completing the follow-up flow" />
            <Metric kind="measured" label="Task completion rate" value={fmtPct(agg.completion.est)} sub={ciText(agg.completion, fmtPct)} />
            <Metric kind="measured" label="Abandonment rate" value={fmtPct(agg.abandonment.est)} sub={ciText(agg.abandonment, fmtPct)} hint="Left the page or cancelled the flow" />
            <Metric kind="measured" label="Sessions with errors" value={fmtPct(agg.errorSessions.est)} sub={`${agg.errorsPerSession.toFixed(2)} errors/session`} hint="Near-misses, repeat clicks, other-action clicks, validation and action errors" />
            <Metric kind="measured" label="Hesitation (proxy)" value={fmtMs(agg.hesitation.est)} sub={`median pause time before click · ${ciText(agg.hesitation, fmtMs)}`} hint="Pauses ≥2s while the CTA was visible. May also be reading or distraction." />
            <Metric kind="reported" label="Decision confidence" value={agg.survey.confidence.n ? `${agg.survey.confidence.mean.toFixed(1)}/7` : '—'} sub={agg.survey.confidence.n ? `SD ${isFinite(agg.survey.confidence.sd) ? agg.survey.confidence.sd.toFixed(1) : '—'} · n=${agg.survey.confidence.n}` : 'No answers yet'} />
            <Metric kind="reported" label="Perceived clarity" value={agg.survey.clarity.n ? `${agg.survey.clarity.mean.toFixed(1)}/7` : '—'} sub={agg.survey.clarity.n ? `SD ${isFinite(agg.survey.clarity.sd) ? agg.survey.clarity.sd.toFixed(1) : '—'} · n=${agg.survey.clarity.n}` : 'No answers yet'} />
          </div>
          {n < 10 && <p className="rounded-md bg-warning-50 px-3 py-1.5 text-2xs text-warning-text border border-warning-200">Small sample (n={n}). Intervals are wide; treat patterns as exploratory.</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-lg border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold">Time to click per variant</h3><KindBadge k="measured" /></div>
              <TimeStrip label="Time to click" groups={varAgg.filter((x) => x.a.n).map((x) => ({ name: x.v.name, values: x.a.raw.timeToActivate, ci: x.a.timeToActivate }))} />
              <p className="text-2xs text-muted-foreground">Dots = sessions; bar = {timeLabel}; line = 95% CI.</p>
            </section>
            <section className="rounded-lg border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold">Completion rate per variant</h3><KindBadge k="measured" /></div>
              <RateBars rows={varAgg.filter((x) => x.a.n).map((x, i) => ({ name: x.v.name, ci: x.a.completion, color: colorOf(i) }))} />
              <h3 className="mb-1 mt-3 text-xs font-semibold">Interaction funnel</h3>
              <Funnel steps={[{ label: 'Saw CTA', value: agg.funnel.exposed }, { label: 'Hovered / approached', value: agg.funnel.hovered }, { label: 'Activated', value: agg.funnel.activated }, { label: 'Completed', value: agg.funnel.completed }]} />
            </section>
          </div>
        </>
      )}

      <section className="rounded-lg border border-border bg-card p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-xs font-semibold">Design assessments: {target.name}</h3><KindBadge k="heuristic" /><span className="text-2xs text-muted-foreground">From the decision-factor model. Not measured.</span></div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          {[['Cognitive friction', as.cognitiveFriction, true], ['Visual discoverability', as.discoverability, false], ['Message clarity', as.clarity, false], ['Perceived risk', as.perceivedRisk, true], ['Interaction difficulty', as.interactionDifficulty, true], ['Contextual relevance', as.contextualRelevance, false]].map(([l, v, bad]) => (
            <div key={String(l)} className="rounded-md bg-card-2 p-2"><p className="text-2xs text-muted-foreground">{l}</p><p className={cx('text-lg font-bold tabular-nums', (bad ? Number(v) > 55 : Number(v) < 45) ? 'text-destructive-text' : 'text-foreground')}>{Number(v)}<span className="text-2xs font-normal text-muted-foreground">/100</span></p></div>
          ))}
        </div>
      </section>

      <Recommendations target={target} recs={recs} onApply={onApplyRec} onOverride={(fp) => onOverride(target.id, { ...(overrides[target.id] ?? {}), ...fp })} />

      {n > 0 && (
        <section className="rounded-lg border border-border bg-card">
          <h3 className="border-b border-border px-3 py-2 text-xs font-semibold">Sessions & decision timeline</h3>
          <div className="grid lg:grid-cols-[260px_minmax(0,1fr)]">
            <ul className="max-h-[420px] overflow-y-auto border-b border-border lg:border-b-0 lg:border-r">
              {[...scoped].sort((a, b) => b.startedAt - a.startedAt).map((s) => { const m = sessionMetrics(s); return (
                <li key={s.id}>
                  <button type="button" onClick={() => setSel(s.id)} aria-current={sel === s.id} className={cx('w-full border-b border-ink-50 px-3 py-2 text-left text-2xs hover:bg-hover focus:outline-none focus-visible:bg-primary-soft', sel === s.id && 'bg-primary-soft')}>
                    <div className="flex justify-between"><span className="font-mono font-medium">{s.participant}</span><span className={cx('rounded px-1', s.outcome === 'completed' ? 'bg-success-100 text-success-text' : s.outcome === 'interrupted' ? 'bg-muted text-subtle-foreground' : 'bg-danger-100 text-destructive-text')}>{s.outcome}</span></div>
                    <div className="text-muted-foreground">{s.variantName} · {s.device.input}{s.device.coarse ? ' (coarse)' : ''} · click {fmtMs(m.timeToActivate)} · {m.errors.total} err</div>
                  </button>
                </li>); })}
            </ul>
            <div className="min-w-0 p-3">{selSession ? <SessionDetail s={selSession} onDelete={() => { onDeleteSession(selSession.id); setSel(null); }} /> : <p className="text-xs text-muted-foreground">Select a session to replay it and inspect individual events.</p>}</div>
          </div>
        </section>
      )}
    </div>
  );
}

function SessionDetail({ s, onDelete }: { s: Session; onDelete: () => void }) {
  const end = s.events[s.events.length - 1]?.t ?? 0;
  const [t, setT] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [ev, setEv] = useState<BEvent | null>(null);
  const m = sessionMetrics(s);
  useEffect(() => { setT(end); setEv(null); setPlaying(false); }, [s.id, end]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setT((x) => { if (x >= end) { setPlaying(false); return end; } return Math.min(end, x + 50); }), 50);
    return () => clearInterval(id);
  }, [playing, end]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-2xs">
        <Btn size="xs" onClick={() => { if (t >= end) setT(0); setPlaying(!playing); }}><Icon d={playing ? I.pause : I.play} size={11} />{playing ? 'Pause' : 'Replay'}</Btn>
        <input aria-label="Replay position" type="range" min={0} max={end} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} className="w-48 accent-primary" />
        <span className="tabular-nums text-subtle-foreground">{fmtMs(t)} / {fmtMs(end)}</span>
        {s.flags.length > 0 && <span className="rounded bg-warning-100 px-1.5 text-warning-text" title="Session flags">{s.flags.join(', ')}</span>}
        <Btn size="xs" variant="danger" className="ml-auto" onClick={onDelete}>Delete session</Btn>
      </div>
      <SessionTimeline s={s} cursor={t} onCursor={(x) => { setPlaying(false); setT(x); }} onSelect={(e) => { setEv(e); setT(e.t); }} selected={ev} />
      <p className="text-2xs text-muted-foreground">Stages: exposure → exploration & consideration → activation → completion. The middle stage is conceptual: it marks elapsed time, not what the participant was thinking.</p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
        <div><ReplayView s={s} t={t} /><p className="mt-1 text-2xs text-muted-foreground">Purple = pointer path (proxy, not gaze), green = presses on the CTA, red = misses or other clicks.</p></div>
        <dl className="space-y-1 text-2xs">
          {ev && <div className="mb-2 rounded bg-primary-soft p-2"><dt className="font-semibold">Selected event</dt><dd>{fmtMs(ev.t)} · {ev.type}{ev.d !== undefined ? ` · ${ev.type === 'idle' ? fmtMs(ev.d) : ev.d}` : ''}{ev.note ? ` · ${ev.note}` : ''}</dd></div>}
          {([['Time to visibility', fmtMs(m.timeToVisible)], ['First interaction', fmtMs(m.timeToFirstInteraction)], ['Time to hover', fmtMs(m.timeToHover)], ['Time to click', fmtMs(m.timeToActivate)], ['Press duration', fmtMs(m.interactionDuration)], ['Hesitation (pauses)', `${fmtMs(m.hesitationMs)} · ${m.hesitationEpisodes} approach/leave`], ['Time to completion', fmtMs(m.timeToComplete)], ['Abandoned after', fmtMs(m.abandonTime)], ['Errors', `${m.errors.total} (miss ${m.errors.nearMiss}, repeat ${m.errors.repeat}, other ${m.errors.other}, validation ${m.errors.validation})`], ['Reversals', String(m.reversals)], ['Hidden-tab time', fmtMs(s.hiddenMs)]] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-right tabular-nums">{v}</dd></div>)}
          {s.survey && Object.keys(s.survey).length > 0 && <div className="mt-2 border-t border-border pt-2"><dt className="font-semibold">Participant answers</dt><dd className="text-subtle-foreground">{Object.entries(s.survey).map(([k, v]) => `${k}: ${v}`).join(' · ')}</dd></div>}
        </dl>
      </div>
    </div>
  );
}

export function Recommendations({ target, recs, onApply, onOverride }: { target: CTAConfig; recs: BehaviorRec[]; onApply: (c: CTAConfig, label: string) => void; onOverride: (f: Factors) => void }) {
  const [open, setOpen] = useState<string | null>(recs[0]?.id ?? null);
  return (
    <section className="rounded-lg border border-border bg-card">
      <h3 className="border-b border-border px-3 py-2 text-xs font-semibold">Optimisation recommendations: {target.name}</h3>
      {recs.length === 0 && <p className="p-3 text-xs text-muted-foreground">No major issues identified by the current rules.</p>}
      <ul>
        {recs.map((r) => {
          const after = r.ctaPatch || r.fullConfig ? applyRec(target, r) : null;
          return (
            <li key={r.id} className="border-b border-ink-50 last:border-0">
              <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-hover focus:outline-none focus-visible:bg-primary-soft">
                <span className={cx('rounded px-1.5 text-2xs font-semibold uppercase', r.confidence === 'high' ? 'bg-success-100 text-success-text' : r.confidence === 'medium' ? 'bg-yellow-100 text-yellow-800' : 'bg-muted text-subtle-foreground')} title="Confidence level">{r.confidence}</span>
                <span className="text-sm font-medium">{r.problem}</span>
                <span className="ml-auto flex gap-1">{[...new Set(r.evidence.map((e) => e.kind))].map((k) => <KindBadge key={k} k={k} />)}</span>
              </button>
              {open === r.id && (
                <div className="grid gap-3 px-3 pb-3 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
                  <dl className="space-y-1.5 text-xs">
                    <div><dt className="font-semibold text-subtle-foreground">Supporting evidence</dt><dd><ul className="list-disc pl-4 text-subtle-foreground">{r.evidence.map((e, i) => <li key={i}><KindBadge k={e.kind} /> {e.text}</li>)}</ul></dd></div>
                    <div><dt className="font-semibold text-subtle-foreground">Affected decision factors</dt><dd className="text-subtle-foreground">{r.factors.map((x) => FACTORS.find((d) => d.id === x)?.label ?? x).join(' · ')}</dd></div>
                    <div><dt className="font-semibold text-subtle-foreground">Suggested improvement</dt><dd>{r.improvement}</dd></div>
                    <div><dt className="font-semibold text-subtle-foreground">Expected qualitative benefit</dt><dd>{r.benefit}</dd></div>
                    <div><dt className="font-semibold text-subtle-foreground">Potential trade-offs</dt><dd className="text-warning-text">{r.tradeoffs}</dd></div>
                    <div className="flex flex-wrap items-center gap-1.5"><dt className="font-semibold text-subtle-foreground">Research</dt><dd className="flex gap-1.5"><SourceLinks ids={r.sources} /></dd></div>
                  </dl>
                  <div className="space-y-2">
                    {after ? (
                      <>
                        <p className="text-2xs font-semibold text-subtle-foreground">Before / after preview (interactive)</p>
                        <div className="grid grid-cols-2 gap-2">
                          {[['Before', target], ['After', after]].map(([l, c]) => <div key={String(l)} className="min-w-0 rounded-md border border-border p-2" style={{ background: (c as CTAConfig).visual.surfaceBg }}><p className="mb-1 text-2xs font-semibold uppercase text-muted-foreground">{String(l)}</p><div className="origin-top-left scale-[0.85]"><CTAButton config={c as CTAConfig} /></div></div>)}
                        </div>
                        <Btn size="xs" variant="primary" onClick={() => onApply(after, `Applied: ${r.improvement.slice(0, 40)}…`)}>Apply to {target.name}</Btn>
                      </>
                    ) : r.factorPatch ? (
                      <>
                        <p className="text-2xs font-semibold text-subtle-foreground">Flow change (not part of the button)</p>
                        <ul className="text-2xs text-subtle-foreground">{Object.entries(r.factorPatch).map(([k, v]) => <li key={k}>{FACTORS.find((d) => d.id === k)?.label}: <strong>{String(v)}</strong></li>)}</ul>
                        <Btn size="xs" onClick={() => onOverride(r.factorPatch!)}>Model this change in the factor simulator</Btn>
                      </>
                    ) : <p className="text-2xs text-muted-foreground">Investigate with participants. There’s no automatic change for this one.</p>}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export type { Aggregate };
