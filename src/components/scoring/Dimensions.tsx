// The twelve scoring dimensions for one audit, each with its evidence and confidence, and the project's
// weights. Weights only change the overall; each dimension's score is the same for every project.
import { useState } from 'react';
import { DIMENSIONS, MIN_CHECKS, type DimensionScore, type DimId } from '../../scoring/dimensions';
import { MAX_WEIGHT, PRESETS, setWeights, useWeights, weightedOverall, type Weights } from '../../scoring/weights';
import { useActiveProject } from '../../project/store';
import { Badge, Btn, Modal, cx, scoreToneCls } from '../ui';

const CONF_TONE = { high: 'good', medium: 'accent', low: 'warn' } as const;
const CONF_LABEL = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' } as const;
const SEV_LABEL = { critical: 'Critical', major: 'High', minor: 'Medium', info: 'Low' } as const;

export const presetLabel = (id: string) => PRESETS.find((p) => p.id === id)?.label ?? 'Custom';

/** Overall with the project's weights, and what it is made of. */
export function useWeightedOverall(dims: DimensionScore[]) {
  const project = useActiveProject();
  const w = useWeights(project.id);
  return { score: weightedOverall(dims, w.weights), preset: w.preset, weights: w.weights, evaluated: dims.filter((d) => d.score !== null).length };
}

export function DimensionsPanel({ dims, onRule }: { dims: DimensionScore[]; onRule?: (rule: string) => void }) {
  const o = useWeightedOverall(dims);
  const [edit, setEdit] = useState(false);
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 rounded-lg bg-card-2 px-2.5 py-2 text-xs">
        <span className="text-subtle-foreground">Weights: <b className="font-medium text-foreground">{presetLabel(o.preset)}</b> · {o.evaluated} of 12 evaluated</span>
        <Btn size="xs" onClick={() => setEdit(true)}>Change weights</Btn>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {dims.map((d) => <DimRow key={d.id} d={d} weight={o.weights[d.id]} onRule={onRule} />)}
      </ul>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Each dimension starts at 100 and loses points for findings: critical 30, high 15, medium 6, half that when a finding counts there as a second dimension.
        A dimension needs at least {MIN_CHECKS} checks with a result to be scored. The overall is the weighted mean of the scored dimensions. Scores are heuristic and are not conversion forecasts.
      </p>
      {edit && <WeightsEditor dims={dims} onClose={() => setEdit(false)} />}
    </div>
  );
}

function DimRow({ d, weight, onRule }: { d: DimensionScore; weight: number; onRule?: (rule: string) => void }) {
  const def = DIMENSIONS.find((x) => x.id === d.id)!;
  return (
    <li>
      <details className="group [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 hover:bg-hover focus:outline-none focus-visible:bg-card-2">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="flex-none text-muted-foreground transition-transform group-open:rotate-90"><path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{d.label}</span>
            <span className="block text-2xs text-muted-foreground">{d.checks} check{d.checks === 1 ? '' : 's'} · {d.measured} measured · {d.found} with findings{weight !== 1 ? ` · weight ×${weight}` : ''}</span>
          </span>
          {d.confidence && <span className="hidden sm:inline"><Badge tone={CONF_TONE[d.confidence]}>{d.confidence[0].toUpperCase() + d.confidence.slice(1)}</Badge></span>}
          <span className={cx('w-12 flex-none text-right font-semibold tabular-nums', d.score === null ? 'text-2xs font-medium text-muted-foreground' : cx('text-lg', scoreToneCls(d.score)))}>{d.score ?? 'Not evaluated'}</span>
        </summary>
        <div className="space-y-2 border-t border-border bg-card-2/50 px-3 py-2.5 text-xs">
          {d.reason ? <p className="text-subtle-foreground">{d.reason} It is left out of the overall.</p> : <p className="text-subtle-foreground">{CONF_LABEL[d.confidence!]}: {d.checks} checks produced a result, {d.measured} of them measured.</p>}
          <p><span className="font-medium text-foreground">Criteria: </span><span className="text-subtle-foreground">{def.criteria}</span></p>
          <p><span className="font-medium text-foreground">Not covered: </span><span className="text-subtle-foreground">{def.notCovered}</span></p>
          {d.contributions.length > 0 && (
            <ul className="space-y-0.5">
              {d.contributions.map((c, k) => (
                <li key={k} className="flex items-baseline gap-2">
                  <span aria-hidden className={c.status === 'found' ? 'text-destructive-text' : 'text-success-text'}>{c.status === 'found' ? '✗' : '✓'}</span>
                  {c.status === 'found' && onRule ? <button type="button" data-rule={c.rule} onClick={() => onRule(c.rule)} className="min-w-0 flex-1 truncate text-left text-foreground hover:underline">{c.title}</button> : <span className="min-w-0 flex-1 truncate text-subtle-foreground">{c.title}</span>}
                  <span className="flex-none text-2xs text-muted-foreground">{c.status === 'found' ? `${SEV_LABEL[c.severity!]} · −${c.penalty}` : 'passed'}{c.measured ? '' : ' · judged'}{c.primary ? '' : ' · second dimension'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </li>
  );
}

function WeightsEditor({ dims, onClose }: { dims: DimensionScore[]; onClose: () => void }) {
  const project = useActiveProject();
  const cur = useWeights(project.id);
  const [preset, setPreset] = useState(cur.preset);
  const [w, setW] = useState<Weights>(cur.weights);
  const pick = (id: string) => { const p = PRESETS.find((x) => x.id === id); if (p) { setPreset(id); setW(p.weights); } };
  const set = (id: DimId, v: number) => { setPreset('custom'); setW({ ...w, [id]: v }); };
  const now = weightedOverall(dims, cur.weights), next = weightedOverall(dims, w);
  return (
    <Modal title={`Score weights for “${project.name}”`} size="xl" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-subtle-foreground">Choose what matters most for this product. Weights change the overall score only; each dimension keeps its own score. A weight of 0 leaves a dimension out.</p>
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-foreground">Start from</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {PRESETS.map((p) => (
              <label key={p.id} className={cx('flex cursor-pointer items-start gap-2 rounded-lg border p-2', preset === p.id ? 'border-primary bg-primary-soft' : 'border-border hover:border-border-strong')}>
                <input type="radio" name="preset" checked={preset === p.id} onChange={() => pick(p.id)} className="mt-0.5" />
                <span><span className="block font-medium text-foreground">{p.label}</span><span className="block text-xs text-muted-foreground">{p.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-foreground">Weights{preset === 'custom' ? ' (custom)' : ''}</legend>
          <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {DIMENSIONS.map((d) => (
              <label key={d.id} className="flex items-center gap-2">
                <span className="w-40 flex-none truncate text-foreground">{d.label}</span>
                <input type="range" min={0} max={MAX_WEIGHT} step={0.5} value={w[d.id]} onChange={(e) => set(d.id, Number(e.target.value))} aria-label={`Weight for ${d.label}`} className="min-w-0 flex-1 accent-[rgb(var(--accent-600))]" />
                <span className="w-8 text-right tabular-nums text-subtle-foreground">×{w[d.id]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-subtle-foreground">This page: overall {now ?? '–'} → <b className="text-foreground">{next ?? '–'}</b> with these weights.</p>
          <div className="flex gap-2"><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { setWeights(project.id, { preset, weights: w }); onClose(); }}>Save weights</Btn></div>
        </div>
      </div>
    </Modal>
  );
}
