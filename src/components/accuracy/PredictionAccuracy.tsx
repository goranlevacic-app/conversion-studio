// Learn → Prediction accuracy: how the app's predictions held up against real behaviour.
// The attention model against real clicks (from Design analysis → Visual hierarchy), and
// recommendations against concluded experiments (from Decisions). Rates appear only once there is
// enough to count; until then the panel says how much is still needed.
import { useEffect, useState } from 'react';
import { attentionSummary, recommendationSummary, forgetAttention, CALIBRATION_EVENT, EVIDENCE_LABEL, MIN_OUTCOMES, MIN_PAGES, type Tally } from '../../reality/calibration';
import { useLedger } from '../../decisions/store';
import { MODEL } from '../../intel/hierarchy';
import { navigate } from '../shell/Nav';
import { Badge, Btn, Stat, cx } from '../ui';

const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);

export function PredictionAccuracy() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); window.addEventListener(CALIBRATION_EVENT, f); return () => window.removeEventListener(CALIBRATION_EVENT, f); }, []);
  const a = attentionSummary();
  const { experiments, decisions } = useLedger();
  const r = recommendationSummary(experiments, decisions);
  const evid = Object.entries(r.ab.byEvidence) as [keyof typeof EVIDENCE_LABEL, Tally][];
  return (
    <div className="mt-5 space-y-6">
      <p className="max-w-3xl text-sm text-subtle-foreground">Rule accuracy checks whether findings are correct. This page checks whether predictions come true: the predicted order of attention against real clicks, and recommendations against the experiments that tested them.</p>

      <section aria-labelledby="pa-attention" className="rounded-xl border border-border bg-card p-4">
        <h3 id="pa-attention" className="text-lg font-semibold text-foreground">Attention model against real clicks <Badge tone="neutral">model v{MODEL.version}</Badge></h3>
        <p className="mt-1 text-sm text-subtle-foreground">Each page with real click data (PostHog or a CSV) in Design analysis → Visual hierarchy counts once per device, with its latest check. Only buttons and links can be compared: clicks show what people act on, not all they see.</p>
        {!a.n ? (
          <div className="mt-3 rounded-md bg-card-2 p-3 text-sm"><p>No pages checked yet. Load real clicks for a page in Visual hierarchy; checks with at least 4 matched elements and 50 clicks are counted here.</p><Btn size="sm" className="mt-2" onClick={() => navigate('intel')}>Open Design analysis</Btn></div>
        ) : (
          <>
            {!a.enough && <p role="status" className="mt-3 rounded-md border border-warning-200 bg-warning-50 p-2 text-sm text-warning-text">{a.n} of {MIN_PAGES} pages checked. The averages below are shown for orientation; they mean little until {MIN_PAGES} pages are in.</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <Stat label="Pages checked" value={String(a.n)} />
              <Stat label="Average agreement (ρ)" value={a.meanRho === null ? '–' : a.meanRho.toFixed(2)} sub="1 = same order as real clicks, 0 = unrelated" />
              <Stat label="Main action right" value={pct(a.topHit)} sub="Predicted main action is the most clicked" />
              <Stat label="Agree · partly · differ" value={`${a.agree} · ${a.partly} · ${a.differ}`} sub="ρ ≥ 0.6 · 0.3–0.6 · < 0.3" />
            </div>
            {(a.byDevice.desktop.n > 0 && a.byDevice.mobile.n > 0) && <p className="mt-2 text-xs text-muted-foreground">Desktop: ρ {a.byDevice.desktop.meanRho} over {a.byDevice.desktop.n} · phones and tablets: ρ {a.byDevice.mobile.meanRho} over {a.byDevice.mobile.n}.</p>}
            <table className="mt-3 w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Page</th><th className="font-medium">Device</th><th className="font-medium">Agreement</th><th className="font-medium">Main action</th><th className="font-medium">Clicks</th><th /></tr></thead>
              <tbody>{a.pages.map((p) => (
                <tr key={p.key} className="border-t border-border">
                  <td className="py-1"><span className="font-medium">{p.title}</span> <span className="text-xs text-muted-foreground">{p.path}</span></td>
                  <td className="text-xs">{p.device === 'mobile' ? 'Phones' : 'Desktop'}</td>
                  <td className={cx('tabular-nums', p.rho >= 0.6 ? 'text-success-text' : p.rho >= 0.3 ? 'text-warning-text' : 'text-destructive-text')}>{p.rho.toFixed(2)}</td>
                  <td className="text-xs">{p.topAgrees ? 'Right' : 'Wrong'}</td>
                  <td className="tabular-nums text-xs">{p.clicks.toLocaleString('en')} <span className="text-muted-foreground">({Math.round(p.coverage * 100)}% matched)</span></td>
                  <td className="text-right"><Btn size="xs" variant="ghost" onClick={() => forgetAttention(p.key)}>Remove</Btn></td>
                </tr>))}</tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">Pages where it differs are the ones to learn from: open them in Visual hierarchy to see which elements the model over- or underestimates.</p>
          </>
        )}
      </section>

      <section aria-labelledby="pa-recs" className="rounded-xl border border-border bg-card p-4">
        <h3 id="pa-recs" className="text-lg font-semibold text-foreground">Recommendations against experiments</h3>
        <p className="mt-1 text-sm text-subtle-foreground">Concluded experiments in Decisions, linked to the decision they tested, grouped by the evidence behind that decision’s findings. Only A/B tests count as evidence; before/after comparisons are listed apart. A success rate appears from {MIN_OUTCOMES} results in a group.</p>
        {!r.ab.total.n && !r.observed.total.n ? (
          <div className="mt-3 rounded-md bg-card-2 p-3 text-sm"><p>No concluded experiments linked to a decision yet{r.pending ? ` (${r.pending} still running or planned)` : ''}. Plan one from a decision in Decisions → Experiments; before/after periods can be filled from PostHog.</p><Btn size="sm" className="mt-2" onClick={() => navigate('decisions')}>Open Decisions</Btn></div>
        ) : (
          <>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Stat label="A/B tests concluded" value={String(r.ab.total.n)} sub={r.pending ? `${r.pending} more running or planned` : undefined} />
              <Stat label="Improved" value={r.ab.total.rate === null ? `${r.ab.total.improved} of ${r.ab.total.n}` : pct(r.ab.total.rate)} sub={r.ab.total.rate === null ? `rate from ${MIN_OUTCOMES} tests` : `${r.ab.total.improved} of ${r.ab.total.n}`} />
              <Stat label="Worse" value={`${r.ab.total.worse}`} sub={`${r.ab.total.flat} without a clear difference`} />
            </div>
            {evid.length > 0 && <Table title="By the evidence behind the decision" rows={evid.map(([k, t]) => [EVIDENCE_LABEL[k], t])} />}
            {Object.keys(r.ab.byCategory).length > 0 && <Table title="By category" rows={Object.entries(r.ab.byCategory)} />}
            {r.observed.total.n > 0 && (
              <div className="mt-4"><h4 className="text-sm font-semibold">Before/after observations ({r.observed.total.n})</h4><p className="text-xs text-muted-foreground">Not counted above: other changes in the same weeks (season, campaigns, releases) can explain a difference.</p>
                <ul className="mt-1 space-y-0.5 text-sm">{r.observed.items.map((x, i) => <li key={i}>{x.name} <span className="text-muted-foreground">for “{x.decision}”</span>: {x.outcome === 'winner' ? 'after was better' : x.outcome === 'loser' ? 'after was worse' : 'no clear difference'}</li>)}</ul></div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Table({ title, rows }: { title: string; rows: [string, Tally][] }) {
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      <table className="mt-1 w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Group</th><th className="font-medium">Tests</th><th className="font-medium">Improved</th><th className="font-medium">Worse</th><th className="font-medium">No clear difference</th><th className="font-medium">Success rate</th></tr></thead>
        <tbody>{rows.map(([k, t]) => <tr key={k} className="border-t border-border"><td className="py-1">{k}</td><td className="tabular-nums">{t.n}</td><td className="tabular-nums">{t.improved}</td><td className="tabular-nums">{t.worse}</td><td className="tabular-nums">{t.flat}</td><td className="tabular-nums">{t.rate === null ? <span className="text-xs text-muted-foreground">needs {MIN_OUTCOMES - t.n} more</span> : pct(t.rate)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
