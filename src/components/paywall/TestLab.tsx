// Test workspace: (1) behaviour sessions with real participants on two versions, and
// (2) real-traffic results imported from analytics / payment exports, compared with the
// tool's estimates. Nothing here is simulated: empty means no data yet.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Paywall, Measured } from '../../paywall/types';
import { evaluatePaywall } from '../../paywall/scoring';
import { PaywallPreview, DEVICE_WIDTH } from './PaywallPreview';
import { nextArm, summarizeArm, readStudy, sessionsCSV, parseCSV, aggregate, guessMapping, spearman, studyDesigns, studyArms, checkHypothesis, studyFunnel, whereStopped, topPaths, tapTargets, studyReport, studyRecommendations, HYP_METRIC_LABEL, ARM_LETTERS, type Study, type StudySession, type Arm, type Outcome, type Mapping, type Tap, type Hypothesis, type HypMetric } from '../../paywall/testing';
import { wilson, fmtMs } from '../../behavior/bstats';
import { compare, sampleSize } from '../../engine/stats';
import { uid } from '../../engine/defaults';
import { download } from '../../lib/download';
import { Btn, Modal, Select, Text, Tabs, Icon, I, cx, WIDTH } from '../ui';
import { HypothesisFields } from '../HypothesisFields';
import { NEW_STUDY_FLAG } from '../../decisions/tests';
import { openDecisionsTab } from '../decisions/shared';
import { persist } from '../../lib/persist';
import { useOnSynced } from '../../cloud/onSynced';
import { inProject, useActiveProject } from '../../project/store';

const KEY = 'conversion-studio/studies/v1';
const loadStudies = (): Study[] => { try { const s = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(s) ? s : []; } catch { return []; } };
const pct = (x: number, d = 0) => (isFinite(x) ? `${(x * 100).toFixed(d)}%` : '—');
const DEFAULT_TASK = 'Your team of 5 people wants to use this product. Choose the plan that fits best and start it, as you would for real.';

function useStudies() {
  const [studies, setStudies] = useState<Study[]>(loadStudies);
  useOnSynced('study', () => setStudies(loadStudies()));
  useEffect(() => { persist(KEY, JSON.stringify(studies)); }, [studies]);
  return [studies, setStudies] as const;
}

export function TestLab({ items, active, updateById, flash, onDuplicate }: { items: Paywall[]; active: Paywall; updateById: (id: string, fn: (p: Paywall) => Paywall) => void; flash: (m: string) => void; onDuplicate?: (id: string, suffix?: string) => string }) {
  const [tab, setTab] = useState<'people' | 'live'>('people');
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3"><Tabs label="Test type" value={tab} onChange={setTab} tabs={[{ id: 'people', label: 'Test with people' }, { id: 'live', label: 'Live results' }]} /><button type="button" onClick={() => openDecisionsTab('tests')} className="ml-auto py-1.5 text-xs font-medium text-primary-text hover:underline">All tests in this project, in Decisions → Tests</button></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(WIDTH.working, 'p-4')}>
          {tab === 'people' ? <PeopleTab items={items} active={active} flash={flash} onDuplicate={onDuplicate} /> : <LiveTab items={items} active={active} updateById={updateById} flash={flash} />}
        </div>
      </div>
    </div>
  );
}

// ====================================================================== people

