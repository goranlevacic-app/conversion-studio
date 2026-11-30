// Test workspace: (1) behaviour sessions with real participants on two versions, and
// (2) real-traffic results imported from analytics / payment exports, compared with the
// tool's estimates. Nothing here is simulated: empty means no data yet.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Paywall, Measured } from '../../paywall/types';
import { evaluatePaywall } from '../../paywall/scoring';
import { PaywallPreview, DEVICE_WIDTH } from './PaywallPreview';
import { nextArm, summarizeArm, readStudy, sessionsCSV, parseCSV, aggregate, guessMapping, spearman, type Study, type StudySession, type Arm, type Outcome, type Mapping } from '../../paywall/testing';
import { wilson, fmtMs } from '../../behavior/bstats';
import { compare, sampleSize } from '../../engine/stats';
import { uid } from '../../engine/defaults';
import { download } from '../../lib/download';
import { Btn, Modal, Select, Text, Tabs, Icon, I, cx } from '../ui';

const KEY = 'conversion-studio/studies/v1';
const loadStudies = (): Study[] => { try { const s = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(s) ? s : []; } catch { return []; } };
const pct = (x: number, d = 0) => (isFinite(x) ? `${(x * 100).toFixed(d)}%` : '—');
const DEFAULT_TASK = 'Your team of 5 people wants to use this product. Choose the plan that fits best and start it, as you would for real.';

function useStudies() {
  const [studies, setStudies] = useState<Study[]>(loadStudies);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(studies)); } catch { /* ignore */ } }, [studies]);
  return [studies, setStudies] as const;
}

export function TestLab({ items, active, updateById, flash }: { items: Paywall[]; active: Paywall; updateById: (id: string, fn: (p: Paywall) => Paywall) => void; flash: (m: string) => void }) {
  const [tab, setTab] = useState<'people' | 'live'>('people');
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-ink-200 bg-surface px-3"><Tabs label="Test type" value={tab} onChange={setTab} tabs={[{ id: 'people', label: 'Test with people' }, { id: 'live', label: 'Live results' }]} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-4">
          {tab === 'people' ? <PeopleTab items={items} active={active} flash={flash} /> : <LiveTab items={items} active={active} updateById={updateById} flash={flash} />}
        </div>
      </div>
    </div>
  );
}

// ====================================================================== people

