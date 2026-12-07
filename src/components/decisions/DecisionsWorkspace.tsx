// Decisions: the project's findings ranked (Backlog), what was decided about them (Decisions),
// experiments that test those decisions (Experiments) and analytics data that weighs them (Data).
import { useEffect, useMemo, useState } from 'react';
import { TopBarSlot, type Slots } from '../shell/Nav';
import { Btn, Segmented, cx } from '../ui';
import { useActiveProject } from '../../project/store';
import { collectFindings, type Collected } from '../../evidence/collect';
import { CONFIDENCE, SEVERITY_LABEL, type Finding, type FindingSource } from '../../evidence/finding';
import { opportunities, type Opportunity } from '../../decisions/data';
import { useLedger, STATUS } from '../../decisions/store';
import { readRoute, writeRoute } from '../../lib/route';
import { DecisionForm, takeDecisionOpen } from './DecideButton';
import { Ledger } from './Ledger';
import { Experiments } from './Experiments';
import { DataPanel } from './DataPanel';
import { Scenarios } from './Scenarios';
import { SEV_DOT, openSource } from './shared';
import { CommentCount, CommentThread } from '../cloud/Comments';

export type DecisionsTab = 'backlog' | 'decisions' | 'experiments' | 'scenarios' | 'data';
const TABS: { value: DecisionsTab; label: string }[] = [{ value: 'backlog', label: 'Backlog' }, { value: 'decisions', label: 'Decisions' }, { value: 'experiments', label: 'Experiments' }, { value: 'scenarios', label: 'Scenarios' }, { value: 'data', label: 'Data' }];
const SOURCE_LABEL: Record<FindingSource, string> = { audit: 'Page audit', flow: 'User flow', paywall: 'Paywall design' };