function PeopleTab({ items, active, flash, onDuplicate }: { items: Paywall[]; active: Paywall; flash: (m: string) => void; onDuplicate?: (id: string, suffix?: string) => string }) {
  const [allStudies, setStudies] = useStudies();
  const ws = useActiveProject();
  const studies = allStudies.filter((s) => inProject(s, ws.id));
  const [sel, setSel] = useState<string>(studies[0]?.id ?? '');
  const [creating, setCreating] = useState(() => { let flag = false; try { flag = sessionStorage.getItem(NEW_STUDY_FLAG) === '1'; sessionStorage.removeItem(NEW_STUDY_FLAG); } catch { /* storage off */ } return flag || !studies.length; });
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<null | 'delete-study' | string>(null);
  const study = studies.find((s) => s.id === sel) ?? null;
  const opts = items.map((x) => ({ value: x.id, label: x.name }));
  const [draft, setDraft] = useState({ name: 'Plan choice study', ids: [active.id, items.find((x) => x.id !== active.id)?.id ?? active.id], task: DEFAULT_TASK });
  const [hyp, setHyp] = useState<Hypothesis>({ change: '', arm: 'B', metric: 'completion', direction: 'higher', reason: '' });
  const dupes = new Set(draft.ids).size !== draft.ids.length;

  const save = (s: Study) => setStudies((all) => all.map((x) => (x.id === s.id ? s : x)));
  const create = () => {
    const s: Study = { id: uid(), name: draft.name.trim() || 'Study', aId: draft.ids[0], bId: draft.ids[1], designIds: draft.ids, task: draft.task.trim() || DEFAULT_TASK, hypothesis: hyp.change.trim() ? { ...hyp, arm: draft.ids.length > ARM_LETTERS.indexOf(hyp.arm as 'A') ? hyp.arm : 'B' } : undefined, createdAt: Date.now(), sessions: [], projectId: ws.id };
    setStudies((all) => [...all, s]); setSel(s.id); setCreating(false); flash('Study created');
  };

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground">Test with people</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-subtle-foreground">Hand this device to a participant (or share your screen). Each person sees one version of the working prototype, chosen to keep all versions balanced, and gets a realistic task. The app records what they do, how long it takes, which plan they pick, and how easy and confident it felt. Results stay in this browser.</p>
      </header>

      <div className="flex flex-wrap items-end gap-2">
        {studies.length > 0 && <div className="w-64"><Select label="Study" value={sel} onChange={(v) => { setSel(v); setCreating(false); }} options={studies.map((s) => ({ value: s.id, label: `${s.name} (${s.sessions.length})` }))} /></div>}
        <Btn onClick={() => setCreating(true)}><Icon d={I.plus} size={12} /> New study</Btn>
      </div>

      {creating && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h3 className="text-base font-semibold">New study</h3>
          {items.length < 2 && <p className="rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">You have one design. Make a copy for each version below, then change one thing in each copy in Design.</p>}
          <Text label="Study name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
          <div className="grid gap-3 md:grid-cols-4">
            {draft.ids.map((id, i) => (
              <div key={i} className="flex items-end gap-1">
                <div className="min-w-0 flex-1"><Select label={`Version ${ARM_LETTERS[i]}${i === 0 ? ' (control)' : ''}`} value={id} onChange={(v) => setDraft({ ...draft, ids: draft.ids.map((x, j) => (j === i ? v : x)) })} options={opts} /></div>
                {i >= 2 && <Btn variant="ghost" size="xs" aria-label={`Remove version ${ARM_LETTERS[i]}`} onClick={() => setDraft({ ...draft, ids: draft.ids.filter((_, j) => j !== i) })}><Icon d={I.trash} size={12} /></Btn>}
              </div>
            ))}
            {draft.ids.length < 4 && <div className="flex items-end"><Btn onClick={() => setDraft({ ...draft, ids: [...draft.ids, items.find((x) => !draft.ids.includes(x.id))?.id ?? active.id] })}><Icon d={I.plus} size={12} /> Add version</Btn></div>}
          </div>
          {draft.ids.length > 2 && <p className="text-xs text-muted-foreground">Multivariate study: each version is compared with A, with a Bonferroni correction so testing several versions doesn’t inflate false positives. You need more participants: at least 5 per version.</p>}
          {dupes && (
            <div role="status" className="flex flex-wrap items-center gap-2 rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">
              <span className="flex-1">Each version must be a different design.</span>
              {onDuplicate && <Btn size="xs" variant="primary" onClick={() => { const ids = draft.ids.map((id, i) => (i > 0 && draft.ids.indexOf(id) < i ? onDuplicate(id, ARM_LETTERS[i]) : id)); setDraft({ ...draft, ids }); }}>Make copies for the repeated versions</Btn>}
            </div>
          )}
          <Text label="Task shown to the participant" multiline value={draft.task} onChange={(v) => setDraft({ ...draft, task: v })} hint="Describe a goal, not the steps. Don’t mention button labels or which plan to pick." />
          <HypothesisFields change={hyp.change} onChange={(v) => setHyp({ ...hyp, change: v })} because={hyp.reason} onBecause={(v) => setHyp({ ...hyp, reason: v })}
            placeholders={{ change: 'show the annual price per month', because: 'the yearly total feels expensive at first glance' }}
            who={<Select label="for… (version)" value={hyp.arm} onChange={(v) => setHyp({ ...hyp, arm: v })} options={draft.ids.slice(1).map((_, i) => ({ value: ARM_LETTERS[i + 1], label: `version ${ARM_LETTERS[i + 1]}` }))} />}
            then={<div className="grid grid-cols-2 gap-2"><Select label="then…" value={hyp.metric} onChange={(v) => setHyp({ ...hyp, metric: v as HypMetric })} options={(Object.keys(HYP_METRIC_LABEL) as HypMetric[]).map((m) => ({ value: m, label: HYP_METRIC_LABEL[m] }))} /><Select label="will be" value={hyp.direction} onChange={(v) => setHyp({ ...hyp, direction: v as 'higher' | 'lower' })} options={[{ value: 'higher', label: 'higher than A' }, { value: 'lower', label: 'lower than A' }]} /></div>}
            preview={{ who: `version ${hyp.arm}`, then: `${HYP_METRIC_LABEL[hyp.metric]} will be ${hyp.direction} than A` }} />
          <p className="-mt-1 text-2xs text-muted-foreground">Optional; write it before testing. The app checks it against the sessions and says whether it was supported, contradicted or inconclusive. The study is listed with every other test in Decisions → Tests.</p>
          <div className="flex gap-2"><Btn variant="primary" onClick={create} disabled={dupes}>Create study</Btn>{studies.length > 0 && <Btn variant="ghost" onClick={() => setCreating(false)}>Cancel</Btn>}</div>
        </section>
      )}

      {study && !creating && (
        <StudyView study={study} items={items} onRun={() => setRunning(true)} onExport={async () => flash(await download(`${study.name.replace(/\W+/g, '-').toLowerCase()}-sessions.csv`, sessionsCSV(study), 'text/csv'))} onReport={async () => flash(await download(`${study.name.replace(/\W+/g, '-').toLowerCase()}-report.md`, studyReport(study, (id) => items.find((x) => x.id === id)?.name ?? 'Deleted design'), 'text/markdown'))} onDeleteSession={(id) => setConfirm(id)} onDeleteStudy={() => setConfirm('delete-study')} />
      )}

      {running && study && (
        <ParticipantRun study={study} items={items} onSave={(sess) => save({ ...study, sessions: [...study.sessions, sess] })} onClose={() => setRunning(false)} />
      )}
      {confirm && study && (
        <Modal title={confirm === 'delete-study' ? `Delete “${study.name}”?` : 'Delete this session?'} onClose={() => setConfirm(null)} footer={<><Btn onClick={() => setConfirm(null)}>Cancel</Btn><Btn variant="danger" onClick={() => {
          if (confirm === 'delete-study') { setStudies((all) => all.filter((x) => x.id !== study.id)); setSel(studies.find((x) => x.id !== study.id)?.id ?? ''); flash('Study deleted'); }
          else { save({ ...study, sessions: study.sessions.filter((x) => x.id !== confirm) }); flash('Session deleted'); }
          setConfirm(null);
        }}>Delete</Btn></>}>
          {confirm === 'delete-study' ? `This removes the study and its ${study.sessions.length} session(s) from this browser. Export the CSV first if you need it.` : 'This session will be removed from the results.'}
        </Modal>
      )}
    </div>
  );
}

