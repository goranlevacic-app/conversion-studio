import { groupOpportunities } from '../../decisions/group';
import { track } from '../../lib/usage';
import { UsageAsk } from '../shell/UsageConsent';
import { WeekCard } from './WeekCard';
import { fixFirst } from '../../decisions/fixFirst';
import { FixFirstList } from '../decisions/FixFirst';
import { TrustChip } from '../accuracy/TrustChip';
import { GoalPrompt } from '../shell/ProjectContext';
import { useAccuracy } from '../../accuracy/labels';
import { opportunities } from '../../decisions/data';
// The project at a glance: what has been audited, what is open, what to fix next, what was decided and
// tested, and what happened recently. Every figure is counted from the project's own data; where there
// is none, the card says so instead of showing a number.
import { allTests, readStudies, readPaywallList } from '../../decisions/tests';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { readIndex, requestAuditOpen, type PageRef, isActive, AUDIT_INDEX_EVENT, previousOf } from '../../audit/pages';
import { changeSince } from '../../audit/compare';
import { CATEGORIES } from '../../audit/engine';
import { collectFindings, type Collected } from '../../evidence/collect';
import { countFindings, isOpen, severityLine, notCounted, OPEN_DEFINITION } from '../../evidence/counts';
import { SEVERITY_LABEL, type Finding } from '../../evidence/finding';
import { readDecisions, readExperiments, STATUS, LEDGER_EVENT, type DecisionRecord, type ExperimentRecord } from '../../decisions/store';
import { readFlows } from '../../flows/store';
import { useMonitors } from '../../monitor/store';
import { inProject, useActiveProject } from '../../project/store';
import { writeRoute } from '../../lib/route';
import type { AnalysisKind, Mode } from '../shell/Nav';
import { refOverall, useWeights } from '../../scoring/weights';
import { presetLabel } from '../scoring/Dimensions';
import { Alert, Badge, BasisChip, Btn, Card, EmptyState, Icon, PageHeader, Stat, StatStrip, cx, scoreToneCls, WIDTH } from '../ui';

const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
const SEV_DOT: Record<string, string> = { critical: 'bg-destructive', major: 'bg-orange-500', minor: 'bg-warning-400', info: 'bg-ink-300' };

const ago = (iso?: string) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
};
const host = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

function useLedger() {
  const [v, setV] = useState(() => ({ decisions: readDecisions(), experiments: readExperiments() }));
  useEffect(() => { const on = () => setV({ decisions: readDecisions(), experiments: readExperiments() }); window.addEventListener(LEDGER_EVENT, on); window.addEventListener('storage', on); return () => { window.removeEventListener(LEDGER_EVENT, on); window.removeEventListener('storage', on); }; }, []);
  return v;
}