function PeopleTab({ items, active, flash }: { items: Paywall[]; active: Paywall; flash: (m: string) => void }) {
  const [studies, setStudies] = useStudies();
  const [sel, setSel] = useState<string>(studies[0]?.id ?? '');
  const [creating, setCreating] = useState(!studies.length);
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<null | 'delete-study' | string>(null);
  const study = studies.find((s) => s.id === sel) ?? null;
  const opts = items.map((x) => ({ value: x.id, label: x.name }));
  const [draft, setDraft] = useState({ name: 'Plan choice study', aId: active.id, bId: items.find((x) => x.id !== active.id)?.id ?? active.id, task: DEFAULT_TASK });

  const save = (s: Study) => setStudies((all) => all.map((x) => (x.id === s.id ? s : x)));
  const create = () => {
    const s: Study = { id: uid(), name: draft.name.trim() || 'Study', aId: draft.aId, bId: draft.bId, task: draft.task.trim() || DEFAULT_TASK, createdAt: Date.now(), sessions: [] };
    setStudies((all) => [...all, s]); setSel(s.id); setCreating(false); flash('Study created');
  };

  return (
    <div className="space-y-4">
      <header>
        <h2 className="font-display text-[30px] leading-tight text-ink-950">Test with people</h2>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-600">Hand this device to a participant (or share your screen). Each person sees one version of the working prototype, chosen to keep both versions balanced, and gets a realistic task. The app records what they do, how long it takes, which plan they pick, and how easy and confident it felt. Results stay in this browser.</p>
      </header>

      <div className="flex flex-wrap items-end gap-2">
        {studies.length > 0 && <div className="w-64"><Select label="Study" value={sel} onChange={(v) => { setSel(v); setCreating(false); }} options={studies.map((s) => ({ value: s.id, label: `${s.name} (${s.sessions.length})` }))} /></div>}
        <Btn onClick={() => setCreating(true)}><Icon d={I.plus} size={12} /> New study</Btn>
      </div>

      {creating && (
        <section className="space-y-3 rounded-xl border border-ink-200 bg-surface p-4">
          <h3 className="text-[14px] font-semibold">New study</h3>
          {items.length < 2 && <p className="rounded-md bg-amber-50 p-2 text-[12px] text-amber-900">You have one design. Duplicate it in the Design workspace and change something, so you have two versions to test.</p>}
          <div className="grid gap-3 md:grid-cols-3">
            <Text label="Study name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
            <Select label="Version A" value={draft.aId} onChange={(v) => setDraft({ ...draft, aId: v })} options={opts} />
            <Select label="Version B" value={draft.bId} onChange={(v) => setDraft({ ...draft, bId: v })} options={opts} />
          </div>
          <Text label="Task shown to the participant" multiline value={draft.task} onChange={(v) => setDraft({ ...draft, task: v })} hint="Describe a goal, not the steps. Don’t mention button labels or which plan to pick." />
          <div className="flex gap-2"><Btn variant="primary" onClick={create} disabled={draft.aId === draft.bId}>Create study</Btn>{studies.length > 0 && <Btn variant="ghost" onClick={() => setCreating(false)}>Cancel</Btn>}</div>
        </section>
      )}

      {study && !creating && (
        <StudyView study={study} items={items} onRun={() => setRunning(true)} onExport={async () => flash(await download(`${study.name.replace(/\W+/g, '-').toLowerCase()}-sessions.csv`, sessionsCSV(study), 'text/csv'))} onDeleteSession={(id) => setConfirm(id)} onDeleteStudy={() => setConfirm('delete-study')} />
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

function StudyView({ study, items, onRun, onExport, onDeleteSession, onDeleteStudy }: { study: Study; items: Paywall[]; onRun: () => void; onExport: () => void; onDeleteSession: (id: string) => void; onDeleteStudy: () => void }) {
  const A = summarizeArm(study, 'A'), B = summarizeArm(study, 'B');
  const v = readStudy(study);
  const name = (id: string) => items.find((x) => x.id === id)?.name ?? 'Deleted design';
  const missing = !items.some((x) => x.id === study.aId) || !items.some((x) => x.id === study.bId);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ink-200 bg-surface p-3">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">{study.name}</div>
          <div className="text-[12px] text-ink-500">A: {name(study.aId)} · B: {name(study.bId)} · {study.sessions.length} session{study.sessions.length === 1 ? '' : 's'}</div>
          <div className="mt-1 text-[12px] text-ink-600">Task: “{study.task}”</div>
        </div>
        <Btn variant="primary" onClick={onRun} disabled={missing}><Icon d="M8 5v14l11-7z" size={12} /> Run a session</Btn>
        <Btn onClick={onExport} disabled={!study.sessions.length}><Icon d={I.download} size={12} /> CSV</Btn>
        <Btn variant="ghost" onClick={onDeleteStudy} aria-label="Delete study"><Icon d={I.trash} size={13} /></Btn>
      </div>
      {missing && <p className="rounded-md bg-amber-50 p-2 text-[12px] text-amber-900">One of this study’s designs was deleted, so no new sessions can be run.</p>}

      {!study.sessions.length ? (
        <div className="rounded-xl border border-dashed border-ink-300 p-6 text-center text-[13px] text-ink-500">No sessions yet. Press <strong>Run a session</strong> with your first participant. 5 people per version usually reveal the biggest problems.</div>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {[A, B].map((s) => (
              <div key={s.arm} className="rounded-xl border border-ink-200 bg-surface p-3">
                <div className="mb-2 flex items-baseline justify-between"><h3 className="text-[13px] font-semibold">Version {s.arm}: {name(s.arm === 'A' ? study.aId : study.bId)}</h3><span className="text-[11px] text-ink-500">n = {s.n}</span></div>
                {s.n === 0 ? <p className="text-[12px] text-ink-500">No sessions on this version yet. The next participant will see it.</p> : <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                  <dt className="text-ink-500">Completed</dt><dd>{s.completed}/{s.n} · {pct(s.completion.est)} <span className="text-ink-400">({pct(s.completion.lo)}–{pct(s.completion.hi)})</span></dd>
                  <dt className="text-ink-500">Median time</dt><dd>{fmtMs(s.time.est)}{isFinite(s.time.lo) && <span className="text-ink-400"> ({fmtMs(s.time.lo)}–{fmtMs(s.time.hi)})</span>}</dd>
                  <dt className="text-ink-500">Errors per session</dt><dd>{isFinite(s.errorsMean) ? s.errorsMean.toFixed(1) : '—'}</dd>
                  <dt className="text-ink-500">Declined / gave up</dt><dd>{s.declined} / {s.gaveUp}</dd>
                  <dt className="text-ink-500">Ease (median, 1–7)</dt><dd>{isFinite(s.ease) ? s.ease : '—'}</dd>
                  <dt className="text-ink-500">Confidence (median, 1–7)</dt><dd>{isFinite(s.confidence) ? s.confidence : '—'}</dd>
                  <dt className="text-ink-500">Plans chosen</dt><dd>{Object.entries(s.plans).map(([k, n]) => `${k} ${n}`).join(', ') || '—'}</dd>
                </dl>}
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-ink-200 bg-surface p-3">
            <h3 className="mb-1.5 text-[13px] font-semibold">What the sessions say</h3>
            <ul className="list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-ink-700">{v.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            <p className="mt-2 text-[11px] text-ink-500">Ranges are 95% intervals (Wilson for rates, bootstrap for medians). Tests: Fisher exact for completion, Mann–Whitney for time and ease. Measured with real participants in this browser.</p>
          </div>
          <details className="rounded-xl border border-ink-200 bg-surface p-3">
            <summary className="cursor-pointer text-[13px] font-semibold">All sessions ({study.sessions.length})</summary>
            <table className="mt-2 w-full text-[12px]">
              <thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">When</th><th className="font-medium">Version</th><th className="font-medium">Outcome</th><th className="font-medium">Plan</th><th className="font-medium">Time</th><th className="font-medium">Errors</th><th className="font-medium">Ease</th><th className="font-medium">Conf.</th><th /></tr></thead>
              <tbody>{study.sessions.slice().reverse().map((x) => (
                <tr key={x.id} className="border-t border-ink-100">
                  <td className="py-1">{new Date(x.startedAt).toLocaleString()}</td><td>{x.arm}</td><td>{x.outcome}</td><td>{x.plan ?? '—'}</td><td>{fmtMs(x.durationMs)}</td><td>{x.errors}</td><td>{x.ease ?? '—'}</td><td>{x.confidence ?? '—'}</td>
                  <td className="text-right"><button type="button" className="text-ink-400 hover:text-red-700" aria-label="Delete session" onClick={() => onDeleteSession(x.id)}><Icon d={I.trash} size={12} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

function Scale({ label, value, onChange, low, high }: { label: string; value?: number; onChange: (v: number) => void; low: string; high: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-[15px] font-semibold text-ink-900">{label}</legend>
      <div role="radiogroup" className="flex gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)} className={cx('h-11 w-11 rounded-lg border text-[15px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', value === n ? 'border-accent-600 bg-accent-600 text-white' : 'border-ink-300 bg-white text-ink-800 hover:bg-ink-100')}>{n}</button>
        ))}
      </div>
      <div className="flex justify-between text-[12px] text-ink-500" style={{ width: 7 * 44 + 6 * 6 }}><span>{low}</span><span>{high}</span></div>
    </fieldset>
  );
}

/** Full-screen participant flow: consent → task → prototype → two questions → thanks. */
function ParticipantRun({ study, items, onSave, onClose }: { study: Study; items: Paywall[]; onSave: (s: StudySession) => void; onClose: () => void }) {
  const [phase, setPhase] = useState<'consent' | 'task' | 'run' | 'questions' | 'done'>('consent');
  const [arm, setArm] = useState<Arm>(() => nextArm(study));
  const [ease, setEase] = useState<number>();
  const [conf, setConf] = useState<number>();
  const rec = useRef({ start: 0, hidden: 0, hiddenAt: 0, events: [] as { t: number; e: string }[], outcome: 'gave-up' as Outcome, plan: undefined as string | undefined, end: 0 });
  const design = items.find((x) => x.id === (arm === 'A' ? study.aId : study.bId));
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
    onSave({ id: uid(), arm, designId: design!.id, designName: design!.name, startedAt: Date.now() - (r.end - r.start), durationMs: Math.max(0, r.end - r.start - r.hidden), outcome: r.outcome, plan: r.plan, errors: r.events.filter((x) => x.e.startsWith('error:')).length, steps: r.events.filter((x) => x.e.startsWith('step:')).length, events: r.events, ease, confidence: conf, device });
    setPhase('done');
  };
  const again = () => { rec.current = { start: 0, hidden: 0, hiddenAt: 0, events: [], outcome: 'gave-up', plan: undefined, end: 0 }; setEase(undefined); setConf(undefined); setArm(nextArm({ ...study, sessions: [...study.sessions] })); setPhase('consent'); };

  const scale = Math.min(1, (w - 24) / DEVICE_WIDTH[device]);
  const card = 'mx-auto mt-[10vh] max-w-lg rounded-2xl bg-white p-7 text-ink-900 shadow-2xl';
  return createPortal(
    <div className="theme-light fixed inset-0 z-[80] overflow-y-auto bg-[#eceef3] font-sans" role="dialog" aria-modal="true" aria-label="Participant session">
      <button type="button" onClick={onClose} className="fixed right-3 top-3 z-10 rounded-md bg-white/90 px-2.5 py-1 text-[12px] text-ink-600 shadow hover:text-ink-900">Stop session (facilitator)</button>
      {phase === 'consent' && (
        <div className={card}>
          <h2 className="text-[22px] font-semibold">Thanks for helping</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-700">We’re testing a design, not you. You’ll get a short task on a prototype, then two quick questions. It takes about two minutes.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-ink-700">
            <li>We record your clicks inside the prototype, timings and your answers.</li>
            <li>We don’t record your name, your screen outside the prototype, audio or video.</li>
            <li>The prototype takes no real payment. Any details you type are not stored.</li>
            <li>You can stop at any time.</li>
          </ul>
          <div className="mt-5 flex gap-2"><button type="button" autoFocus className="h-10 rounded-lg bg-accent-600 px-4 text-[14px] font-semibold text-white" onClick={() => setPhase('task')}>I agree, continue</button><button type="button" className="h-10 rounded-lg border border-ink-300 px-4 text-[14px]" onClick={onClose}>No thanks</button></div>
        </div>
      )}
      {phase === 'task' && (
        <div className={card}>
          <div className="text-[12px] font-semibold uppercase tracking-wide text-accent-600">Your task</div>
          <p className="mt-2 text-[18px] leading-relaxed">{study.task}</p>
          <p className="mt-3 text-[13px] text-ink-500">Do what you would normally do. If you wouldn’t buy, that’s fine too. There’s a button to stop at the top.</p>
          <button type="button" autoFocus className="mt-5 h-10 rounded-lg bg-accent-600 px-4 text-[14px] font-semibold text-white" onClick={() => { rec.current.start = performance.now(); setPhase('run'); }}>Start</button>
        </div>
      )}
      {phase === 'run' && design && (
        <div className="pb-10">
          <div className="sticky top-0 z-[5] flex items-center gap-3 border-b border-ink-200 bg-white/95 px-4 py-2 pr-48 text-[13px] text-ink-700 backdrop-blur">
            <span className="min-w-0 flex-1 truncate"><strong>Task:</strong> {study.task}</span>
            <button type="button" className="h-8 flex-none rounded-md border border-ink-300 px-3 text-[12px]" onClick={() => finish('gave-up')}>I’d stop here</button>
          </div>
          <div className="mt-4 flex justify-center">
            <div style={{ width: DEVICE_WIDTH[device] * scale }}><div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: DEVICE_WIDTH[device] }} className="shadow-xl"><PaywallPreview paywall={design} device={device} annotate={false} onEvent={onEvent} /></div></div>
          </div>
        </div>
      )}
      {phase === 'questions' && (
        <div className={card}>
          <div className="space-y-6">
            <Scale label="Overall, how easy or difficult was this task?" value={ease} onChange={setEase} low="Very difficult" high="Very easy" />
            <Scale label="How confident are you that you picked the right option for you?" value={conf} onChange={setConf} low="Not at all" high="Completely" />
          </div>
          <button type="button" disabled={!ease || !conf} className="mt-6 h-10 rounded-lg bg-accent-600 px-4 text-[14px] font-semibold text-white disabled:opacity-40" onClick={saveAndThank}>Finish</button>
        </div>
      )}
      {phase === 'done' && (
        <div className={card}>
          <h2 className="text-[22px] font-semibold">Thank you!</h2>
          <p className="mt-2 text-[14px] text-ink-700">Your answers have been saved. Please hand the device back.</p>
          <div className="mt-5 flex gap-2"><button type="button" className="h-10 rounded-lg bg-accent-600 px-4 text-[14px] font-semibold text-white" onClick={again}>Next participant</button><button type="button" className="h-10 rounded-lg border border-ink-300 px-4 text-[14px]" onClick={onClose}>Back to results</button></div>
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
  const est = useMemo(() => Object.fromEntries(items.map((p) => [p.id, evaluatePaywall(p).scores.conversion])), [items]);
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
        <h2 className="font-display text-[30px] leading-tight text-ink-950">Live results</h2>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-600">Add what actually happened with real visitors, typed in or imported from a CSV (GA4, Stripe, RevenueCat or any export). Then see each design’s real conversion next to the tool’s estimate, and whether the estimates rank your designs the same way reality does.</p>
      </header>

      <section className="overflow-x-auto rounded-xl border border-ink-200 bg-surface">
        <div className="flex items-center gap-2 border-b border-ink-200 p-3"><h3 className="flex-1 text-[13px] font-semibold">Designs</h3><Btn variant="primary" onClick={() => setImporting(true)}><Icon d={I.upload} size={12} /> Import CSV</Btn></div>
        <table className="w-full text-[12px]">
          <thead><tr className="text-left text-ink-500"><th scope="col" className="px-3 py-2 font-medium">Design</th><th scope="col" className="font-medium">Estimated potential</th><th scope="col" className="font-medium">Visitors</th><th scope="col" className="font-medium">Conversions</th><th scope="col" className="font-medium">Real rate (95% range)</th><th scope="col" className="font-medium">Source</th><th /></tr></thead>
          <tbody>{items.map((p) => {
            const m = p.measured; const w = m && m.visitors > 0 ? wilson(m.conversions, m.visitors) : null;
            return (
              <tr key={p.id} className="border-t border-ink-100">
                <th scope="row" className="px-3 py-2 text-left font-medium">{p.name}</th>
                <td><span className="tabular-nums">{est[p.id]}</span> <span className="text-[10px] text-ink-400">index</span></td>
                <td className="tabular-nums">{m ? m.visitors.toLocaleString() : '—'}</td>
                <td className="tabular-nums">{m ? `${m.conversions.toLocaleString()} ${m.metric.toLowerCase()}` : '—'}</td>
                <td className="tabular-nums">{w ? <>{pct(w.est, 2)} <span className="text-ink-400">({pct(w.lo, 2)}–{pct(w.hi, 2)})</span></> : '—'}</td>
                <td className="text-ink-500">{m ? `${m.source}${m.period ? `, ${m.period}` : ''}` : 'No data yet'}</td>
                <td className="pr-3 text-right"><Btn size="xs" onClick={() => setEditing(p)}>{m ? 'Edit' : 'Add results'}</Btn></td>
              </tr>
            );
          })}</tbody>
        </table>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-ink-200 bg-surface p-3">
          <h3 className="mb-1 text-[13px] font-semibold">Do the estimates match reality?</h3>
          {withData.length < 3 ? (
            <p className="text-[12px] leading-relaxed text-ink-600">Add real results for at least 3 designs ({withData.length} so far). The app then checks whether a higher estimated potential goes with a higher real conversion rate.</p>
          ) : (
            <>
              <div className="text-[24px] font-semibold tabular-nums">ρ = {rho.toFixed(2)}</div>
              <p className="mt-1 text-[12px] leading-relaxed text-ink-700">{rho >= 0.6 ? 'The estimates rank your designs in roughly the same order as your real results.' : rho >= 0.2 ? 'Weak agreement. The estimates only partly match how your designs actually performed.' : 'The estimates don’t match your real results. Trust the real data and treat the scores as a checklist, not a forecast.'}</p>
              <p className="mt-1 text-[11px] text-ink-500">Spearman rank correlation over {withData.length} designs. With so few designs this is a rough signal, and results measured at different times or on different traffic aren’t strictly comparable.</p>
            </>
          )}
        </section>
        <section className="rounded-xl border border-ink-200 bg-surface p-3">
          <h3 className="mb-2 text-[13px] font-semibold">Compare two designs’ real results</h3>
          {withData.length < 2 ? <p className="text-[12px] text-ink-600">Add results for two designs that ran as an A/B test at the same time.</p> : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Select label="Control" value={cmp.a} onChange={(v) => setCmp({ ...cmp, a: v })} options={withData.map((p) => ({ value: p.id, label: p.name }))} />
                <Select label="Variant" value={cmp.b} onChange={(v) => setCmp({ ...cmp, b: v })} options={withData.map((p) => ({ value: p.id, label: p.name }))} />
              </div>
              {c && (
                <div className="mt-2 text-[12px] leading-relaxed text-ink-700">
                  <p><strong>{pct(c.rateB, 2)}</strong> vs <strong>{pct(c.rateA, 2)}</strong>: a difference of {(c.diff * 100).toFixed(2)} points (95% range {(c.ciLow * 100).toFixed(2)} to {(c.ciHigh * 100).toFixed(2)}), {(c.lift * 100).toFixed(1)}% relative, p = {c.p.toFixed(4)}.</p>
                  <p className="mt-1">{c.significant ? (c.diff > 0 ? 'The variant converts better, and the difference is unlikely to be chance.' : 'The variant converts worse, and the difference is unlikely to be chance.') : 'No clear difference. Keep running the test to the planned sample size, or treat the two as equivalent on this metric.'}</p>
                  <p className="mt-1 text-[11px] text-ink-500">Two-proportion z-test. Only valid if both ran at the same time on randomly split traffic. Also check refunds and cancellations before deciding.</p>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-ink-200 bg-surface p-3">
        <h3 className="mb-2 text-[13px] font-semibold">Plan a live A/B test</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumField label="Current conversion rate (%)" value={plan.baseline} step={0.1} onChange={(v) => setPlan({ ...plan, baseline: v })} />
          <NumField label="Smallest lift worth detecting (% relative)" value={plan.mde} step={1} onChange={(v) => setPlan({ ...plan, mde: v })} />
          <NumField label="Visitors per day" value={plan.daily} step={50} onChange={(v) => setPlan({ ...plan, daily: v })} />
        </div>
        <p className="mt-2 text-[13px] text-ink-800">{isFinite(ss.perVariant) ? <>You need about <strong>{ss.perVariant.toLocaleString()}</strong> visitors per version (<strong>{ss.total.toLocaleString()}</strong> in total), roughly <strong>{ss.days.toLocaleString()} day{ss.days === 1 ? '' : 's'}</strong> at this traffic.</> : 'Enter a rate between 0 and 100% and a non-zero lift.'}</p>
        <p className="mt-1 text-[11px] text-ink-500">Two-sided test, 95% confidence, 80% power. Run whole weeks to cover weekday patterns, and don’t stop early when the numbers look good.</p>
      </section>

      {editing && <ResultsModal p={editing} onClose={() => setEditing(null)} onSave={(m) => { updateById(editing.id, (x) => ({ ...x, measured: m ?? undefined })); setEditing(null); flash(m ? 'Results saved' : 'Results cleared'); }} />}
      {importing && <ImportModal items={items} onClose={() => setImporting(false)} onApply={(list) => { for (const r of list) updateById(r.id, (x) => ({ ...x, measured: r.m })); setImporting(false); flash(`Results saved for ${list.length} design${list.length === 1 ? '' : 's'}`); }} />}
    </div>
  );
}

function NumField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="block text-[11px] font-medium text-ink-500">{label}
      <input type="number" inputMode="decimal" min={0} step={step} value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} className="mt-1 w-full rounded-md border border-ink-200 bg-surface px-2 py-1.5 text-[12px] tabular-nums text-ink-900" />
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
      {bad && <p className="mt-2 text-[12px] text-red-700" role="alert">Conversions can’t be higher than visitors.</p>}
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
      <div className="space-y-3 text-[12px]">
        <p className="text-ink-600">Works with GA4 explorations, Stripe payments or subscriptions exports, RevenueCat charts or any CSV with a header row. Data is read in your browser and never uploaded.</p>
        <input type="file" accept=".csv,text/csv,text/plain" aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; if (f) f.text().then(load); }} />
        {err && <p className="text-red-700" role="alert">{err}</p>}
        {rows && (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select label="Split by (design / variant column)" value={map.group === null ? '' : String(map.group)} onChange={(v) => setMap({ ...map, group: v === '' ? null : Number(v) })} options={[{ value: '', label: 'Don’t split (one total)' }, ...colOpts]} />
              <Select label="Visitors" value={String(map.visitors)} onChange={(v) => setMap({ ...map, visitors: v === 'manual' ? 'manual' : Number(v) })} options={[{ value: 'manual', label: 'Not in file: I’ll type them' }, ...colOpts]} />
              <Select label="Conversions" value={String(map.conversions)} onChange={(v) => setMap({ ...map, conversions: v === 'count' ? 'count' : Number(v) })} options={[{ value: 'count', label: 'Count rows (one row = one sale)' }, ...colOpts]} />
            </div>
            <table className="w-full">
              <thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">In file</th><th className="font-medium">Visitors</th><th className="font-medium">Conversions</th><th className="font-medium">Save to design</th></tr></thead>
              <tbody>{agg.slice(0, 20).map((a) => (
                <tr key={a.key} className="border-t border-ink-100">
                  <td className="py-1 pr-2">{a.key}</td>
                  <td>{a.visitors === null ? <input type="number" min={0} aria-label={`Visitors for ${a.key}`} className="w-24 rounded border border-ink-200 bg-surface px-1.5 py-1" value={manual[a.key] ?? ''} onChange={(e) => setManual({ ...manual, [a.key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /> : a.visitors.toLocaleString()}</td>
                  <td>{a.conversions.toLocaleString()}</td>
                  <td><select aria-label={`Design for ${a.key}`} className="w-full rounded border border-ink-200 bg-surface px-1.5 py-1" value={assign[a.key] ?? ''} onChange={(e) => setAssign({ ...assign, [a.key]: e.target.value })}><option value="">Skip</option>{items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                </tr>
              ))}</tbody>
            </table>
            {agg.length > 20 && <p className="text-ink-500">Showing 20 of {agg.length} groups. Choose a different “Split by” column if this isn’t the variant column.</p>}
            <div className="grid gap-2 sm:grid-cols-3">
              <Select label="Conversion means" value={meta.metric} onChange={(v) => setMeta({ ...meta, metric: v })} options={['Purchases', 'Trial starts', 'Subscriptions', 'Upgrades', 'Checkouts completed'].map((x) => ({ value: x, label: x }))} />
              <Text label="Source" value={meta.source} onChange={(v) => setMeta({ ...meta, source: v })} />
              <Text label="Period" value={meta.period} onChange={(v) => setMeta({ ...meta, period: v })} placeholder="1–30 Nov 2026" />
            </div>
            {!valid && result.length > 0 && <p className="text-amber-800">Every saved row needs visitors above zero and no more conversions than visitors.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