function StudyView({ study, items, onRun, onExport, onReport, onDeleteSession, onDeleteStudy }: { study: Study; items: Paywall[]; onRun: () => void; onExport: () => void; onReport: () => void; onDeleteSession: (id: string) => void; onDeleteStudy: () => void }) {
  const arms = studyArms(study), ids = studyDesigns(study);
  const S = arms.map((a) => summarizeArm(study, a));
  const v = readStudy(study);
  const h = checkHypothesis(study);
  const name = (id: string) => items.find((x) => x.id === id)?.name ?? 'Deleted design';
  const missing = ids.some((id) => !items.some((x) => x.id === id));
  const [view, setView] = useState<'summary' | 'journeys' | 'heatmap'>('summary');
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold">{study.name}</div>
          <div className="text-xs text-muted-foreground">{arms.map((a, i) => `${a}: ${name(ids[i])}`).join(' · ')} · {study.sessions.length} session{study.sessions.length === 1 ? '' : 's'}</div>
          <div className="mt-1 text-xs text-subtle-foreground">Task: “{study.task}”</div>
        </div>
        <Btn variant="primary" onClick={onRun} disabled={missing}><Icon d="M8 5v14l11-7z" size={12} /> Run a session</Btn>
        <Btn onClick={onReport} disabled={!study.sessions.length}><Icon d={I.download} size={12} /> Report</Btn>
        <Btn onClick={onExport} disabled={!study.sessions.length}><Icon d={I.download} size={12} /> CSV</Btn>
        <Btn variant="ghost" onClick={onDeleteStudy} aria-label="Delete study"><Icon d={I.trash} size={13} /></Btn>
      </div>
      {missing && <p className="rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">One of this study’s designs was deleted, so no new sessions can be run.</p>}
      {study.hypothesis?.change && (
        <div className="rounded-xl border border-border bg-card p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">Hypothesis</h3>{h && <span className={cx('rounded-full px-2 py-0.5 text-2xs font-semibold', h.status === 'supported' ? 'bg-emerald-100 text-emerald-900' : h.status === 'contradicted' ? 'bg-danger-100 text-destructive-text' : 'bg-muted text-subtle-foreground')}>{h.status === 'not-enough' ? 'Not enough data' : h.status[0].toUpperCase() + h.status.slice(1)}</span>}</div>
          <p className="mt-1 text-subtle-foreground">If we {study.hypothesis.change} (version {study.hypothesis.arm}), then {HYP_METRIC_LABEL[study.hypothesis.metric]} will be {study.hypothesis.direction} than A{study.hypothesis.reason ? `, because ${study.hypothesis.reason}` : ''}.</p>
          {h && <p className="mt-1 text-subtle-foreground">{h.text}</p>}
        </div>
      )}

      {!study.sessions.length ? (
        <div className="rounded-xl border border-dashed border-border-strong p-6 text-center text-sm text-muted-foreground">No sessions yet. Press <strong>Run a session</strong> with your first participant. 5 people per version usually reveal the biggest problems.</div>
      ) : (
        <>
          <Tabs label="Results view" value={view} onChange={setView} tabs={[{ id: 'summary', label: 'Summary' }, { id: 'journeys', label: 'Journeys & drop-off' }, { id: 'heatmap', label: 'Click & tap map' }]} />
          {view === 'summary' && <>
          <div className={cx('grid gap-3', arms.length > 2 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2')}>
            {S.map((s, i) => (
              <div key={s.arm} className="rounded-xl border border-border bg-card p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">Version {s.arm}: {name(ids[i])}</h3><span className="text-2xs text-muted-foreground">n = {s.n}</span></div>
                {s.n === 0 ? <p className="text-xs text-muted-foreground">No sessions on this version yet. The next participant will see it.</p> : <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-muted-foreground">Completed</dt><dd>{s.completed}/{s.n} · {pct(s.completion.est)} <span className="text-muted-foreground">({pct(s.completion.lo)}–{pct(s.completion.hi)})</span></dd>
                  <dt className="text-muted-foreground">Median time</dt><dd>{fmtMs(s.time.est)}{isFinite(s.time.lo) && <span className="text-muted-foreground"> ({fmtMs(s.time.lo)}–{fmtMs(s.time.hi)})</span>}</dd>
                  <dt className="text-muted-foreground">Errors per session</dt><dd>{isFinite(s.errorsMean) ? s.errorsMean.toFixed(1) : '—'}</dd>
                  <dt className="text-muted-foreground">Declined / gave up</dt><dd>{s.declined} / {s.gaveUp}</dd>
                  <dt className="text-muted-foreground">Ease (median, 1–7)</dt><dd>{isFinite(s.ease) ? s.ease : '—'}</dd>
                  <dt className="text-muted-foreground">Confidence (median, 1–7)</dt><dd>{isFinite(s.confidence) ? s.confidence : '—'}</dd>
                  <dt className="text-muted-foreground">Plans chosen</dt><dd>{Object.entries(s.plans).map(([k, n]) => `${k} ${n}`).join(', ') || '—'}</dd>
                </dl>}
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-border bg-card p-3">
            <h3 className="mb-1.5 text-sm font-semibold">What the sessions say</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-subtle-foreground">{v.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            <h3 className="mb-1.5 mt-3 text-sm font-semibold">What to do next</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-subtle-foreground">{studyRecommendations(study).map((l) => <li key={l}>{l}</li>)}</ul>
            <p className="mt-2 text-2xs text-muted-foreground">Ranges are 95% intervals (Wilson for rates, bootstrap for medians). Tests: Fisher exact for completion, Mann–Whitney for time and ease{arms.length > 2 ? ', each version against A with a Bonferroni correction' : ''}. Measured with real participants in this browser.</p>
          </div>
          <details className="rounded-xl border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-semibold">All sessions ({study.sessions.length})</summary>
            <table className="mt-2 w-full text-xs">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">When</th><th className="font-medium">Version</th><th className="font-medium">Outcome</th><th className="font-medium">Plan</th><th className="font-medium">Time</th><th className="font-medium">Errors</th><th className="font-medium">Ease</th><th className="font-medium">Conf.</th><th /></tr></thead>
              <tbody>{study.sessions.slice().reverse().map((x) => (
                <tr key={x.id} className="border-t border-border">
                  <td className="py-1">{new Date(x.startedAt).toLocaleString()}</td><td>{x.arm}</td><td>{x.outcome}</td><td>{x.plan ?? '—'}</td><td>{fmtMs(x.durationMs)}</td><td>{x.errors}</td><td>{x.ease ?? '—'}</td><td>{x.confidence ?? '—'}</td>
                  <td className="text-right"><button type="button" className="text-muted-foreground hover:text-destructive-text" aria-label="Delete session" onClick={() => onDeleteSession(x.id)}><Icon d={I.trash} size={12} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </details>
          </>}
          {view === 'journeys' && <Journeys study={study} arms={arms} />}
          {view === 'heatmap' && <Heatmap study={study} items={items} />}
        </>
      )}
    </section>
  );
}

function Journeys({ study, arms }: { study: Study; arms: Arm[] }) {
  return (
    <div className={cx('grid gap-3', arms.length > 2 ? 'md:grid-cols-2' : 'md:grid-cols-2')}>
      {arms.map((a) => {
        const f = studyFunnel(study, a), w = whereStopped(study, a), paths = topPaths(study, a);
        const top = f[0]?.n || 1;
        return (
          <section key={a} className="space-y-3 rounded-xl border border-border bg-card p-3" aria-label={`Journeys for version ${a}`}>
            <h3 className="text-sm font-semibold">Version {a}</h3>
            <div>
              <div className="mb-1 text-xs font-semibold text-subtle-foreground">Funnel</div>
              <ol className="space-y-1">{f.map((r, i) => {
                const drop = i > 0 && f[i - 1].n ? (f[i - 1].n - r.n) / f[i - 1].n : 0;
                return (
                  <li key={r.label} className="text-xs">
                    <div className="flex justify-between gap-2"><span>{r.label}</span><span className="tabular-nums text-subtle-foreground">{r.n}{i > 0 && drop > 0 && <span className={cx('ml-1.5', drop >= 0.3 ? 'font-semibold text-destructive-text' : 'text-muted-foreground')}>−{Math.round(drop * 100)}%</span>}</span></div>
                    <div className="mt-0.5 h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${(r.n / top) * 100}%` }} /></div>
                  </li>
                );
              })}</ol>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-subtle-foreground">Where people stopped</div>
              {w.length ? <ul className="space-y-0.5 text-xs">{w.map((r) => <li key={r.label} className="flex justify-between gap-2"><span>{r.label}</span><span className="tabular-nums">{r.n}</span></li>)}</ul> : <p className="text-xs text-muted-foreground">Everyone completed.</p>}
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-subtle-foreground">Most common paths</div>
              <ul className="space-y-1 text-xs leading-snug text-subtle-foreground">{paths.map((p) => <li key={p.path}><span className="font-semibold tabular-nums">{p.n}×</span> {p.path}</li>)}</ul>
            </div>
          </section>
        );
      })}
      <p className="text-2xs text-muted-foreground md:col-span-2">Built from the clicks recorded in each session. Steps appear in the order participants reached them. With small numbers, read drop-off as “where to look”, not as a rate.</p>
    </div>
  );
}

function Heatmap({ study, items }: { study: Study; items: Paywall[] }) {
  const arms = studyArms(study), ids = studyDesigns(study);
  const [arm, setArm] = useState<Arm>('A');
  const [device, setDevice] = useState<'desktop' | 'mobile'>(() => (study.sessions.some((x) => x.device === 'desktop') ? 'desktop' : 'mobile'));
  const [stageKey, setStageKey] = useState('paywall:0');
  const [stage, stepStr] = stageKey.split(':') as [Tap['stage'], string];
  const step = Number(stepStr);
  const design = items.find((x) => x.id === ids[arms.indexOf(arm)]);
  const sessions = study.sessions.filter((x) => x.arm === arm && x.device === device);
  const all = sessions.flatMap((x) => x.taps ?? []);
  const taps = all.filter((t) => t.stage === stage && (stage !== 'checkout' || t.step === step));
  const stages = [...new Set(all.map((t) => `${t.stage}:${t.stage === 'checkout' ? t.step : 0}`))].sort();
  const targets = tapTargets({ ...study, sessions }, arm, stage, step).slice(0, 8);
  const box = useRef<HTMLDivElement>(null);
  const [bw, setBw] = useState(600);
  useEffect(() => { const el = box.current; if (!el || typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(() => setBw(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, []);
  const W = DEVICE_WIDTH[device];
  const scale = Math.min(1, bw / W);
  const label = (k: string) => { const [st, n] = k.split(':'); return st === 'checkout' ? `Checkout step ${Number(n) + 1}` : st === 'paywall' ? 'Paywall' : st === 'success' ? 'Confirmation' : 'Dismissed'; };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-48"><Select label="Version" value={arm} onChange={setArm} options={arms.map((a, i) => ({ value: a, label: `${a}: ${items.find((x) => x.id === ids[i])?.name ?? 'Deleted'}` }))} /></div>
        <div className="w-36"><Select label="Device" value={device} onChange={(v) => setDevice(v as 'desktop' | 'mobile')} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'mobile', label: 'Mobile' }]} /></div>
        <div className="w-48"><Select label="Screen" value={stageKey} onChange={setStageKey} options={(stages.length ? stages : ['paywall:0']).map((k) => ({ value: k, label: label(k) }))} /></div>
        <span className="pb-2 text-xs text-muted-foreground">{taps.length} click{taps.length === 1 ? '' : 's'} from {sessions.length} session{sessions.length === 1 ? '' : 's'}</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_240px]">
        <div ref={box} className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted p-0">
          {design ? (
            <div style={{ width: W * scale }} className="mx-auto">
              <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: W, position: 'relative' }}>
                <div aria-hidden style={{ pointerEvents: 'none' }}><PaywallPreview key={`${design.id}${stageKey}${device}`} paywall={design} device={device} annotate={false} initial={{ stage: stage === 'declined' ? 'declined' : stage, step }} /></div>
                <svg role="img" aria-label={`Click map: ${taps.length} clicks`} width={W} height="100%" style={{ position: 'absolute', inset: 0, height: '100%', overflow: 'visible' }}>
                  <defs><radialGradient id="hm"><stop offset="0" stopColor="#ef4444" stopOpacity="0.55" /><stop offset="1" stopColor="#ef4444" stopOpacity="0" /></radialGradient></defs>
                  {taps.map((t, i) => <circle key={i} cx={t.x} cy={t.y} r={28} fill="url(#hm)" />)}
                  {taps.map((t, i) => <circle key={`d${i}`} cx={t.x} cy={t.y} r={3} fill="#b91c1c" />)}
                </svg>
              </div>
            </div>
          ) : <p className="p-6 text-xs text-muted-foreground">This version’s design was deleted.</p>}
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <h3 className="mb-1.5 text-sm font-semibold">Most clicked</h3>
          {targets.length ? <ol className="space-y-1 text-xs">{targets.map((t) => <li key={t.target} className="flex justify-between gap-2"><span className="min-w-0 truncate">{t.target}</span><span className="tabular-nums">{t.n}</span></li>)}</ol> : <p className="text-xs text-muted-foreground">No clicks recorded on this screen. Sessions run before this feature have no click positions.</p>}
          <p className="mt-2 text-2xs text-muted-foreground">Clicks on non-interactive areas (text, prices, images) often mean people expected them to do something.</p>
        </div>
      </div>
    </div>
  );
}

function Scale({ label, value, onChange, low, high }: { label: string; value?: number; onChange: (v: number) => void; low: string; high: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-lg font-semibold text-foreground">{label}</legend>
      <div role="radiogroup" className="grid w-full max-w-[344px] grid-cols-7 gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)} className={cx('aspect-square min-h-[44px] w-full rounded-lg border text-lg font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', value === n ? 'border-primary bg-primary text-white' : 'border-border-strong bg-white text-foreground hover:bg-hover')}>{n}</button>
        ))}
      </div>
      <div className="flex w-full max-w-[344px] justify-between text-xs text-muted-foreground"><span>{low}</span><span>{high}</span></div>
    </fieldset>
  );
}

/** Full-screen participant flow: consent → task → prototype → two questions → thanks. */
function ParticipantRun({ study, items, onSave, onClose }: { study: Study; items: Paywall[]; onSave: (s: StudySession) => void; onClose: () => void }) {
  const [phase, setPhase] = useState<'consent' | 'task' | 'run' | 'questions' | 'done'>('consent');
  const [arm, setArm] = useState<Arm>(() => nextArm(study));
  const [ease, setEase] = useState<number>();
  const [conf, setConf] = useState<number>();
  const rec = useRef({ start: 0, hidden: 0, hiddenAt: 0, events: [] as { t: number; e: string }[], taps: [] as Tap[], outcome: 'gave-up' as Outcome, plan: undefined as string | undefined, end: 0 });
  const design = items.find((x) => x.id === studyDesigns(study)[studyArms(study).indexOf(arm)]);
  const device: 'desktop' | 'mobile' = window.innerWidth < 760 ? 'mobile' : 'desktop';
  const [w, setW] = useState(window.innerWidth);

  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('aria-hidden', 'true'); root?.setAttribute('inert', '');
    const vis = () => { const r = rec.current; if (document.hidden) r.hiddenAt = performance.now(); else if (r.hiddenAt) { r.hidden += performance.now() - r.hiddenAt; r.hiddenAt = 0; } };
    const rs = () => setW(window.innerWidth);
    document.addEventListener('visibilitychange', vis); window.addEventListener('resize', rs);
    return () => { root?.removeAttribute('aria-hidden'); root?.removeAttribute('inert'); document.removeEventListener('visibilitychange', vis); window.removeEventListener('resize', rs); };
  }, []);

  const finish = (outcome: Outcome, plan?: string) => {
    const r = rec.current;
    if (r.end) return;
    r.end = performance.now(); r.outcome = outcome; r.plan = plan;
    window.setTimeout(() => setPhase('questions'), outcome === 'completed' ? 900 : 0);
  };
  const onEvent = (e: string) => {
    const r = rec.current;
    if (r.end) return;
    r.events.push({ t: Math.round(performance.now() - r.start - r.hidden), e });
    if (e.startsWith('complete:')) finish('completed', e.slice(9));
    else if (e === 'decline') finish('declined');
  };
  const saveAndThank = () => {
    const r = rec.current;
    onSave({ id: uid(), arm, designId: design!.id, designName: design!.name, startedAt: Date.now() - (r.end - r.start), durationMs: Math.max(0, r.end - r.start - r.hidden), outcome: r.outcome, plan: r.plan, errors: r.events.filter((x) => x.e.startsWith('error:')).length, steps: r.events.filter((x) => x.e.startsWith('step:')).length, events: r.events, taps: r.taps, ease, confidence: conf, device });
    setPhase('done');
  };
  const again = () => { rec.current = { start: 0, hidden: 0, hiddenAt: 0, events: [], taps: [], outcome: 'gave-up', plan: undefined, end: 0 }; setEase(undefined); setConf(undefined); setArm(nextArm({ ...study, sessions: [...study.sessions] })); setPhase('consent'); };

  // On a phone the prototype fills the screen edge to edge; on larger screens it sits centred with a margin.
  const scale = device === 'mobile' ? Math.min(1, w / DEVICE_WIDTH.mobile) : Math.min(1, (w - 24) / DEVICE_WIDTH[device]);
  /** Record where the participant clicked, in unscaled prototype pixels, and what they clicked. */
  const onTap = (ev: React.PointerEvent<HTMLDivElement>) => {
    const r = rec.current; if (r.end || !r.start) return;
    const root = ev.currentTarget.querySelector<HTMLElement>('[data-stage]'); if (!root) return;
    const b = root.getBoundingClientRect();
    const hit = (ev.target as HTMLElement).closest('button,a,input,select,label,[role]') as HTMLElement | null;
    const el = hit && root.contains(hit) ? hit : null;
    const target = el ? (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 48) : '';
    r.taps.push({ x: Math.round((ev.clientX - b.left) / scale), y: Math.round((ev.clientY - b.top) / scale), stage: (root.dataset.stage as Tap['stage']) ?? 'paywall', step: Number(root.dataset.step ?? 0), target, t: Math.round(performance.now() - r.start - r.hidden) });
  };
  const card = 'mx-3 mt-[8vh] max-w-lg rounded-2xl bg-white p-5 text-foreground shadow-lg sm:mx-auto sm:p-7';
  const stopBtn = <button type="button" onClick={onClose} aria-label="Stop session (facilitator)" title="Stop session (facilitator)" className="grid h-11 w-11 flex-none place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"><Icon d="M6 6l12 12M18 6L6 18" size={16} /></button>;
  return createPortal(
    <div className="theme-light fixed inset-0 z-[80] overflow-y-auto overscroll-contain bg-[#eceef3] pb-[env(safe-area-inset-bottom)] font-sans" role="dialog" aria-modal="true" aria-label="Participant session">
      {phase !== 'run' && <div className="fixed right-2 top-[max(8px,env(safe-area-inset-top))] z-10">{stopBtn}</div>}
      {phase === 'consent' && (
        <div className={card}>
          <h2 className="text-2xl font-semibold">Thanks for helping</h2>
          <p className="mt-2 text-base leading-relaxed text-subtle-foreground">We’re testing a design, not you. You’ll get a short task on a prototype, then two quick questions. It takes about two minutes.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-subtle-foreground">
            <li>We record where you click inside the prototype, timings and your answers.</li>
            <li>We don’t record your name, your screen outside the prototype, audio or video.</li>
            <li>The prototype takes no real payment. Any details you type are not stored.</li>
            <li>You can stop at any time.</li>
          </ul>
          <div className="mt-5 flex gap-2"><button type="button" autoFocus className="h-10 rounded-lg bg-primary px-4 text-base font-semibold text-white" onClick={() => setPhase('task')}>I agree, continue</button><button type="button" className="h-10 rounded-lg border border-border-strong px-4 text-base" onClick={onClose}>No thanks</button></div>
        </div>
      )}
      {phase === 'task' && (
        <div className={card}>
          <div className="text-xs font-semibold uppercase tracking-wide text-primary-text">Your task</div>
          <p className="mt-2 text-xl leading-relaxed">{study.task}</p>
          <p className="mt-3 text-sm text-muted-foreground">Do what you would normally do. If you wouldn’t buy, that’s fine too. There’s a button to stop at the top.</p>
          <button type="button" autoFocus className="mt-5 h-10 rounded-lg bg-primary px-4 text-base font-semibold text-white" onClick={() => { rec.current.start = performance.now(); setPhase('run'); }}>Start</button>
        </div>
      )}
      {phase === 'run' && design && (
        <div className="pb-10">
          <div className="sticky top-0 z-[5] flex items-center gap-2 border-b border-border bg-white/95 px-3 pb-1.5 pt-[max(6px,env(safe-area-inset-top))] text-sm text-subtle-foreground backdrop-blur sm:gap-3 sm:px-4">
            <details className="min-w-0 flex-1">
              <summary className="line-clamp-2 cursor-pointer list-none"><strong>Task:</strong> {study.task}</summary>
              <p className="mt-1 text-sm">{study.task}</p>
            </details>
            <button type="button" className="h-11 flex-none rounded-lg border border-border-strong bg-white px-3 text-sm font-medium" onClick={() => finish('gave-up')}>I’d stop here</button>
            {stopBtn}
          </div>
          <div className={cx('flex justify-center', device === 'mobile' ? 'mt-0' : 'mt-4')}>
            <div style={{ width: DEVICE_WIDTH[device] * scale }}><div onPointerDownCapture={onTap} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: DEVICE_WIDTH[device] }} className={device === 'mobile' ? '' : 'shadow-md'}><PaywallPreview paywall={design} device={device} annotate={false} onEvent={onEvent} /></div></div>
          </div>
        </div>
      )}
      {phase === 'questions' && (
        <div className={card}>
          <div className="space-y-6">
            <Scale label="Overall, how easy or difficult was this task?" value={ease} onChange={setEase} low="Very difficult" high="Very easy" />
            <Scale label="How confident are you that you picked the right option for you?" value={conf} onChange={setConf} low="Not at all" high="Completely" />
          </div>
          <button type="button" disabled={!ease || !conf} className="mt-6 h-10 rounded-lg bg-primary px-4 text-base font-semibold text-white disabled:opacity-40" onClick={saveAndThank}>Finish</button>
        </div>
      )}
      {phase === 'done' && (
        <div className={card}>
          <h2 className="text-2xl font-semibold">Thank you!</h2>
          <p className="mt-2 text-base text-subtle-foreground">Your answers have been saved. Please hand the device back.</p>
          <div className="mt-5 flex gap-2"><button type="button" className="h-10 rounded-lg bg-primary px-4 text-base font-semibold text-white" onClick={again}>Next participant</button><button type="button" className="h-10 rounded-lg border border-border-strong px-4 text-base" onClick={onClose}>Back to results</button></div>
        </div>
      )}
    </div>,
    document.body,
  );
}

