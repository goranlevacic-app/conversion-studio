import { useMemo, useState } from 'react';
import type { CTAConfig } from '../../engine/types';
import type { Session } from '../../behavior/types';
import { compareVariants, behaviorVerdict } from '../../behavior/report';
import { friction, resolveFactors, type Factors, type DimWeights } from '../../behavior/factors';
import { evaluate } from '../../engine/scoring';
import { fmtMs, fmtPct, type CI } from '../../behavior/bstats';
import { KindBadge, TimeStrip, RateBars, colorOf } from './charts';
import { Range, cx } from '../ui';

export function BehavioralAB({ variants, sessions, overrides, weights, studyVariantIds }: { variants: CTAConfig[]; sessions: Session[]; overrides: Record<string, Factors>; weights: DimWeights; studyVariantIds: string[] }) {
  const [minN, setMinN] = useState(20);
  const vs = variants.filter((v) => studyVariantIds.includes(v.id));
  const list = vs.length >= 2 ? vs : variants;
  const rows = useMemo(() => compareVariants(list, sessions), [list, sessions]);
  const verdict = behaviorVerdict(rows, minN);
  const tone = { 'no-data': 'border-ink-200 bg-ink-50', insufficient: 'border-amber-200 bg-amber-50', 'no-difference': 'border-ink-200 bg-ink-50', better: 'border-green-200 bg-green-50', worse: 'border-orange-200 bg-orange-50', 'faster-only': 'border-sky-200 bg-sky-50' }[verdict.status];
  const ci = (c: CI, f: (x: number) => string) => (isFinite(c.est) ? <>{f(c.est)}{isFinite(c.lo) && <span className="block text-[10px] text-ink-400">{f(c.lo)}–{f(c.hi)}</span>}</> : '—');
  const sv = (x: { mean: number; n: number }) => (x.n ? `${x.mean.toFixed(1)} (n=${x.n})` : '—');
  const p = (x?: number) => (x === undefined || !isFinite(x) ? '—' : x < 0.001 ? '<0.001' : x.toFixed(3));

  return (
    <div className="space-y-3">
      <div className={cx('rounded-lg border p-3 text-[12.5px]', tone)} role="status">
        <div className="mb-1 flex items-center gap-2"><strong className="text-[11px] uppercase tracking-wide">{verdict.status.replace('-', ' ')}</strong><KindBadge k="measured" /></div>
        {verdict.text}
      </div>
      <p className="text-[11px] text-ink-500">Primary outcome is <strong>completing the intended action</strong> (Fisher’s exact test vs. the first variant, Bonferroni-corrected). Time to activation uses the Mann–Whitney U test. A variant is never declared better just for faster clicks. Times shown as {sessions.length < 25 ? 'geometric mean' : 'median'} with 95% CI.</p>
      <div className="overflow-x-auto rounded-lg border border-ink-200 bg-surface">
        <table className="w-full min-w-[860px] text-[11.5px]">
          <thead><tr className="border-b border-ink-100 text-left text-[10.5px] text-ink-500">
            <th className="px-2 py-1.5 font-medium">Variant</th><th className="font-medium">n</th><th className="font-medium">Time to activation</th><th className="font-medium">p (vs 1st)</th><th className="font-medium">Time to completion</th><th className="font-medium">Completion</th><th className="font-medium">p (vs 1st)</th><th className="font-medium">Abandonment</th><th className="font-medium">Errors/session</th><th className="font-medium">Confidence</th><th className="font-medium">Clarity</th><th className="font-medium" title="Heuristic">DFI</th><th className="font-medium" title="Heuristic">A11y</th>
          </tr></thead>
          <tbody>{rows.map((r, i) => {
            const f = resolveFactors(r.variant, overrides[r.variant.id]);
            return (
              <tr key={r.variant.id} className="border-b border-ink-50 align-top">
                <td className="px-2 py-1.5"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: colorOf(i) }} />{r.variant.name}<span className="block text-[10px] text-ink-400">“{r.variant.copy.label}”</span></td>
                <td className="tabular-nums">{r.agg.n}</td>
                <td className="tabular-nums">{ci(r.agg.timeToActivate, fmtMs)}</td>
                <td className="tabular-nums">{i === 0 ? '—' : p(r.vsControl?.activateP)}</td>
                <td className="tabular-nums">{ci(r.agg.timeToComplete, fmtMs)}</td>
                <td className="tabular-nums">{ci(r.agg.completion, fmtPct)}</td>
                <td className="tabular-nums">{i === 0 ? '—' : p(r.vsControl?.completeP)}</td>
                <td className="tabular-nums">{ci(r.agg.abandonment, fmtPct)}</td>
                <td className="tabular-nums">{isFinite(r.agg.errorsPerSession) ? r.agg.errorsPerSession.toFixed(2) : '—'}</td>
                <td className="tabular-nums">{sv(r.agg.survey.confidence)}</td>
                <td className="tabular-nums">{sv(r.agg.survey.clarity)}</td>
                <td className="tabular-nums text-amber-800">{friction(f, weights).dfi}</td>
                <td className="tabular-nums text-amber-800">{evaluate(r.variant).categories.find((x) => x.category === 'accessibility')!.score}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="text-[10.5px] text-ink-500">Columns from n to Clarity are measured or participant-reported. DFI and A11y are heuristic design assessments shown for context.</p>
      {rows.some((r) => r.agg.n) && (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-lg border border-ink-200 bg-surface p-3"><h3 className="mb-2 text-[12px] font-semibold">Time to activation</h3><TimeStrip label="Time to activation" groups={rows.filter((r) => r.agg.n).map((r) => ({ name: r.variant.name, values: r.agg.raw.timeToActivate, ci: r.agg.timeToActivate }))} /></section>
          <section className="rounded-lg border border-ink-200 bg-surface p-3"><h3 className="mb-2 text-[12px] font-semibold">Completion & abandonment</h3><RateBars rows={rows.filter((r) => r.agg.n).map((r, i) => ({ name: `${r.variant.name} ✓`, ci: r.agg.completion, color: colorOf(i) }))} /><div className="mt-2"><RateBars rows={rows.filter((r) => r.agg.n).map((r) => ({ name: `${r.variant.name} ✗`, ci: r.agg.abandonment, color: '#dc2626' }))} /></div></section>
        </div>
      )}
      <div className="max-w-xs"><Range label="Minimum sessions per variant before comparing" value={minN} min={5} max={200} onChange={setMinN} /></div>
      <p className="text-[11px] text-ink-500">Was the action appropriate? Compare completion with participant clarity and confidence. Fast activations with low completion or low clarity suggest accidental or uninformed clicks.</p>
    </div>
  );
}
