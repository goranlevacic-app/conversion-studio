// Decisions: the project's findings ranked (Backlog), what was decided about them (Decisions),
// experiments that test those decisions (Experiments) and analytics data that weighs them (Data).
import { countFindings, severityLine, notCounted, OPEN_DEFINITION } from '../../evidence/counts';
import { markFindingRead } from '../../onboarding/checklist';
import { useEffect, useMemo, useState } from 'react';
import type { Slots } from '../shell/Nav';
import { Btn, PageHeader, PageTabs, Segmented, cx, WIDTH, useMedia } from '../ui';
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

export function DecisionsWorkspace({ flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const focus = useMemo(() => takeDecisionOpen(), []);
  const [tab, setTabState] = useState<DecisionsTab>(() => { if (focus) return 'decisions'; const t = readRoute()?.params.tab; return TABS.some((x) => x.value === t) ? (t as DecisionsTab) : 'backlog'; });
  const setTab = (t: DecisionsTab) => { setTabState(t); writeRoute({ mode: 'decisions', params: t === 'backlog' ? {} : { tab: t } }); };
  useEffect(() => { if (focus) writeRoute({ mode: 'decisions', params: { tab: 'decisions' } }); }, [focus]);
  const [planFor, setPlanFor] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Decisions" description={project.goal ? <>Goal: {project.goal}</> : 'Every finding in the project ranked, what you decided about it and why, and the experiments that check the result.'}>
        <PageTabs label="Decisions view" value={tab} onChange={setTab} options={TABS} />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto bg-background">
        <div className={cx(WIDTH.working, 'p-4 sm:p-6')}>
          {tab === 'backlog' && <Backlog key={project.id} projectId={project.id} flash={flash} onDecided={() => setTab('decisions')} onTab={setTab} />}
          {tab === 'decisions' && <Ledger focus={focus} flash={flash} onPlan={(id) => { setPlanFor(id); setTab('experiments'); }} onExperiment={() => setTab('experiments')} />}
          {tab === 'experiments' && <Experiments flash={flash} planFor={planFor} onPlanned={() => setPlanFor(null)} />}
          {tab === 'scenarios' && <Scenarios key={project.id} projectId={project.id} />}
          {tab === 'data' && <DataPanel flash={flash} />}
        </div>
      </div>
    </div>
  );
}