// ====================================================================== live results

function LiveTab({ items, active, updateById, flash }: { items: Paywall[]; active: Paywall; updateById: (id: string, fn: (p: Paywall) => Paywall) => void; flash: (m: string) => void }) {
  const [editing, setEditing] = useState<Paywall | null>(null);
  const [importing, setImporting] = useState(false);
  const est = useMemo(() => Object.fromEntries(items.map((p) => [p.id, evaluatePaywall(p).overall])), [items]);
  const withData = items.filter((p) => p.measured && p.measured.visitors > 0);
  const rho = withData.length >= 3 ? spearman(withData.map((p) => est[p.id]), withData.map((p) => p.measured!.conversions / p.measured!.visitors)) : NaN;
  const [cmp, setCmp] = useState<{ a: string; b: string }>({ a: withData[0]?.id ?? '', b: withData[1]?.id ?? '' });
  const A = withData.find((p) => p.id === cmp.a), B = withData.find((p) => p.id === cmp.b);
  const c = A && B && A.id !== B.id ? compare({ name: A.name, visitors: A.measured!.visitors, conversions: A.measured!.conversions }, { name: B.name, visitors: B.measured!.visitors, conversions: B.measured!.conversions }, 0.05) : null;
  const baseRate = active.measured?.visitors ? active.measured.conversions / active.measured.visitors : 0.03;
  const [plan, setPlan] = useState({ baseline: +(baseRate * 100).toFixed(2), mde: 10, daily: 1000 });
  const ss = sampleSize({ baseline: plan.baseline / 100, mde: plan.mde / 100, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: plan.daily, allocation: 1 });

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground">Live results</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-subtle-foreground">Add what actually happened with real visitors, typed in or imported from a CSV (GA4, Stripe, RevenueCat or any export). Then see each design’s real conversion next to the tool’s estimate, and whether the estimates rank your designs the same way reality does.</p>
      </header>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-3"><h3 className="flex-1 text-sm font-semibold">Designs</h3><Btn variant="primary" onClick={() => setImporting(true)}><Icon d={I.upload} size={12} /> Import CSV</Btn></div>
        <table className="w-full text-xs">
          <thead><tr className="text-left text-muted-foreground"><th scope="col" className="px-3 py-2 font-medium">Design</th><th scope="col" className="font-medium">Design score</th><th scope="col" className="font-medium">Visitors</th><th scope="col" className="font-medium">Conversions</th><th scope="col" className="font-medium">Real rate (95% range)</th><th scope="col" className="font-medium">Source</th><th /></tr></thead>
          <tbody>{items.map((p) => {
            const m = p.measured; const w = m && m.visitors > 0 ? wilson(m.conversions, m.visitors) : null;
            return (
              <tr key={p.id} className="border-t border-border">
                <th scope="row" className="px-3 py-2 text-left font-medium">{p.name}</th>
                <td><span className="tabular-nums">{est[p.id]}</span> <span className="text-2xs text-muted-foreground">/100</span></td>
                <td className="tabular-nums">{m ? m.visitors.toLocaleString() : '—'}</td>
                <td className="tabular-nums">{m ? `${m.conversions.toLocaleString()} ${m.metric.toLowerCase()}` : '—'}</td>
                <td className="tabular-nums">{w ? <>{pct(w.est, 2)} <span className="text-muted-foreground">({pct(w.lo, 2)}–{pct(w.hi, 2)})</span></> : '—'}</td>
                <td className="text-muted-foreground">{m ? `${m.source}${m.period ? `, ${m.period}` : ''}` : 'No data yet'}</td>
                <td className="pr-3 text-right"><Btn size="xs" onClick={() => setEditing(p)}>{m ? 'Edit' : 'Add results'}</Btn></td>
              </tr>
            );
          })}</tbody>
        </table>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-3">
          <h3 className="mb-1 text-sm font-semibold">Do the design scores match reality?</h3>
          {withData.length < 3 ? (
            <p className="text-xs leading-relaxed text-subtle-foreground">Add real results for at least 3 designs ({withData.length} so far). The app then checks whether a higher design score goes with a higher real conversion rate.</p>
          ) : (
            <>
              <div className="text-2xl font-semibold tabular-nums">ρ = {rho.toFixed(2)}</div>
              <p className="mt-1 text-xs leading-relaxed text-subtle-foreground">{rho >= 0.6 ? 'The design scores rank your designs in roughly the same order as your real results.' : rho >= 0.2 ? 'Weak agreement. The design scores only partly match how your designs actually performed.' : 'The design scores don’t match your real results. Trust the real data and treat the scores as a checklist, not a forecast.'}</p>
              <p className="mt-1 text-2xs text-muted-foreground">Spearman rank correlation over {withData.length} designs. With so few designs this is a rough signal, and results measured at different times or on different traffic aren’t strictly comparable.</p>
            </>
          )}
        </section>
        <section className="rounded-xl border border-border bg-card p-3">
          <h3 className="mb-2 text-sm font-semibold">Compare two designs’ real results</h3>
          {withData.length < 2 ? <p className="text-xs text-subtle-foreground">Add results for two designs that ran as an A/B test at the same time.</p> : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Select label="Control" value={cmp.a} onChange={(v) => setCmp({ ...cmp, a: v })} options={withData.map((p) => ({ value: p.id, label: p.name }))} />
                <Select label="Variant" value={cmp.b} onChange={(v) => setCmp({ ...cmp, b: v })} options={withData.map((p) => ({ value: p.id, label: p.name }))} />
              </div>
              {c && (
                <div className="mt-2 text-xs leading-relaxed text-subtle-foreground">
                  <p><strong>{pct(c.rateB, 2)}</strong> vs <strong>{pct(c.rateA, 2)}</strong>: a difference of {(c.diff * 100).toFixed(2)} points (95% range {(c.ciLow * 100).toFixed(2)} to {(c.ciHigh * 100).toFixed(2)}), {(c.lift * 100).toFixed(1)}% relative, p = {c.p.toFixed(4)}.</p>
                  <p className="mt-1">{c.significant ? (c.diff > 0 ? 'The variant converts better, and the difference is unlikely to be chance.' : 'The variant converts worse, and the difference is unlikely to be chance.') : 'No clear difference. Keep running the test to the planned sample size, or treat the two as equivalent on this metric.'}</p>
                  <p className="mt-1 text-2xs text-muted-foreground">Two-proportion z-test. Only valid if both ran at the same time on randomly split traffic. Also check refunds and cancellations before deciding.</p>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-border bg-card p-3">
        <h3 className="mb-2 text-sm font-semibold">Plan a live A/B test</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumField label="Current conversion rate (%)" value={plan.baseline} step={0.1} onChange={(v) => setPlan({ ...plan, baseline: v })} />
          <NumField label="Smallest lift worth detecting (% relative)" value={plan.mde} step={1} onChange={(v) => setPlan({ ...plan, mde: v })} />
          <NumField label="Visitors per day" value={plan.daily} step={50} onChange={(v) => setPlan({ ...plan, daily: v })} />
        </div>
        <p className="mt-2 text-sm text-foreground">{isFinite(ss.perVariant) ? <>You need about <strong>{ss.perVariant.toLocaleString()}</strong> visitors per version (<strong>{ss.total.toLocaleString()}</strong> in total), roughly <strong>{ss.days.toLocaleString()} day{ss.days === 1 ? '' : 's'}</strong> at this traffic.</> : 'Enter a rate between 0 and 100% and a non-zero lift.'}</p>
        <p className="mt-1 text-2xs text-muted-foreground">Two-sided test, 95% confidence, 80% power. Run whole weeks to cover weekday patterns, and don’t stop early when the numbers look good.</p>
      </section>

      {editing && <ResultsModal p={editing} onClose={() => setEditing(null)} onSave={(m) => { updateById(editing.id, (x) => ({ ...x, measured: m ?? undefined })); setEditing(null); flash(m ? 'Results saved' : 'Results cleared'); }} />}
      {importing && <ImportModal items={items} onClose={() => setImporting(false)} onApply={(list) => { for (const r of list) updateById(r.id, (x) => ({ ...x, measured: r.m })); setImporting(false); flash(`Results saved for ${list.length} design${list.length === 1 ? '' : 's'}`); }} />}
    </div>
  );
}

function NumField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="block text-2xs font-medium text-muted-foreground">{label}
      <input type="number" inputMode="decimal" min={0} step={step} value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs tabular-nums text-foreground" />
    </label>
  );
}

