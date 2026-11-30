import { useEffect, useMemo, useState } from 'react';
import type { CTAConfig } from '../../engine/types';
import type { Session } from '../../behavior/types';
import { useBehavior, useLearn } from '../../lib/behaviorStore';
import { newStudy } from '../../behavior/study';
import { FactorLab } from './FactorLab';
import { Dashboard } from './Dashboard';
import { StudyPanel } from './StudyPanel';
import { BehavioralAB } from './BehavioralAB';
import { navigate } from '../shell/Nav';
import { ParticipantRunner } from './ParticipantRunner';
import { behaviorReport, sessionsCSV, eventsCSV, studyJSON, markdownToPdf } from '../../behavior/report';
import { download } from '../ExportPanel';
import { Btn, Icon, I, Segmented } from '../ui';

type Sub = 'factors' | 'study' | 'dashboard' | 'ab' | 'reports';

interface Props { projectId: string; projectName: string; variants: CTAConfig[]; active: CTAConfig; onApply: (c: CTAConfig, label: string) => void; initialSub?: Sub; sections?: Sub[] }

export function BehaviorWorkspace({ projectId, projectName, variants, active, onApply, initialSub = 'factors', sections }: Props) {
  const [data, setData, saveOk] = useBehavior(projectId);
  const [learn] = useLearn();
  const [sub, setSub] = useState<Sub>(initialSub);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState('');
  const study = data.studies.find((s) => s.id === data.activeStudyId) ?? null;
  const ensureStudy = () => {
    if (study) return study;
    const s = newStudy(variants.slice(0, 2).map((v) => v.id), 'banking');
    setData((d) => ({ ...d, studies: [...d.studies, s], activeStudyId: s.id }));
    return s;
  };
  useEffect(() => { if (initialSub === 'study') ensureStudy(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const studySessions = useMemo(() => (study ? data.sessions.filter((s) => s.studyId === study.id) : data.sessions), [data.sessions, study]);
  const report = () => behaviorReport({ study, variants: study ? variants.filter((v) => study.variantIds.includes(v.id)) : variants, sessions: studySessions, overrides: data.overrides, weights: data.weights, calibration: learn.calibration });
  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(''), 3500); };
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Behaviour section" value={sub} onChange={(v) => { if (v === 'study') ensureStudy(); setSub(v); }} options={([{ value: 'factors', label: 'Decision factors' }, { value: 'study', label: 'Participant testing' }, { value: 'dashboard', label: 'Dashboard' }, { value: 'ab', label: 'Behavioural A/B' }, { value: 'reports', label: 'Reports' }] as { value: Sub; label: string }[]).filter((o) => !sections || sections.includes(o.value)).map((o) => (sections && o.value === 'study' ? { ...o, label: '1 · Set up & run' } : sections && o.value === 'dashboard' ? { ...o, label: '2 · Results' } : sections && o.value === 'reports' ? { ...o, label: '3 · Report' } : o))} />
        {!sections && <button type="button" onClick={() => navigate('learn', 'exercises')} className="min-h-[28px] rounded px-1.5 text-[12px] font-medium text-accent-700 underline">Self-experiments are in Learn →</button>}
        <span className="text-[11px] text-ink-500">{data.sessions.length} recorded session(s){!saveOk && <span className="ml-1 text-red-700">· storage full, export your data</span>}</span>
        {data.studies.length > 1 && (
          <select aria-label="Active study" className="ml-auto h-7 rounded-md border border-ink-200 bg-surface px-2 text-[12px]" value={data.activeStudyId ?? ''} onChange={(e) => setData((d) => ({ ...d, activeStudyId: e.target.value }))}>
            {data.studies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {study && sub === 'study' && <Btn size="xs" variant="ghost" onClick={() => { const s = { ...newStudy(variants.slice(0, 2).map((v) => v.id), study.scenario), name: `Study ${data.studies.length + 1}` }; setData((d) => ({ ...d, studies: [...d.studies, s], activeStudyId: s.id })); }}><Icon d={I.plus} size={12} />New study</Btn>}
      </div>

      {sub === 'factors' && <FactorLab config={active} overrides={data.overrides[active.id] ?? {}} onOverrides={(o) => setData((d) => ({ ...d, overrides: { ...d.overrides, [active.id]: o } }))} weights={data.weights} onWeights={(w) => setData((d) => ({ ...d, weights: w }))} calibration={learn.calibration} />}
      {sub === 'study' && study && <StudyPanel study={study} onStudy={(s) => setData((d) => ({ ...d, studies: d.studies.map((x) => (x.id === s.id ? s : x)) }))} variants={variants} sessions={data.sessions} onStart={() => setRunning(true)}
        onImport={(ss) => setData((d) => ({ ...d, sessions: [...d.sessions, ...ss.filter((s) => !d.sessions.some((x) => x.id === s.id))] }))} onClear={() => setData((d) => ({ ...d, sessions: [] }))} />}
      {sub === 'dashboard' && <Dashboard variants={study ? variants.filter((v) => study.variantIds.includes(v.id)) : variants} active={active} sessions={studySessions} overrides={data.overrides} weights={data.weights} onApplyRec={onApply}
        onOverride={(vid, f) => { setData((d) => ({ ...d, overrides: { ...d.overrides, [vid]: f } })); setSub('factors'); }} onDeleteSession={(id) => setData((d) => ({ ...d, sessions: d.sessions.filter((s) => s.id !== id) }))} onRunTest={() => { ensureStudy(); setSub('study'); }} />}
      {sub === 'ab' && <BehavioralAB variants={variants} sessions={studySessions} overrides={data.overrides} weights={data.weights} studyVariantIds={study?.variantIds ?? variants.map((v) => v.id)} />}

      {sub === 'reports' && (
        <div className="grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="space-y-2 rounded-lg border border-ink-200 bg-surface p-3">
            <p className="text-[12px] font-semibold">Export</p>
            <Btn className="w-full justify-start" onClick={async () => flash(await download(`${slug}-behaviour-report.md`, report(), 'text/markdown'))}><Icon d={I.download} size={12} />Full report (Markdown)</Btn>
            <Btn className="w-full justify-start" onClick={async () => { try { flash(await download(`${slug}-behaviour-report.pdf`, await markdownToPdf(report(), `${projectName}: behavioural report`), 'application/pdf')); } catch (e) { flash(`PDF failed: ${String(e)}`); } }}><Icon d={I.download} size={12} />Full report (PDF)</Btn>
            <Btn className="w-full justify-start" disabled={!studySessions.length} onClick={async () => flash(await download(`${slug}-sessions.csv`, sessionsCSV(studySessions), 'text/csv'))}><Icon d={I.download} size={12} />Session metrics & feedback (CSV)</Btn>
            <Btn className="w-full justify-start" disabled={!studySessions.length} onClick={async () => flash(await download(`${slug}-event-log.csv`, eventsCSV(studySessions), 'text/csv'))}><Icon d={I.download} size={12} />Interaction event log & timelines (CSV)</Btn>
            <Btn className="w-full justify-start" onClick={async () => flash(await download(`${slug}-behaviour-data.json`, studyJSON(study, studySessions, variants), 'application/json'))}><Icon d={I.download} size={12} />Study + sessions (JSON, re-importable)</Btn>
            <Btn className="w-full justify-start" variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(report()); flash('Report copied'); } catch { flash('Copy blocked by the browser'); } }}><Icon d={I.copy} size={12} />Copy report</Btn>
            <p role="status" aria-live="polite" className="text-[11px] text-green-700">{msg}</p>
            <p className="text-[11px] text-ink-500">The report covers behavioural results, the A/B comparison, participant feedback, decision-factor assessments, accessibility, recommendations, references, and methodology & limitations. The developer spec export (Export tab) also includes the design rationale.</p>
          </div>
          <pre className="max-h-[70vh] overflow-auto rounded-lg border border-ink-200 bg-surface p-3 font-mono text-[11px] leading-relaxed text-ink-800">{report()}</pre>
        </div>
      )}

      {running && study && <ParticipantRunner study={study} variants={variants} sessions={data.sessions} onSave={(s: Session) => setData((d) => ({ ...d, sessions: [...d.sessions, s] }))} onExit={() => { setRunning(false); setSub('dashboard'); }} />}
    </div>
  );
}