function Backlog({ projectId, flash, onDecided, onTab }: { projectId: string; flash: (m: string) => void; onDecided: () => void; onTab: (t: DecisionsTab) => void }) {
  const [data, setData] = useState<Collected | null>(null);
  const [nonce, setNonce] = useState(0);
  // One detail panel in the page: beside the list on wide screens, under the open row otherwise.
  const wide = useMedia('(min-width: 1280px)');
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
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Gathering findings from the project’s pages, flows and designs…</p>;
  const n = (k: FindingSource) => data.findings.filter((f) => f.source.kind === k).length;
  const withData = list.filter((o) => o.reach).length;
  // Same definition as the Overview and Page audits (evidence/counts).
  const counts = countFindings(data.findings, decided);
  const detailOf = (o: (typeof list)[number]) => {
    const f = o.finding, d = decided.get(f.key);
    return (
      <div className="space-y-2 text-sm">
        <p className="text-subtle-foreground">{f.problem}</p>
        <p><strong>Do:</strong> {f.recommendation}</p>
        <p className="text-xs text-subtle-foreground"><span className="rounded bg-muted px-1.5 py-px font-medium">{CONFIDENCE[f.evidence].label}</span> {CONFIDENCE[f.evidence].meaning}{f.reference ? ` Source: ${f.reference}.` : ''}</p>
        <dl className="grid gap-1 rounded-md bg-card-2 p-2 text-xs sm:grid-cols-[100px_1fr]">
          <dt className="font-medium text-subtle-foreground">Priority</dt><dd>{PRIORITY_WORD(o.priority.points).label}: {o.priority.formula}</dd>
          <dt className="font-medium text-subtle-foreground">Opportunity</dt><dd>{o.formula}{o.reach?.rate !== undefined ? ` Conversion rate on that page: ${(o.reach.rate * 100).toFixed(2)}%.` : ''}</dd>
        </dl>
        <div className="flex flex-wrap gap-2">
          {!d && <Btn size="xs" variant="primary" onClick={() => setDeciding([f])}>Make a decision…</Btn>}
          <Btn size="xs" onClick={() => openSource(f)}>Open in {f.source.kind === 'audit' ? 'Audit' : f.source.kind === 'flow' ? 'Flows' : 'Paywall & Checkout'}</Btn>
        </div>
        <CommentThread kind="finding" id={f.key} flash={flash} />
      </div>
    );
  };
  const togglePick = (k: string) => setPicked((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  return (
    <div className="space-y-3">
      <section aria-label="Summary" className="grid gap-2 sm:grid-cols-4">
        <Stat label="Open findings" value={counts.open} note={[severityLine(counts), notCounted(counts)].filter(Boolean).join(' · ')} title={OPEN_DEFINITION} />
        <Stat label="Decided" value={counts.decided} note={`${decisions.length} decision${decisions.length === 1 ? '' : 's'} in the ledger`} />
        <Stat label="Critical + major" value={counts.critical + counts.major} note="open" />
        <Stat label="With traffic data" value={withData} note={datasets.length ? `from ${datasets.length} dataset${datasets.length === 1 ? '' : 's'}` : 'import a CSV in Data'} />
      </section>
      {data.sources.missing > 0 && <p className="rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">{data.sources.missing} page capture{data.sources.missing === 1 ? ' is' : 's are'} no longer stored in this browser, so {data.sources.missing === 1 ? 'its' : 'their'} findings are missing. Capture the page again in the Audit.</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card p-2 text-sm">
        <span className="font-medium text-subtle-foreground">Show</span>
        {(['audit', 'flow', 'paywall'] as FindingSource[]).map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={sources[k]} onChange={(e) => setSources({ ...sources, [k]: e.target.checked })} />{SOURCE_LABEL[k]} ({n(k)})</label>)}
        <label className="flex items-center gap-1"><input type="checkbox" checked={hideDecided} onChange={(e) => setHideDecided(e.target.checked)} />Hide decided</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={hideNotes} onChange={(e) => setHideNotes(e.target.checked)} />Hide notes</label>
        <span className="ml-auto flex items-center gap-2">
          <Segmented label="Order" value={sort} onChange={setSort} options={[{ value: 'opportunity', label: 'Opportunity', title: 'Priority × share of sessions; pages without data after' }, { value: 'priority', label: 'Priority', title: 'Severity × confidence' }]} />
          <Btn size="xs" onClick={() => setNonce(nonce + 1)}>Refresh</Btn>
        </span>
      </div>
      {picked.size > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg border border-accent-300 bg-primary-soft p-2 text-sm">
          <span>{picked.size} selected</span>
          <Btn size="xs" variant="primary" onClick={() => setDeciding(data.findings.filter((f) => picked.has(f.key)))}>Decide on selected…</Btn>
          <Btn size="xs" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Btn>
        </div>
      )}
      {!data.findings.length ? (
        <div className="rounded-lg border border-dashed border-border-strong p-6 text-center text-sm text-subtle-foreground">No findings in this project yet. Audit a page, map a flow or design a paywall, and its findings appear here, ranked.</div>
      ) : !list.length ? (() => {
        // Say what the filters hide, and offer to show it, instead of an empty list under a non-zero count.
        const off = data.findings.filter((f) => !sources[f.source.kind]).length;
        const dec = data.findings.filter((f) => sources[f.source.kind] && hideDecided && decided.has(f.key)).length;
        const notes = data.findings.filter((f) => sources[f.source.kind] && !(hideDecided && decided.has(f.key)) && hideNotes && f.severity === 'info').length;
        const parts = [dec && `${dec} already decided`, notes && `${notes} note${notes === 1 ? '' : 's'} (no action needed)`, off && `${off} from sources turned off`].filter(Boolean);
        const total = dec + notes + off;
        return (
          <div role="status" className="rounded-lg border border-dashed border-border-strong p-5 text-sm text-subtle-foreground">
            <p><strong className="text-foreground">{total} finding{total === 1 ? ' is' : 's are'} hidden by the filters above</strong>{parts.length ? `: ${parts.join(', ')}.` : '.'}{dec && dec === total ? ' Everything open has a decision.' : ''}</p>
            <Btn size="sm" variant="outline" className="mt-2" onClick={() => { setHideDecided(false); setHideNotes(false); setSources({ audit: true, flow: true, paywall: true }); }}>Show them</Btn>
          </div>
        );
      })() : (
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start xl:gap-3">
        <div>
        {!datasets.length && <p className="mb-1.5 text-xs text-muted-foreground">No traffic data yet, so findings are ranked by priority (severity × confidence). <button type="button" className="font-medium text-primary-text underline" onClick={() => onTab('data')}>Import analytics</button> to rank them by opportunity.</p>}
        <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          {list.map((o, idx) => {
            const f = o.finding, d = decided.get(f.key), isOpen = open === f.key;
            return (
              <li key={f.key} className={cx('bg-card', isOpen && 'bg-primary-soft/40 shadow-[inset_3px_0_0_rgb(var(--accent-600))]')}>
                <div className="flex items-start gap-2 px-2 py-1.5">
                  <input type="checkbox" aria-label={`Select “${f.title}”`} checked={picked.has(f.key)} onChange={() => togglePick(f.key)} className="mt-1 h-4 w-4" />
                  <button type="button" aria-expanded={isOpen} onClick={() => { if (!isOpen) markFindingRead(projectId); setOpen(isOpen ? null : f.key); }} className="min-w-0 flex-1 text-left">
                    <span className="flex items-start gap-2">
                      <span className="w-6 flex-none pt-px text-right text-xs tabular-nums text-muted-foreground">{idx + 1}</span>
                      <span aria-hidden className={cx('mt-1.5 h-2.5 w-2.5 flex-none rounded-full', SEV_DOT[f.severity])} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground"><span className="sr-only">{SEVERITY_LABEL[f.severity]}: </span>{f.title} <CommentCount kind="finding" id={f.key} /></span>
                        <span className="block truncate text-xs text-muted-foreground">{SOURCE_LABEL[f.source.kind]} · {f.source.label}{f.where ? ` · ${f.where}` : ''}</span>
                      </span>
                      <span className="flex-none pt-px text-right text-xs tabular-nums" title={o.score !== null ? o.formula : o.priority.formula}>
                        {o.score !== null ? <><span className="font-semibold text-foreground">{o.score}</span> <span className="text-muted-foreground">opportunity</span></> : <span className={cx('rounded px-1.5 py-px font-medium', PRIORITY_WORD(o.priority.points).tone)}>{PRIORITY_WORD(o.priority.points).label}</span>}
                      </span>
                    </span>
                  </button>
                </div>
                {d && <p className="-mt-1 px-2 pb-1.5 pl-[68px] text-xs"><span className={cx('rounded px-1.5 py-px font-medium', STATUS[d.status].tone)}>{STATUS[d.status].label}</span> {d.title}</p>}
                {isOpen && !wide && <div className="border-t border-border p-3 pl-[68px]">{detailOf(o)}</div>}
              </li>
            );
          })}
        </ol>
        </div>
        {wide && <aside aria-label="Finding detail" className="sticky top-3 rounded-xl border border-border bg-card p-3 shadow-xs">
          {(() => { const o = list.find((x) => x.finding.key === open); return o ? <><h3 className="mb-2 text-sm font-semibold text-foreground">{o.finding.title}</h3>{detailOf(o)}</> : <p className="text-sm text-muted-foreground">Select a finding to see the problem, what to do, how it was ranked and its discussion.</p>; })()}
        </aside>}
        </div>
      )}
      <details className="rounded-lg border border-border bg-card p-3 text-xs text-subtle-foreground">
        <summary className="cursor-pointer font-medium text-foreground">How the backlog is ordered</summary>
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

/** Priority points as a word: critical × high confidence is 30; major × high is 15; minor is 6 or less. */
const PRIORITY_WORD = (p: number) => (p >= 20 ? { label: 'High', tone: 'bg-destructive-50 text-destructive-text' } : p >= 8 ? { label: 'Medium', tone: 'bg-warning-50 text-warning-text' } : { label: 'Low', tone: 'bg-muted text-subtle-foreground' });

const Stat = ({ label, value, note, title }: { label: string; value: number; note: string; title?: string }) => (
  <div className="rounded-lg border border-border bg-card p-2.5" title={title}><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="text-xl font-semibold tabular-nums text-foreground">{value}</p><p className="text-2xs text-muted-foreground">{note}</p></div>
);