function ResultsModal({ p, onClose, onSave }: { p: Paywall; onClose: () => void; onSave: (m: Measured | null) => void }) {
  const [m, setM] = useState<Measured>(p.measured ?? { visitors: 0, conversions: 0, metric: 'Purchases', source: 'Manual', period: '', updatedAt: Date.now() });
  const bad = m.conversions > m.visitors;
  return (
    <Modal title={`Real results: ${p.name}`} onClose={onClose} footer={<>{p.measured && <Btn variant="danger" onClick={() => onSave(null)}>Clear</Btn>}<Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={!m.visitors || bad} onClick={() => onSave({ ...m, updatedAt: Date.now() })}>Save</Btn></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <NumField label="Visitors who saw this design" value={m.visitors} onChange={(v) => setM({ ...m, visitors: Math.round(v) })} />
        <NumField label="Conversions" value={m.conversions} onChange={(v) => setM({ ...m, conversions: Math.round(v) })} />
        <Select label="What counts as a conversion" value={m.metric} onChange={(v) => setM({ ...m, metric: v })} options={['Purchases', 'Trial starts', 'Subscriptions', 'Upgrades', 'Checkouts completed'].map((x) => ({ value: x, label: x }))} />
        <Text label="Source" value={m.source} onChange={(v) => setM({ ...m, source: v })} placeholder="GA4, Stripe, RevenueCat…" />
        <Text label="Period" value={m.period} onChange={(v) => setM({ ...m, period: v })} placeholder="1–30 Nov 2026" />
      </div>
      {bad && <p className="mt-2 text-xs text-destructive-text" role="alert">Conversions can’t be higher than visitors.</p>}
    </Modal>
  );
}

function ImportModal({ items, onClose, onApply }: { items: Paywall[]; onClose: () => void; onApply: (r: { id: string; m: Measured }[]) => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping>({ group: null, visitors: 'manual', conversions: 'count' });
  const [assign, setAssign] = useState<Record<string, string>>({});
  const [manual, setManual] = useState<Record<string, number>>({});
  const [meta, setMeta] = useState({ metric: 'Purchases', source: 'CSV import', period: '' });
  const [err, setErr] = useState('');
  const header = rows?.[0] ?? [];
  const agg = rows ? aggregate(rows, map) : [];
  const colOpts = header.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }));
  const load = (text: string) => {
    const r = parseCSV(text);
    if (r.length < 2) { setErr('The file needs a header row and at least one data row.'); return; }
    setErr(''); setRows(r); const g = guessMapping(r[0]); setMap(g);
    const keys = aggregate(r, g).map((x) => x.key);
    setAssign(Object.fromEntries(keys.map((k) => [k, items.find((p) => p.name.toLowerCase() === k.toLowerCase())?.id ?? (keys.length === 1 ? items[0].id : '')])));
  };
  const ready = agg.filter((a) => assign[a.key]);
  const result = ready.map((a) => ({ id: assign[a.key], m: { visitors: a.visitors ?? manual[a.key] ?? 0, conversions: a.conversions, ...meta, updatedAt: Date.now() } }));
  const valid = result.length > 0 && result.every((r) => r.m.visitors > 0 && r.m.conversions <= r.m.visitors);
  return (
    <Modal title="Import results from CSV" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={!valid} onClick={() => onApply(result)}>Save results</Btn></>}>
      <div className="space-y-3 text-xs">
        <p className="text-subtle-foreground">Works with GA4 explorations, Stripe payments or subscriptions exports, RevenueCat charts or any CSV with a header row. Data is read in your browser and never uploaded.</p>
        <input type="file" accept=".csv,text/csv,text/plain" aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; if (f) f.text().then(load); }} />
        {err && <p className="text-destructive-text" role="alert">{err}</p>}
        {rows && (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select label="Split by (design / variant column)" value={map.group === null ? '' : String(map.group)} onChange={(v) => setMap({ ...map, group: v === '' ? null : Number(v) })} options={[{ value: '', label: 'Don’t split (one total)' }, ...colOpts]} />
              <Select label="Visitors" value={String(map.visitors)} onChange={(v) => setMap({ ...map, visitors: v === 'manual' ? 'manual' : Number(v) })} options={[{ value: 'manual', label: 'Not in file: I’ll type them' }, ...colOpts]} />
              <Select label="Conversions" value={String(map.conversions)} onChange={(v) => setMap({ ...map, conversions: v === 'count' ? 'count' : Number(v) })} options={[{ value: 'count', label: 'Count rows (one row = one sale)' }, ...colOpts]} />
            </div>
            <table className="w-full">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">In file</th><th className="font-medium">Visitors</th><th className="font-medium">Conversions</th><th className="font-medium">Save to design</th></tr></thead>
              <tbody>{agg.slice(0, 20).map((a) => (
                <tr key={a.key} className="border-t border-border">
                  <td className="py-1 pr-2">{a.key}</td>
                  <td>{a.visitors === null ? <input type="number" min={0} aria-label={`Visitors for ${a.key}`} className="w-24 rounded border border-border bg-card px-1.5 py-1" value={manual[a.key] ?? ''} onChange={(e) => setManual({ ...manual, [a.key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /> : a.visitors.toLocaleString()}</td>
                  <td>{a.conversions.toLocaleString()}</td>
                  <td><select aria-label={`Design for ${a.key}`} className="w-full rounded border border-border bg-card px-1.5 py-1" value={assign[a.key] ?? ''} onChange={(e) => setAssign({ ...assign, [a.key]: e.target.value })}><option value="">Skip</option>{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                </tr>
              ))}</tbody>
            </table>
            {agg.length > 20 && <p className="text-muted-foreground">Showing 20 of {agg.length} groups. Choose a different “Split by” column if this isn’t the variant column.</p>}
            <div className="grid gap-2 sm:grid-cols-3">
              <Select label="Conversion means" value={meta.metric} onChange={(v) => setMeta({ ...meta, metric: v })} options={['Purchases', 'Trial starts', 'Subscriptions', 'Upgrades', 'Checkouts completed'].map((x) => ({ value: x, label: x }))} />
              <Text label="Source" value={meta.source} onChange={(v) => setMeta({ ...meta, source: v })} />
              <Text label="Period" value={meta.period} onChange={(v) => setMeta({ ...meta, period: v })} placeholder="1–30 Nov 2026" />
            </div>
            {!valid && result.length > 0 && <p className="text-warning-text">Every saved row needs visitors above zero and no more conversions than visitors.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