export function Overview({ onMode, onAnalyze }: { onMode: (m: Mode) => void; onAnalyze: (k: AnalysisKind) => void }) {
  const project = useActiveProject();
  // Re-read when analyses are added, renamed or archived anywhere (the sample adds its pages after this mounts).
  const [indexRev, setIndexRev] = useState(0);
  useEffect(() => { const on = () => setIndexRev((n) => n + 1); window.addEventListener(AUDIT_INDEX_EVENT, on); return () => window.removeEventListener(AUDIT_INDEX_EVENT, on); }, []);
  const pages = useMemo(() => readIndex().filter((p) => inProject(p, project.id) && !p.variant && isActive(p)), [project.id, indexRev]);
  const flows = useMemo(() => readFlows().filter((f) => inProject(f, project.id)), [project.id]);
  const ledger = useLedger();
  const weights = useWeights(project.id);
  const decisions = ledger.decisions.filter((d) => inProject(d, project.id));
  const experiments = ledger.experiments.filter((x) => inProject(x, project.id));
  const monitors = useMonitors().filter((m) => inProject(m, project.id));
  const [data, setData] = useState<Collected | null>(null);
  useEffect(() => { let stop = false; void collectFindings(project.id).then((d) => { if (!stop) setData(d); }, () => { if (!stop) setData({ findings: [], sources: { pages: 0, flows: 0, paywalls: 0, missing: 0 } }); }); return () => { stop = true; }; }, [project.id, pages.length]);

  const decided = useMemo(() => new Set(decisions.flatMap((d) => d.findings.map((f) => f.key))), [decisions]);
  // One definition of open findings, shared with Decisions and Page audits (evidence/counts).
  const open = (data?.findings ?? []).filter((f) => isOpen(f, decided));
  const counts = countFindings(data?.findings ?? [], decided);
  // One line per problem, as in the backlog: the same rule on several pages is one line naming them.
  const ctx = { outcome: project.outcome, device: project.device };
  const acc = useAccuracy();
  const picks = useMemo(() => fixFirst(open, ctx), [data, decided, project.outcome, project.device, acc]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = new Set(picks.map((p) => p.finding.title));
  const next = groupOpportunities(opportunities(open, []), 'priority').filter((g) => !picked.has(g.lead.finding.title)).slice(0, 5).map((g) => ({ f: g.lead.finding, pages: g.items.map((x) => x.finding.source.label) }));
  const byCat = Object.entries(open.reduce<Record<string, number>>((m, f) => { m[f.category] = (m[f.category] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 7);
  const lastCapture = pages.map((p) => p.capturedAt).sort().slice(-1)[0];
  const scored = pages.filter((p) => p.overall !== null);

  const openFinding = (f: Finding) => {
    if (f.source.kind === 'audit') { writeRoute({ mode: 'audit', id: f.source.refId, params: { issue: f.rule } }, true); requestAuditOpen(f.source.refId); onMode('audit'); }
    else if (f.source.kind === 'flow') { writeRoute({ mode: 'flows', id: f.source.refId, params: {} }, true); onMode('flows'); }
    else onMode('design');
  };
  const openPage = (p: PageRef) => { writeRoute({ mode: 'audit', id: p.captureId, params: {} }, true); requestAuditOpen(p.captureId); onMode('audit'); };

  const empty = !pages.length && !flows.length && !decisions.length && !(data?.sources.paywalls);
  const header = (
    <PageHeader width="working" eyebrow={project.name} title="Overview"
      description={project.goal || 'Pages you audited, what is open, what to fix next, and what you decided and tested.'}
      actions={<><Btn size="md" onClick={() => onAnalyze('figma')}><Icon d="M9 3v18M15 3v18M3 9h18M3 15h18" size={14} />Import from Figma</Btn><Btn size="md" variant="primary" onClick={() => onAnalyze('live')}><Icon d="M12 5v14M5 12h14" size={14} />Analyze a page</Btn></>} />
  );
  if (empty) return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      {header}
      <div className={cx(WIDTH.working, 'p-4 sm:p-6 lg:p-8')}>
        <Card>
          <EmptyState icon="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" title={`Nothing in “${project.name}” yet`} body="Start by auditing a page. Everything else (the backlog, decisions, experiments, reports) builds on what the audit finds." actions={<Btn size="md" variant="primary" onClick={() => onAnalyze('live')}>Analyze a live page</Btn>} />
          <ol className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
            {[
              { n: 1, t: 'Audit a page', b: 'Capture any address at phone, tablet and desktop sizes, or import Figma frames. Findings are marked measured or judged.', a: () => onAnalyze('live'), l: 'Analyze a page' },
              { n: 2, t: 'Decide what to fix', b: 'Every finding in the project is ranked in one backlog. Record what you decided and why, then plan a test.', a: () => onMode('decisions'), l: 'Open Decisions' },
              { n: 3, t: 'Edit, measure, report', b: 'Change the page on the design canvas, measure the change on the live page, and share a report.', a: () => onMode('reports'), l: 'Open Reports' },
            ].map((s) => (
              <li key={s.n} className="rounded-lg border border-border p-3.5">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-accent-100 text-xs font-semibold text-primary-text">{s.n}</span>
                <h3 className="mt-2 text-sm font-semibold text-foreground">{s.t}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.b}</p>
                <button type="button" onClick={s.a} className="mt-2 text-sm font-medium text-primary-text hover:underline">{s.l} →</button>
              </li>
            ))}
          </ol>
          {!project.sample && <p className="mt-4 rounded-md border border-border bg-card-2 p-3 text-sm text-subtle-foreground">Want to see a finished project first? <button type="button" onClick={() => { location.hash = '#/sample'; }} className="font-medium text-primary-text hover:underline">Open the sample project</button>: a fictional notes app with three audited pages, a sign-up flow, design analysis, decisions and a planned experiment. It opens as a separate project; your own work isn’t touched.</p>}
          <p className="mt-4 text-sm text-muted-foreground">Working on a paywall or checkout instead? <button type="button" onClick={() => onMode('design')} className="font-medium text-primary-text hover:underline">Open the Paywall & Checkout studio</button>.</p>
        </Card>
      </div>
    </div>
  );

  const shipped = decisions.filter((d) => d.status === 'shipped' || d.status === 'validated').length;
  const running = experiments.filter((x) => x.status === 'running').length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      {header}
      {project.sample && <div className={cx(WIDTH.working, 'px-4 pt-4 sm:px-6 lg:px-8')}><Alert tone="info" title="This is the sample project">Northwind Notes is a fictional company, audited by Conversion Studio to show what a project looks like. Change anything you like; your own projects aren’t affected. Remove it from the project menu when you’re done.</Alert></div>}
      <div className={cx(WIDTH.working, 'space-y-4 p-4 sm:p-6 lg:p-8')}>
        <StatStrip className="grid-cols-2 lg:grid-cols-4">
          <Stat flat label="Pages audited" value={pages.length} sub={lastCapture ? `Last captured ${ago(lastCapture)}` : 'None yet'} onClick={() => onMode('audit')} />
          <Stat flat label="Open findings" value={data ? counts.open : '…'} tone={data && counts.critical ? 'bad' : undefined} sub={data ? severityLine(counts) : 'Counting…'} title={OPEN_DEFINITION} onClick={() => onMode('decisions')} />
          <Stat flat label="Decisions" value={decisions.length} sub={decisions.length ? `${shipped} shipped or validated` : 'None recorded yet'} onClick={() => onMode('decisions')} />
          {(() => { const tests = allTests(project.id, experiments, readStudies(), readPaywallList()); const people = tests.filter((t) => t.kind === 'people').length; return (
            <Stat flat label="Tests" value={tests.length} sub={tests.length ? `${running} experiment${running === 1 ? '' : 's'} running · ${people} with people` : 'None planned yet'} onClick={() => { writeRoute({ mode: 'decisions', params: { tab: 'tests' } }, true); onMode('decisions'); }} />); })()}
        </StatStrip>

        {!project.outcome && <GoalPrompt project={project} />}
        <UsageAsk ready={pages.length > 0 && !project.sample} />
        {picks.length > 0 && <FixFirstList picks={picks} where="overview" ctx={ctx} sample={!!project.sample} onOpen={openFinding} />}

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2" title="Next in the backlog" description="The other open findings, ranked by severity × confidence, one line per problem. A heuristic, not a conversion forecast." actions={<Btn size="xs" variant="ghost" onClick={() => onMode('decisions')}>Full backlog →</Btn>} bodyClass="px-0 pb-1">
            {!data ? <Skeleton rows={5} /> : next.length ? (
              <ol className="divide-y divide-border border-t border-border">
                {next.map(({ f, pages: on }) => (
                  <li key={f.key}>
                    <button type="button" onClick={() => { track('finding_opened', { from: 'overview', basis: f.evidence === 'measured' ? 'measured' : 'judged', sample: !!project.sample }); openFinding(f); }} className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover focus:outline-none focus-visible:bg-card-2">
                      <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', SEV_DOT[f.severity])} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{f.title}</span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{on.length > 1 ? `${on.length} pages: ${on.map((x) => x.replace(/^Sample: /, '')).join(', ')}` : f.source.label} · {CAT_LABEL[f.category] ?? f.category}</span>
                      </span>
                      <span className="hidden flex-none items-center gap-1.5 sm:flex">
                        <BasisChip basis={f.evidence === 'measured' ? 'measured' : 'judged'} />
                        <TrustChip rule={f.rule} />
                        <span className="w-14 text-right text-xs text-muted-foreground">{SEVERITY_LABEL[f.severity]}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : <p className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">{picks.length ? 'Nothing else open beyond the three above.' : 'No open findings. Everything found has a decision.'}</p>}
          </Card>

          <Card title="Open findings by area" description={data ? `${counts.open} open across ${data.sources.pages} page${data.sources.pages === 1 ? '' : 's'}, ${data.sources.flows} flow${data.sources.flows === 1 ? '' : 's'} and ${data.sources.paywalls} design${data.sources.paywalls === 1 ? '' : 's'}. ${notCounted(counts)}${notCounted(counts) ? '.' : ''}`.trim() : undefined}>
            {!data ? <Skeleton rows={5} /> : byCat.length ? (
              <ul className="space-y-2.5">
                {byCat.map(([c, n]) => (
                  <li key={c}>
                    <div className="flex items-baseline justify-between text-sm"><span className="text-foreground">{CAT_LABEL[c] ?? c}</span><span className="tabular-nums text-muted-foreground">{n}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-accent-500" style={{ width: `${Math.max(4, (100 * n) / byCat[0][1])}%` }} /></div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Nothing open.</p>}
            {data?.sources.missing ? <p className="mt-3 text-xs text-muted-foreground">{data.sources.missing} page(s) aren’t stored in this browser and are left out.</p> : null}
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2" title="Pages" description={scored.length ? `Design-quality score: a heuristic across 12 dimensions (weights: ${presetLabel(weights.preset)}), not a measured conversion rate.` : undefined} actions={<Btn size="xs" variant="ghost" onClick={() => onMode('audit')}>All pages →</Btn>} bodyClass="px-0 pb-1">
            {pages.length ? (
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full min-w-[520px] text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Page</th><th className="px-2 py-2 font-medium">Type</th><th className="px-2 py-2 text-right font-medium">Score</th><th className="px-2 py-2 font-medium">Monitoring</th><th className="px-4 py-2 text-right font-medium">Captured</th></tr></thead>
                  <tbody className="divide-y divide-border border-t border-border">
                    {pages.slice(0, 8).map((p) => {
                      const mon = monitors.find((m) => m.url === p.url);
                      return (
                        <tr key={p.captureId} className="hover:bg-hover">
                          <td className="max-w-[260px] px-4 py-2"><button type="button" onClick={() => openPage(p)} className="block max-w-full text-left focus:outline-none focus-visible:underline"><span className="block truncate font-medium text-foreground">{p.title}</span><span className="block truncate text-xs text-muted-foreground">{p.source === 'figma' ? 'Figma' : host(p.url)}</span></button></td>
                          <td className="px-2 py-2 text-subtle-foreground">{p.pageType}</td>
                          <td className={cx('px-2 py-2 text-right font-semibold tabular-nums', scoreToneCls(refOverall(p, weights.weights)))}>{refOverall(p, weights.weights) ?? '–'}
                            {(() => { const prev = previousOf(p, pages); const ch = prev ? changeSince(refOverall(p, weights.weights), refOverall(prev, weights.weights), prev.capturedAt) : null; return ch ? <span className="block whitespace-nowrap text-2xs font-normal text-muted-foreground">{ch}</span> : null; })()}
                          </td>
                          <td className="px-2 py-2">{mon ? <Badge tone={mon.unseen ? 'warn' : 'good'}>{mon.unseen ? `${mon.unseen} new change${mon.unseen === 1 ? '' : 's'}` : mon.paused ? 'Paused' : mon.every === 'daily' ? 'Daily' : 'Weekly'}</Badge> : <span className="text-muted-foreground">–</span>}</td>
                          <td className="whitespace-nowrap px-4 py-2 text-right text-muted-foreground">{ago(p.capturedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {pages.length > 8 && <p className="px-4 py-2 text-xs text-muted-foreground">{pages.length - 8} more in Page audits.</p>}
              </div>
            ) : <p className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">No pages audited yet. <button type="button" onClick={() => onAnalyze('live')} className="font-medium text-primary-text hover:underline">Analyze a page</button></p>}
          </Card>

          <div className="space-y-4">
            <WeekCard project={project} open={counts.open} rev={`${ledger.decisions.length}-${ledger.experiments.length}-${monitors.map((m) => m.runs.length).join(",")}-${pages.length}`} />
            <Card title="Recent activity">
              <Activity pages={pages} decisions={decisions} experiments={experiments} monitors={monitors} flows={flows} onMode={onMode} />
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function Skeleton({ rows }: { rows: number }) {
  return <div role="status" aria-label="Loading" className="space-y-3 px-4 py-2">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-4 animate-pulse rounded bg-muted" style={{ width: `${90 - i * 9}%` }} />)}</div>;
}

type Ev = { at: string; text: ReactNode; icon: string; mode: Mode };
function Activity({ pages, decisions, experiments, monitors, flows, onMode }: { pages: PageRef[]; decisions: DecisionRecord[]; experiments: ExperimentRecord[]; monitors: ReturnType<typeof useMonitors>; flows: ReturnType<typeof readFlows>; onMode: (m: Mode) => void }) {
  const ev = ([
    ...pages.map((p) => ({ at: p.capturedAt, text: <>Audited <b className="font-medium text-foreground">{p.title}</b></>, icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', mode: 'audit' as Mode })),
    ...decisions.flatMap((d) => d.history.map((h) => ({ at: h.at, text: <>{STATUS[h.status].label}: <b className="font-medium text-foreground">{d.title}</b></>, icon: 'M9 11l3 3 8-8', mode: 'decisions' as Mode }))),
    ...experiments.flatMap((x): Ev[] => [
      ...(x.startedAt ? [{ at: x.startedAt, text: <>Started test <b className="font-medium text-foreground">{x.name}</b></>, icon: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3', mode: 'decisions' as Mode }] : []),
      ...(x.endedAt ? [{ at: x.endedAt, text: <>Concluded <b className="font-medium text-foreground">{x.name}</b></>, icon: 'M5 12.5l4.5 4.5L19 7', mode: 'decisions' as Mode }] : []),
    ]),
    ...monitors.flatMap((m) => m.runs.slice(-3).map((r) => ({ at: r.at, text: r.error ? <>Monitoring failed on <b className="font-medium text-foreground">{m.title}</b></> : <>Re-checked <b className="font-medium text-foreground">{m.title}</b>{r.overall !== null ? ` · score ${r.overall}` : ''}</>, icon: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4', mode: 'audit' as Mode }))),
    ...flows.map((f) => ({ at: f.createdAt, text: <>Mapped flow <b className="font-medium text-foreground">{f.name}</b></>, icon: 'M5 6h4v4H5zM15 14h4v4h-4zM9 8h3a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2', mode: 'flows' as Mode })),
  ] as Ev[]).filter((e) => e.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  if (!ev.length) return <p className="text-sm text-muted-foreground">Nothing yet.</p>;
  return (
    <ol className="space-y-3">
      {ev.map((e, i) => (
        <li key={i}>
          <button type="button" onClick={() => onMode(e.mode)} className="flex w-full gap-2.5 rounded-md text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-md bg-muted text-subtle-foreground"><Icon d={e.icon} size={13} /></span>
            <span className="min-w-0 text-sm leading-snug text-subtle-foreground"><span className="line-clamp-2">{e.text}</span><span className="block text-xs text-muted-foreground">{ago(e.at)}</span></span>
          </button>
        </li>
      ))}
    </ol>
  );
}
