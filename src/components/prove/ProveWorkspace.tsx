// Prove: did what shipped work? For each shipped decision, the fix checked on the live page as it is now,
// and the page's conversions before and after the ship date. Then monitoring, and every re-check.
import { useEffect, useMemo, useState } from 'react';
import { useActiveProject } from '../../project/store';
import { useLedger, addExperiment, updateDecision } from '../../decisions/store';
import { proofOf, shippedDecisions, FIX_LABEL, OUTCOME_LABEL, type Proof, type FixProof, type FixState, type OutcomeState } from '../../decisions/proof';
import { readRechecks, RECHECK_EVENT, recheck, cannotRecheck, type RecheckResult } from '../../audit/recheck';
import { loadCaptures, readIndex, requestAuditOpen } from '../../audit/pages';
import { auditPage } from '../../audit/engine';
import { isSampleCapture } from '../../sample/isSample';
import { writeRoute } from '../../lib/route';
import { navigate } from '../shell/Nav';
import { Monitoring } from '../audit/Monitoring';
import { track } from '../../lib/usage';
import { Btn, Card, EmptyState, PageHeader, StatStrip, Stat, Badge, notify, cx, WIDTH } from '../ui';

const FIX_TONE: Record<FixState, string> = { confirmed: 'bg-success-600', simulated: 'bg-warning-500', still: 'bg-danger-600', 'not-checked': 'border-[1.5px] border-dashed border-muted-foreground', 'not-checkable': 'border-[1.5px] border-muted-foreground' };
const OUT_TONE: Record<OutcomeState, 'good' | 'bad' | 'neutral' | 'warn' | 'outline'> = { better: 'good', worse: 'bad', 'no-change': 'neutral', 'not-enough': 'warn', waiting: 'outline', 'not-measured': 'outline' };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function useRechecks() {
  const [r, setR] = useState(readRechecks);
  useEffect(() => { const on = () => setR(readRechecks()); window.addEventListener(RECHECK_EVENT, on); return () => window.removeEventListener(RECHECK_EVENT, on); }, []);
  return r;
}