export function DecisionsWorkspace({ flash, slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const focus = useMemo(() => takeDecisionOpen(), []);
  const [tab, setTabState] = useState<DecisionsTab>(() => { if (focus) return 'decisions'; const t = readRoute()?.params.tab; return TABS.some((x) => x.value === t) ? (t as DecisionsTab) : 'backlog'; });
  const setTab = (t: DecisionsTab) => { setTabState(t); writeRoute({ mode: 'decisions', params: t === 'backlog' ? {} : { tab: t } }); };
  useEffect(() => { if (focus) writeRoute({ mode: 'decisions', params: { tab: 'decisions' } }); }, [focus]);
  const [planFor, setPlanFor] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBarSlot slots={slots} left={<span className="truncate text-[13px] font-semibold text-ink-900">Decisions <span className="font-normal text-ink-500">· {project.name}</span></span>} />
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-ink-200 bg-surface px-3 py-1.5">
        <div role="radiogroup" aria-label="Decisions view" className="flex items-center gap-1">
          {TABS.map((t) => (
            <button key={t.value} type="button" role="radio" aria-checked={tab === t.value} onClick={() => setTab(t.value)}
              className={cx('min-h-[28px] rounded-md px-2.5 text-[12.5px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', tab === t.value ? 'bg-accent-100 text-accent-700' : 'text-ink-600 hover:bg-ink-100')}>{t.label}</button>
          ))}
        </div>
        {project.goal && <span className="truncate text-[12px] text-ink-500">Goal: {project.goal}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-3 sm:p-4">
          {tab === 'backlog' && <Backlog key={project.id} projectId={project.id} flash={flash} onDecided={() => setTab('decisions')} />}
          {tab === 'decisions' && <Ledger focus={focus} flash={flash} onPlan={(id) => { setPlanFor(id); setTab('experiments'); }} onExperiment={() => setTab('experiments')} />}
          {tab === 'experiments' && <Experiments flash={flash} planFor={planFor} onPlanned={() => setPlanFor(null)} />}
          {tab === 'scenarios' && <Scenarios key={project.id} projectId={project.id} />}
          {tab === 'data' && <DataPanel flash={flash} />}
        </div>
      </div>
    </div>
  );
}

function Backlog({ projectId, flash, onDecided }: { projectId: string; flash: (m: string) => void; onDecided: () => void }) {
  const [data, setData] = useState<Collected | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => { let stop = false; setData(null); collectFindings(projectId).then((d) => { if (!stop) setData(d); }, () => { if (!stop) setData({ findings: [], sources: { pages: 0, flows: 0, paywalls: 0, missing: 0 } }); }); return () => { stop = true; }; }, [projectId, nonce]);
  const { decisions, datasets } = useLedger();
  const decided = useMemo(() => { const m = new Map<string, (typeof decisions)[number]>(); for (const d of decisions) for (const f of d.findings) if (!m.has(f.key)) m.set(f.key, d); return m; }, [decisions]);
  const [sources, setSources] = useState<Record<FindingSource, boolean>>({ audit: true, flow: true, paywall: true });
  const [hideDecided, setHideDecided] = useState(true);
  const [hideNotes, setHideNotes] = useState(true);
  const [sort, setSort] = useState<'opportunity' | 'priority'>('opportunity');
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deciding, setDeciding] = useState<Finding[] | null>(null);
  const list: Opportunity[] = useMemo(() => {
    if (!data) return [];
    const ops = opportunities(data.findings.filter((f) => sources[f.source.kind] && !(hideDecided && decided.has(f.key)) && !(hideNotes && f.severity === 'info')), datasets);
    return sort === 'priority' ? [...ops].sort((a, b) => b.priority.points - a.priority.points || a.finding.title.localeCompare(b.finding.title)) : ops;
  }, [data, sources, hideDecided, hideNotes, decided, datasets, sort]);
  if (!data) return <p role="status" className="text-[13px] text-ink-500">Gathering findings from the project’s pages, flows and designs…</p>;
  const n = (k: FindingSource) => data.findings.filter((f) => f.source.kind === k).length;
  const withData = list.filter((o) => o.reach).length;
  const togglePick = (k: string) => setPicked((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  return (
    <div className="space-y-3">
      <section aria-label="Summary" className="grid gap-2 sm:grid-cols-4">
        <Stat label="Findings" value={data.findings.length} note={`${data.sources.pages} page${data.sources.pages === 1 ? '' : 's'}, ${data.sources.flows} flow${data.sources.flows === 1 ? '' : 's'}, ${data.sources.paywalls} design${data.sources.paywalls === 1 ? '' : 's'}`} />
        <Stat label="Decided" value={data.findings.filter((f) => decided.has(f.key)).length} note={`${decisions.length} decision${decisions.length === 1 ? '' : 's'} in the ledger`} />
        <Stat label="Critical + major" value={data.findings.filter((f) => f.severity === 'critical' || f.severity === 'major').length} note="open and decided" />
        <Stat label="With traffic data" value={withData} note={datasets.length ? `from ${datasets.length} dataset${datasets.length === 1 ? '' : 's'}` : 'import a CSV in Data'} />
      </section>
      {data.sources.missing > 0 && <p className="rounded-md bg-amber-50 p-2 text-[12px] text-amber-900">{data.sources.missing} page capture{data.sources.missing === 1 ? ' is' : 's are'} no longer stored in this browser, so {data.sources.missing === 1 ? 'its' : 'their'} findings are missing. Capture the page again in the Audit.</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-ink-200 bg-surface p-2 text-[12.5px]">
        <span className="font-medium text-ink-600">Show</span>
        {(['audit', 'flow', 'paywall'] as FindingSource[]).map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={sources[k]} onChange={(e) => setSources({ ...sources, [k]: e.target.checked })} />{SOURCE_LABEL[k]} ({n(k)})</label>)}
        <label className="flex items-center gap-1"><input type="checkbox" checked={hideDecided} onChange={(e) => setHideDecided(e.target.checked)} />Hide decided</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={hideNotes} onChange={(e) => setHideNotes(e.target.checked)} />Hide notes</label>
        <span className="ml-auto flex items-center gap-2">
          <Segmented label="Order" value={sort} onChange={setSort} options={[{ value: 'opportunity', label: 'Opportunity', title: 'Priority × share of sessions; pages without data after' }, { value: 'priority', label: 'Priority', title: 'Severity × confidence' }]} />
          <Btn size="xs" onClick={() => setNonce(nonce + 1)}>Refresh</Btn>
        </span>
      </div>
      {picked.size > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg border border-accent-300 bg-accent-50 p-2 text-[12.5px]">
          <span>{picked.size} selected</span>
          <Btn size="xs" variant="primary" onClick={() => setDeciding(data.findings.filter((f) => picked.has(f.key)))}>Decide on selected…</Btn>
          <Btn size="xs" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Btn>
        </div>
      )}
      {!data.findings.length ? (
        <div className="rounded-lg border border-dashed border-ink-300 p-6 text-center text-[13px] text-ink-600">No findings in this project yet. Audit a page, map a flow or design a paywall, and its findings appear here, ranked.</div>
      ) : !list.length ? <p className="text-[13px] text-ink-600">Nothing matches these filters.</p> : (
        <ol className="space-y-1.5">
          {list.map((o, idx) => {
            const f = o.finding, d = decided.get(f.key), isOpen = open === f.key;
            return (
              <li key={f.key} className={cx('rounded-lg border bg-surface', isOpen ? 'border-accent-400' : 'border-ink-200')}>
                <div className="flex items-start gap-2 p-2">
                  <input type="checkbox" aria-label={`Select “${f.title}”`} checked={picked.has(f.key)} onChange={() => togglePick(f.key)} className="mt-1" />
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : f.key)} className="min-w-0 flex-1 text-left">
                    <span className="flex items-start gap-2">
                      <span className="w-6 flex-none pt-px text-right text-[11.5px] tabular-nums text-ink-400">{idx + 1}</span>
                      <span aria-hidden className={cx('mt-1.5 h-2.5 w-2.5 flex-none rounded-full', SEV_DOT[f.severity])} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-ink-900"><span className="sr-only">{SEVERITY_LABEL[f.severity]}: </span>{f.title} <CommentCount kind="finding" id={f.key} /></span>
                        <span className="block truncate text-[11.5px] text-ink-500">{SOURCE_LABEL[f.source.kind]} · {f.source.label}{f.where ? ` · ${f.where}` : ''}</span>
                      </span>
                      <span className="flex-none text-right text-[11.5px] tabular-nums">
                        {o.score !== null ? <span className="block"><span className="font-semibold text-ink-900">{o.score}</span> <span className="text-ink-500">opportunity</span></span> : <span className="block text-ink-400">no traffic data</span>}
                        <span className="block text-ink-500">priority {o.priority.points}</span>
                      </span>
                    </span>
                  </button>
                </div>
                {d && <p className="-mt-1 px-2 pb-2 pl-[68px] text-[11.5px]"><span className={cx('rounded px-1.5 py-px font-medium', STATUS[d.status].tone)}>{STATUS[d.status].label}</span> {d.title}</p>}
                {isOpen && (
                  <div className="space-y-2 border-t border-ink-100 p-3 pl-[68px] text-[12.5px]">
                    <p className="text-ink-700">{f.problem}</p>
                    <p><strong>Do:</strong> {f.recommendation}</p>
                    <p className="text-[11.5px] text-ink-600"><span className="rounded bg-ink-100 px-1.5 py-px font-medium">{CONFIDENCE[f.evidence].label}</span> {CONFIDENCE[f.evidence].meaning}{f.reference ? ` Source: ${f.reference}.` : ''}</p>
                    <dl className="grid gap-1 rounded-md bg-ink-50 p-2 text-[11.5px] sm:grid-cols-[120px_1fr]">
                      <dt className="font-medium text-ink-600">Priority</dt><dd>{o.priority.formula}</dd>
                      <dt className="font-medium text-ink-600">Opportunity</dt><dd>{o.formula}{o.reach?.rate !== undefined ? ` Conversion rate on that page: ${(o.reach.rate * 100).toFixed(2)}%.` : ''}</dd>
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      {!d && <Btn size="xs" variant="primary" onClick={() => setDeciding([f])}>Make a decision…</Btn>}
                      <Btn size="xs" onClick={() => openSource(f)}>Open in {f.source.kind === 'audit' ? 'Audit' : f.source.kind === 'flow' ? 'Flows' : 'Paywall & Checkout'}</Btn>
                    </div>
                    <CommentThread kind="finding" id={f.key} flash={flash} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <details className="rounded-lg border border-ink-200 bg-surface p-3 text-[12px] text-ink-700">
        <summary className="cursor-pointer font-medium text-ink-900">How the backlog is ordered</summary>
        <div className="mt-2 space-y-1.5">
          <p><strong>Priority</strong> = severity points × confidence. Severity points are the same deductions the Audit uses for category scores: critical 30, major 15, minor 6, note 0.</p>
          <p><strong>Confidence</strong> depends on the evidence behind a finding: {Object.values(CONFIDENCE).map((c) => `${c.label.toLowerCase()} ${c.factor}`).join(', ')}. These are our fixed weights, not measured probabilities.</p>
          <p><strong>Opportunity</strong> = priority × the page’s share of sessions in your imported data (a critical, measured problem on a page with half the sessions scores 15). It favours problems on pages many people see. It is not a forecast of extra conversions. Findings on pages without data are listed after, by priority.</p>
        </div>
      </details>
      {deciding && <DecisionForm findings={deciding} onClose={() => setDeciding(null)} onSaved={() => { setDeciding(null); setPicked(new Set()); flash('Decision recorded'); onDecided(); }} />}
    </div>
  );
}

const Stat = ({ label, value, note }: { label: string; value: number; note: string }) => (
  <div className="rounded-lg border border-ink-200 bg-surface p-2.5"><p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">{label}</p><p className="text-[20px] font-semibold tabular-nums text-ink-950">{value}</p><p className="truncate text-[11px] text-ink-500">{note}</p></div>
);
