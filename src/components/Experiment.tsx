import { useMemo, useState } from 'react';
import type { CTAConfig } from '../engine/types';
import type { ExperimentPlan } from '../engine/export';
import { sampleSize, verdict, parseResultsCSV, srm, type ArmResult } from '../engine/stats';
import { diffConfigs } from '../engine/export';
import { Btn, Text, Range, cx } from './ui';

interface Props { variants: CTAConfig[]; plan: ExperimentPlan; onPlan: (p: Partial<ExperimentPlan>) => void; results: ArmResult[]; onResults: (r: ArmResult[]) => void }

export function Experiment({ variants, plan, onPlan, results, onResults }: Props) {
  const ss = useMemo(() => sampleSize({ ...plan, variants: variants.length }), [plan, variants.length]);
  const arms: ArmResult[] = variants.map((v, i) => results.find((r) => r.name === v.name) ?? results[i] ?? { name: v.name, visitors: 0, conversions: 0 }).map((r, i) => ({ ...r, name: variants[i].name }));
  const hasData = arms.every((a) => a.visitors > 0);
  const v = useMemo(() => verdict(arms, plan.alpha, isFinite(ss.perVariant) ? ss.perVariant : Infinity), [arms, plan.alpha, ss.perVariant]);
  const [csv, setCsv] = useState('');
  const [csvErr, setCsvErr] = useState('');
  const diffSummary = variants.length > 1 ? diffConfigs(variants[0], variants[1]).map((d) => d.path.split('.').pop()).slice(0, 4).join(', ') : '';
  const setArm = (i: number, p: Partial<ArmResult>) => onResults(arms.map((a, j) => (j === i ? { ...a, ...p } : a)));
  const tone = { 'no-data': 'bg-card-2 text-subtle-foreground border-border', invalid: 'bg-danger-50 text-destructive-text border-danger-200', srm: 'bg-danger-50 text-destructive-text border-danger-200', underpowered: 'bg-warning-50 text-warning-text border-warning-200', inconclusive: 'bg-card-2 text-foreground border-border', winner: 'bg-success-50 text-success-text border-success-200', loser: 'bg-orange-50 text-orange-900 border-orange-200' }[v.verdict.status];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border border-border bg-card p-3">
        <h2 className="text-sm font-semibold">Experiment plan</h2>
        {variants.length < 2 && <p className="rounded bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">Add a second variant (toolbar → + Variant) to plan an A/B test.</p>}
        <Text label="Hypothesis" multiline value={plan.hypothesis} onChange={(hypothesis) => onPlan({ hypothesis })} placeholder={`If we change ${diffSummary || 'the CTA'}, then [metric] will [increase], because [reason].`} />
        {!plan.hypothesis && variants.length > 1 && <Btn size="xs" onClick={() => onPlan({ hypothesis: `If we change the CTA (${diffSummary}) from “${variants[0].copy.label}” to “${variants[1].copy.label}”, then ${plan.primaryMetric.toLowerCase()} will increase, because the new version makes the outcome clearer. We’ll know it worked if the primary metric rises without harming guardrails.` })}>Draft hypothesis from variants</Btn>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Text label="Primary success metric" value={plan.primaryMetric} onChange={(primaryMetric) => onPlan({ primaryMetric })} />
          <Text label="Secondary metrics" value={plan.secondaryMetrics} onChange={(secondaryMetrics) => onPlan({ secondaryMetrics })} />
          <Text label="Guardrail metrics" value={plan.guardrails} onChange={(guardrails) => onPlan({ guardrails })} />
          <Text label="Target audience" value={plan.audience} onChange={(audience) => onPlan({ audience })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Range label="Baseline conversion rate" value={+(plan.baseline * 100).toFixed(2)} min={0.1} max={50} step={0.1} unit="%" onChange={(x) => onPlan({ baseline: x / 100 })} />
          <Range label="Minimum detectable effect (relative)" value={+(plan.mde * 100).toFixed(1)} min={1} max={100} step={0.5} unit="%" onChange={(x) => onPlan({ mde: x / 100 })} />
          <Range label="Significance level α" value={plan.alpha} min={0.01} max={0.2} step={0.01} onChange={(alpha) => onPlan({ alpha })} />
          <Range label="Statistical power" value={plan.power} min={0.5} max={0.99} step={0.01} onChange={(power) => onPlan({ power })} />
          <Range label="Eligible visitors per day" value={plan.dailyTraffic} min={10} max={200000} step={10} onChange={(dailyTraffic) => onPlan({ dailyTraffic })} />
          <Range label="Traffic allocated to test" value={Math.round(plan.allocation * 100)} min={1} max={100} unit="%" onChange={(x) => onPlan({ allocation: x / 100 })} />
        </div>
        <dl className="grid grid-cols-3 gap-2 rounded-md bg-card-2 p-2.5 text-center">
          <div><dt className="text-2xs uppercase tracking-wide text-muted-foreground">Per variant</dt><dd className="text-lg font-bold tabular-nums">{isFinite(ss.perVariant) ? ss.perVariant.toLocaleString() : '—'}</dd></div>
          <div><dt className="text-2xs uppercase tracking-wide text-muted-foreground">Total ({variants.length} arms)</dt><dd className="text-lg font-bold tabular-nums">{isFinite(ss.total) ? ss.total.toLocaleString() : '—'}</dd></div>
          <div><dt className="text-2xs uppercase tracking-wide text-muted-foreground">Duration</dt><dd className="text-lg font-bold tabular-nums">{isFinite(ss.days) ? `${ss.days} d` : '—'}</dd></div>
        </dl>
        <p className="text-2xs text-muted-foreground">Two-sided two-proportion z-test. Detects {(plan.baseline * 100).toFixed(2)}% → {(plan.baseline * (1 + plan.mde) * 100).toFixed(2)}%.{variants.length > 2 && ` Bonferroni-corrected α = ${ss.alphaAdj.toFixed(4)} for ${variants.length - 1} comparisons.`}{isFinite(ss.days) && ss.days < 7 && ' Run at least 7 days to cover weekly cycles.'}{isFinite(ss.days) && ss.days > 60 && ' Over 60 days: consider a larger MDE, more traffic, or a higher-traffic page.'}</p>
      </section>

      <section className="space-y-3 rounded-lg border border-border bg-card p-3">
        <h2 className="text-sm font-semibold">Actual results</h2>
        <p className="text-2xs text-muted-foreground">Enter numbers from your analytics or experimentation platform. Nothing is simulated here, and no winner is declared without sufficient evidence.</p>
        <table className="w-full text-xs">
          <thead><tr className="text-left text-2xs text-muted-foreground"><th className="py-1 font-medium">Arm</th><th className="font-medium">Visitors</th><th className="font-medium">Conversions</th><th className="text-right font-medium">Rate</th></tr></thead>
          <tbody>{arms.map((a, i) => (
            <tr key={i} className="border-t border-border">
              <td className="py-1 pr-2 font-medium">{a.name}{i === 0 && <span className="ml-1 text-2xs text-muted-foreground">control</span>}</td>
              <td><input aria-label={`${a.name} visitors`} type="number" min={0} className="w-24 rounded border border-border px-1.5 py-1 tabular-nums" value={a.visitors || ''} onChange={(e) => setArm(i, { visitors: Math.max(0, Number(e.target.value)) })} /></td>
              <td><input aria-label={`${a.name} conversions`} type="number" min={0} className="w-24 rounded border border-border px-1.5 py-1 tabular-nums" value={a.conversions || ''} onChange={(e) => setArm(i, { conversions: Math.max(0, Number(e.target.value)) })} /></td>
              <td className="text-right tabular-nums">{a.visitors ? `${((a.conversions / a.visitors) * 100).toFixed(2)}%` : '—'}</td>
            </tr>))}</tbody>
        </table>
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-subtle-foreground">Import CSV</summary>
          <textarea aria-label="CSV results" rows={3} className="mt-1 w-full rounded border border-border p-1.5 font-mono text-2xs" placeholder={'variant,visitors,conversions\nA,10234,412\nB,10190,468'} value={csv} onChange={(e) => setCsv(e.target.value)} />
          <div className="flex items-center gap-2"><Btn size="xs" onClick={() => { const r = parseResultsCSV(csv); if (r.length < 2) { setCsvErr('Need at least two rows: name, visitors, conversions'); return; } setCsvErr(''); onResults(r.map((x, i) => ({ ...x, name: variants[i]?.name ?? x.name }))); }}>Import (rows map to variants in order)</Btn>{csvErr && <span className="text-destructive-text">{csvErr}</span>}</div>
        </details>
        <div className={cx('rounded-md border p-2.5 text-xs', tone)} role="status"><strong className="block text-xs uppercase tracking-wide">{v.verdict.status.replace('-', ' ')}</strong>{v.verdict.message}</div>
        {hasData && v.comparisons.length > 0 && (
          <table className="w-full text-2xs">
            <thead><tr className="text-left text-muted-foreground"><th className="font-medium">vs control</th><th className="font-medium">Lift</th><th className="font-medium">Δ (CI)</th><th className="font-medium">p</th></tr></thead>
            <tbody>{v.comparisons.map((c) => <tr key={c.name} className="border-t border-border"><td className="py-1">{c.name}</td><td className="tabular-nums">{(c.lift * 100).toFixed(1)}%</td><td className="tabular-nums">{(c.diff * 100).toFixed(2)} pp ({(c.ciLow * 100).toFixed(2)} … {(c.ciHigh * 100).toFixed(2)})</td><td className={cx('tabular-nums', c.significant && 'font-bold')}>{c.p < 0.0001 ? '<0.0001' : c.p.toFixed(4)}</td></tr>)}</tbody>
          </table>
        )}
        {hasData && <p className="text-2xs text-muted-foreground">Sample-ratio check: χ² = {srm(arms).chi2.toFixed(2)}, p = {srm(arms).p.toFixed(3)}{srm(arms).mismatch ? ' (mismatch!)' : ' (OK)'}. Assumes an equal split.</p>}
        {hasData && <Btn size="xs" variant="ghost" onClick={() => onResults([])}>Clear results</Btn>}
      </section>
    </div>
  );
}