function FixRow({ p }: { p: FixProof }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const f = p.finding, capId = f.source.kind === 'audit' ? f.source.refId : null;
  const run = async () => {
    if (!capId) return;
    setErr(''); setBusy('Loading the page…');
    try {
      const [cap] = await loadCaptures([capId]);
      if (!cap) throw new Error('This page’s capture isn’t stored in this browser.');
      const why = cannotRecheck(cap, isSampleCapture(cap.id)); if (why) throw new Error(why);
      const audit = auditPage(cap), issue = audit.issues.find((i) => i.id === f.rule);
      if (!issue) throw new Error('The original finding is no longer in this audit (the rules changed). Analyze the page again.');
      track('finding_action', { action: 'recheck', sample: false });
      const r = await recheck(cap, audit, issue, setBusy, { asIs: true });
      notify(r.status === 'fixed' ? `Confirmed on the live page: “${f.title}” is gone.` : `Still on the live page: “${f.title}”.`, { tone: r.status === 'fixed' ? 'success' : 'error' });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };
  return (
    <li className="py-2">
      <div className="flex items-start gap-2.5">
        <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', FIX_TONE[p.state])} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground">{f.title}</p>
          <p className="truncate text-xs text-muted-foreground">{f.source.label}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-xs font-medium text-subtle-foreground">{FIX_LABEL[p.state]}{p.result && p.state !== 'not-checked' ? `, ${day(p.result.at)}` : ''}</span>
            {capId && p.state !== 'confirmed' && <Btn size="xs" variant="outline" disabled={!!busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Re-check the live page'}</Btn>}
          </div>
        </div>
      </div>
      {busy && <p role="status" className="ml-5 mt-1 text-xs text-muted-foreground">{busy}</p>}
      {err && <p role="alert" className="ml-5 mt-1 text-xs text-destructive-text">{err}</p>}
      {p.state === 'simulated' && <p className="ml-5 mt-1 text-xs text-muted-foreground">The last re-check applied your canvas edits in the browser. Re-check the live page to confirm the change shipped.</p>}
    </li>
  );
}

function ProofCard({ p }: { p: Proof }) {
  const d = p.decision;
  const measure = () => {
    let id = p.experiment?.id;
    if (!id) {
      const pages = d.findings.filter((f) => f.source.kind === 'audit').map((f) => f.source.label);
      const e = addExperiment({
        name: `Before and after: ${d.title}`, decisionId: d.id, design: 'before-after',
        hypothesis: { change: d.title, audience: pages.length ? `Visitors to ${[...new Set(pages)].join(', ')}` : 'Visitors to the page', metric: 'Conversion rate', expected: 'Higher after the change than before' },
        plan: { baseline: 0.03, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 },
        arms: [{ name: 'Before', visitors: 0, conversions: 0 }, { name: 'After', visitors: 0, conversions: 0 }],
        startedAt: p.shippedAt,
      });
      updateDecision(d.id, (x) => ({ ...x, experimentId: e.id }));
      id = e.id;
    }
    writeRoute({ mode: 'decisions', params: { tab: 'tests' } }, true);
    navigate('decisions');
  };
  const open = () => { const f = d.findings.find((x) => x.source.kind === 'audit'); if (!f) return; requestAuditOpen(f.source.refId); writeRoute({ mode: 'audit', id: f.source.refId, params: {} }, true); navigate('audit'); };
  const confirmed = p.fixes.filter((x) => x.state === 'confirmed').length;
  return (
    <article aria-label={d.title} className="rounded-xl border border-border bg-card shadow-xs">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-2 pt-4">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">{d.title}</h3>
          <p className="text-xs text-muted-foreground">Shipped {day(p.shippedAt)}{d.seed ? ' · sample record' : ''}{d.status !== 'shipped' ? ` · ${d.status === 'validated' ? 'validated' : 'refuted'}` : ''}</p>
        </div>
        <Badge tone={OUT_TONE[p.outcome]}>{OUTCOME_LABEL[p.outcome]}</Badge>
      </header>
      <div className="grid gap-4 px-5 pb-4 lg:grid-cols-2">
        <section aria-label="Is the fix live?">
          <h4 className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">1 · Is the fix live? <span className="normal-case tracking-normal">({confirmed} of {p.fixes.length} confirmed)</span></h4>
          {p.fixes.length ? <ul className="divide-y divide-border">{p.fixes.map((x) => <FixRow key={x.finding.key} p={x} />)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No findings are linked to this decision.</p>}
        </section>
        <section aria-label="Did the metric move?">
          <h4 className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">2 · Did the metric move?</h4>
          <p className="mt-2 text-sm text-foreground">{p.outcomeText}</p>
          {p.experiment?.measured && <p className="mt-1 text-xs text-muted-foreground">{p.experiment.measured.source === 'posthog-sample' ? 'Sample PostHog data' : 'From PostHog'}: {p.experiment.measured.metric} on {p.experiment.measured.path}, {p.experiment.measured.before[0]} to {p.experiment.measured.after[1]}.</p>}
          <p className="mt-1 text-xs text-muted-foreground">{p.experiment?.design === 'ab' ? 'From an A/B test: both versions ran at the same time, so other changes affect both alike.' : 'A before/after comparison can’t rule out other changes in the same weeks (seasons, campaigns). An A/B test can.'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn size="sm" variant={p.outcome === 'not-measured' || p.outcome === 'waiting' ? 'primary' : 'outline'} onClick={measure}>{p.experiment ? (p.experiment.design === 'ab' ? 'Open the test' : 'Open the measurement') : 'Measure before and after'}</Btn>
            {d.findings.some((f) => f.source.kind === 'audit') && <Btn size="sm" variant="ghost" onClick={open}>Open the page</Btn>}
          </div>
        </section>
      </div>
    </article>
  );
}

export function ProveWorkspace({ flash }: { flash: (m: string) => void }) {
  const project = useActiveProject();
  const ledger = useLedger();
  const rechecks = useRechecks();
  const proofs = useMemo(() => shippedDecisions(ledger.decisions).map((d) => proofOf(d, rechecks, ledger.experiments)), [ledger, rechecks]);
  const waiting = proofs.filter((p) => p.decision.status === 'shipped'), closed = proofs.filter((p) => p.decision.status !== 'shipped');
  const allFixes = proofs.flatMap((p) => p.fixes), confirmed = allFixes.filter((x) => x.state === 'confirmed').length;
  const measured = proofs.filter((p) => p.outcome === 'better' || p.outcome === 'worse' || p.outcome === 'no-change').length;
  const pageIds = useMemo(() => new Set(readIndex().filter((p) => (p.projectId ?? null) === project.id || (!p.projectId && project.id === 'default')).map((p) => p.captureId)), [project.id, rechecks]); // eslint-disable-line react-hooks/exhaustive-deps
  const history: RecheckResult[] = Object.values(rechecks).filter((r) => pageIds.has(r.captureId)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Prove" description="Did what shipped work? First the fix, checked on the live page as it is now; then the page’s conversions before and after the ship date." />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(WIDTH.working, 'space-y-5 p-4 sm:p-6 lg:p-8')}>
          <StatStrip className="grid-cols-2 lg:grid-cols-4">
            <Stat flat label="Shipped, waiting for proof" value={waiting.length} sub="decisions" />
            <Stat flat label="Fixes confirmed live" value={`${confirmed}`} sub={`of ${allFixes.length} linked findings`} tone={confirmed && confirmed === allFixes.length ? 'good' : undefined} />
            <Stat flat label="Outcomes measured" value={measured} sub={`of ${proofs.length} shipped decisions`} />
            <Stat flat label="Proven" value={closed.length} sub="validated or refuted" />
          </StatStrip>

          {!proofs.length ? (
            <EmptyState title="Nothing has shipped yet" body="When a decision is marked Shipped (Decisions → Decisions), it appears here: re-check the live page to confirm the fix, then measure the page before and after." actions={<Btn variant="primary" onClick={() => navigate('decisions')}>Open Decisions</Btn>} />
          ) : (
            <>
              {waiting.length > 0 && <section aria-labelledby="prove-wait" className="space-y-3"><h2 id="prove-wait" className="text-lg font-semibold">Waiting for proof ({waiting.length})</h2>{waiting.map((p) => <ProofCard key={p.decision.id} p={p} />)}</section>}
              {closed.length > 0 && <section aria-labelledby="prove-done" className="space-y-3"><h2 id="prove-done" className="text-lg font-semibold">Proven ({closed.length})</h2>{closed.map((p) => <ProofCard key={p.decision.id} p={p} />)}</section>}
            </>
          )}

          <Card title="Monitoring" description="Pages captured again on a schedule; a regression shows here and on the Overview.">
            <Monitoring flash={flash} />
          </Card>

          <Card title="Re-checks" description="Every finding checked again, newest first. “As it is” means the live page without canvas edits.">
            {history.length ? (
              <ul className="divide-y divide-border text-sm">
                {history.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <span aria-hidden className={cx('h-2 w-2 flex-none rounded-full', r.status === 'fixed' ? 'bg-success-600' : 'bg-danger-600')} />
                    <span className="min-w-0 flex-1 text-foreground">{r.title}</span>
                    <span className="text-xs text-subtle-foreground">{r.status === 'fixed' ? 'Gone' : 'Still found'} · {r.edits ? `${r.edits} canvas edit${r.edits === 1 ? '' : 's'} applied` : 'as it is'} · {day(r.at)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No re-checks yet. Open a finding and choose Re-check, or re-check a shipped decision above.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
