// Decision Factor Simulator, Decision Friction Index, principles and what-if analysis.
import { useMemo, useState } from 'react';
import type { CTAConfig } from '../../engine/types';
import { FACTORS, DIMS, friction, deriveFactors, frictionBand, WEIGHT_PRESETS, type Factors, type DimWeights, type FactorCat, type FactorDef, type FValue } from '../../behavior/factors';
import { principles, type Calibration } from '../../behavior/principles';
import { WHAT_IFS, compareFactors } from '../../behavior/whatif';
import { Btn, Range, Segmented, Toggle, cx, Icon, I } from '../ui';
import { KindBadge, FrictionBar } from './charts';
import { SourceLinks } from '../AnalysisPanel';

const CATS: { id: FactorCat; label: string }[] = [
  { id: 'visual', label: 'Visual' }, { id: 'cognitive', label: 'Cognitive' }, { id: 'motivation', label: 'Psychological & motivational' }, { id: 'context', label: 'Contextual' }, { id: 'friction', label: 'Interaction friction' },
];

interface Props {
  config: CTAConfig;
  overrides: Factors;
  onOverrides: (o: Factors) => void;
  weights: DimWeights;
  onWeights: (w: DimWeights) => void;
  calibration: Calibration | null;
}

export function FactorControl({ def, value, derived, overridden, onChange, onReset, compact }: { def: FactorDef; value: FValue; derived: FValue; overridden: boolean; onChange: (v: FValue) => void; onReset: () => void; compact?: boolean }) {
  const head = (
    <div className="flex items-center justify-between gap-2">
      <span className="text-2xs font-medium text-subtle-foreground" title={def.hint}>{def.label}</span>
      {overridden ? <button type="button" onClick={onReset} className="rounded bg-warning-100 px-1.5 text-2xs text-warning-text hover:bg-warning-200" title={`Derived value: ${String(derived)}`}>edited · reset</button>
        : def.derivedFrom ? <span className="text-2xs text-muted-foreground" title={`Derived from ${def.derivedFrom}`}>linked</span> : <span className="text-2xs text-muted-foreground" title="Designer estimate, adjust to your situation">estimate</span>}
    </div>
  );
  return (
    <div className={cx('space-y-1 rounded-md p-1.5', overridden && 'bg-warning-50/60')}>
      {def.kind === 'bool' ? <Toggle label={def.label} checked={Boolean(value)} onChange={onChange} hint={compact ? undefined : def.hint} />
        : def.kind === 'enum' ? <>{head}<Segmented size="xs" label={def.label} value={String(value)} onChange={onChange} options={def.options!.map((o) => ({ value: o, label: o }))} /></>
        : <>
          {def.kind === 'scale'
            ? <>{head}<input aria-label={def.label} type="range" min={0} max={100} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-primary" /><div className="flex justify-between text-2xs text-muted-foreground"><span>{def.low}</span><span className="tabular-nums text-subtle-foreground">{Number(value)}</span><span>{def.high}</span></div></>
            : <Range label={def.label} value={Number(value)} min={def.min!} max={def.max!} step={def.step ?? 1} unit={def.unit} onChange={onChange} />}
        </>}
      {!compact && def.kind !== 'bool' && <p className="text-2xs leading-snug text-muted-foreground">{def.hint}</p>}
    </div>
  );
}

export function FactorLab({ config, overrides, onOverrides, weights, onWeights, calibration }: Props) {
  const derived = useMemo(() => deriveFactors(config), [config]);
  const f = useMemo(() => ({ ...derived, ...overrides }), [derived, overrides]);
  const r = useMemo(() => friction(f, weights), [f, weights]);
  const ps = useMemo(() => principles(config, f, r, calibration), [config, f, r, calibration]);
  const [cat, setCat] = useState<FactorCat>('visual');
  const [openDim, setOpenDim] = useState<string | null>(null);
  const [view, setView] = useState<'factors' | 'whatif' | 'principles'>('factors');
  const [whatIf, setWhatIf] = useState<string>(WHAT_IFS[0].id);
  const [custom, setCustom] = useState<Factors | null>(null);
  const wi = WHAT_IFS.find((w) => w.id === whatIf)!;
  const modified = custom ?? wi.patch(f);
  const cmp = useMemo(() => compareFactors(f, modified, weights), [f, modified, weights]);
  const set = (id: string, v: FValue) => onOverrides({ ...overrides, [id]: v });
  const reset = (id: string) => { const o = { ...overrides }; delete o[id]; onOverrides(o); };

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="View" value={view} onChange={setView} options={[{ value: 'factors', label: 'Decision factors' }, { value: 'whatif', label: 'What-if analysis' }, { value: 'principles', label: 'UX principles' }]} />
          {Object.keys(overrides).length > 0 && <Btn size="xs" variant="ghost" onClick={() => onOverrides({})}><Icon d={I.reset} size={12} />Reset {Object.keys(overrides).length} edit(s)</Btn>}
        </div>

        {view === 'factors' && (
          <div className="rounded-lg border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <Segmented size="xs" label="Factor category" value={cat} onChange={setCat} options={CATS.map((c) => ({ value: c.id, label: c.label }))} />
              <span className="ml-auto flex items-center gap-1 text-2xs text-muted-foreground"><KindBadge k="heuristic" /> Adjust a factor to see the assessment change immediately.</span>
            </div>
            <p className="px-3 pt-2 text-2xs text-muted-foreground">“Linked” values are derived from the CTA configuration. “Estimate” values are designer estimates for things a configuration can’t know. Edits apply to this variant only.</p>
            <div className="grid gap-1 p-2 md:grid-cols-2">
              {FACTORS.filter((d) => d.cat === cat).map((d) => <FactorControl key={d.id} def={d} value={f[d.id]} derived={derived[d.id]} overridden={overrides[d.id] !== undefined} onChange={(v) => set(d.id, v)} onReset={() => reset(d.id)} />)}
            </div>
          </div>
        )}

        {view === 'whatif' && (
          <div className="space-y-3 rounded-lg border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2"><KindBadge k="simulated" /><span className="text-2xs text-muted-foreground">Hypothetical change applied to the heuristic model. Not a prediction of behaviour.</span></div>
            <div className="flex flex-wrap gap-1">
              {WHAT_IFS.map((w) => <button key={w.id} type="button" aria-pressed={!custom && whatIf === w.id} onClick={() => { setWhatIf(w.id); setCustom(null); }} className={cx('rounded-full border px-2.5 py-1 text-left text-2xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', !custom && whatIf === w.id ? 'border-primary bg-primary-soft text-primary-text' : 'border-border text-subtle-foreground hover:border-ink-400')}>{w.question}</button>)}
              <button type="button" aria-pressed={!!custom} onClick={() => setCustom({ ...f })} className={cx('rounded-full border px-2.5 py-1 text-2xs', custom ? 'border-primary bg-primary-soft text-primary-text' : 'border-dashed border-border-strong text-subtle-foreground')}>Custom what-if…</button>
            </div>
            {custom && (
              <details open className="rounded-md border border-border p-2"><summary className="cursor-pointer text-xs font-medium">Edit modified factors</summary>
                <div className="mt-2 grid gap-1 md:grid-cols-2">{FACTORS.map((d) => <FactorControl key={d.id} compact def={d} value={custom[d.id]} derived={f[d.id]} overridden={JSON.stringify(custom[d.id]) !== JSON.stringify(f[d.id])} onChange={(v) => setCustom({ ...custom, [d.id]: v })} onReset={() => setCustom({ ...custom, [d.id]: f[d.id] })} />)}</div>
              </details>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {(['before', 'after'] as const).map((k) => (
                <div key={k} className="rounded-md border border-border p-2.5">
                  <div className="mb-2 flex items-center justify-between"><span className="text-xs font-semibold">{k === 'before' ? 'Original configuration' : 'Modified configuration'}</span><span className="text-xl font-bold tabular-nums">{cmp[k].dfi}<span className="text-2xs font-normal text-muted-foreground"> DFI</span></span></div>
                  <div className="space-y-1">{DIMS.map((d) => <FrictionBar key={d.id} label={d.label} value={cmp[k].dims[d.id].score} compare={k === 'after' ? cmp.before.dims[d.id].score : undefined} />)}</div>
                </div>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_1fr]">
              <div>
                <p className="mb-1 text-xs font-semibold">What changed</p>
                <ul className="space-y-0.5 text-2xs">
                  {cmp.dims.map((d) => <li key={d.dim} className="flex justify-between"><span>{d.label}</span><span className={cx('font-medium', d.change === 'improved' ? 'text-success-text' : d.change === 'worse' ? 'text-destructive-text' : 'text-muted-foreground')}>{d.change === 'improved' ? `▼ improved (${d.before}→${d.after})` : d.change === 'worse' ? `▲ deteriorated (${d.before}→${d.after})` : 'unchanged'}</span></li>)}
                </ul>
                <p className="mt-2 text-2xs text-muted-foreground">Factors changed: {cmp.factors.map((x) => `${FACTORS.find((d) => d.id === x.id)?.label}: ${String(x.before)} → ${String(x.after)}`).join('; ') || 'none'}</p>
              </div>
              <div className="rounded-md bg-warning-50 p-2.5 text-xs text-warning-text border border-warning-200"><strong className="block text-2xs uppercase tracking-wide">Trade-offs to consider</strong>{custom ? 'A lower friction score isn’t automatically better. Consider whether the change still gives users the information and choice they need, and whether a faster decision would also be a good one.' : wi.tradeoffs}</div>
            </div>
            <div className="flex flex-wrap gap-2"><Btn size="xs" onClick={() => { const o: Factors = { ...overrides }; for (const x of cmp.factors) o[x.id] = x.after as FValue; onOverrides(o); setCustom(null); }}>Keep modified factors for this variant</Btn><span className="text-2xs text-muted-foreground">To change the CTA itself (size, copy, competing actions), edit the configuration panel. Linked factors follow automatically.</span></div>
          </div>
        )}

        {view === 'principles' && (
          <ul className="space-y-2">
            {ps.map((p) => (
              <li key={p.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex flex-wrap items-center gap-2"><span aria-hidden="true" className={cx('h-2.5 w-2.5 rounded-full', p.status === 'ok' ? 'bg-success' : p.status === 'watch' ? 'bg-warning' : 'bg-destructive')} /><span className="sr-only">{p.status}</span><strong className="text-sm">{p.name}</strong><KindBadge k={p.kind} /><span className="ml-auto flex gap-1.5"><SourceLinks ids={p.sources} /></span></div>
                {p.value && <p className="mt-1 font-mono text-xs text-foreground">{p.value}</p>}
                <p className="mt-1 text-xs text-subtle-foreground"><span className="font-medium">How it applies: </span>{p.applies}</p>
                <p className="mt-1 text-xs text-muted-foreground"><span className="font-medium">Limitations: </span>{p.limitations}</p>
              </li>
            ))}
            <li className="rounded-lg bg-muted p-3 text-xs text-subtle-foreground">These principles are shown side by side on purpose. They are not combined into a single formula, because no validated model predicts how a given person will decide.</li>
          </ul>
        )}
      </div>

      <aside className="space-y-3">
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="flex items-start justify-between gap-2">
            <div><p className="text-xs font-semibold">Decision Friction Index</p><p className="text-2xs text-muted-foreground">{frictionBand(r.dfi)} · lower = fewer barriers identified</p></div>
            <span className="text-3xl font-bold leading-none tabular-nums">{r.dfi}</span>
          </div>
          <div className="mt-1"><KindBadge k="heuristic" /></div>
          <p className="mt-2 text-2xs leading-snug text-muted-foreground">Transparent heuristic, not a validated psychological measure. Each dimension = 70% mean + 30% worst of its factor contributions; DFI = weighted mean of dimensions.</p>
          <div className="mt-3 space-y-1.5">
            {DIMS.map((d) => (
              <div key={d.id}>
                <button type="button" className="w-full text-left" aria-expanded={openDim === d.id} onClick={() => setOpenDim(openDim === d.id ? null : d.id)}><FrictionBar label={d.label} value={r.dims[d.id].score} title={d.blurb} /></button>
                {openDim === d.id && (
                  <ul className="mb-2 ml-2 mt-1 space-y-0.5 border-l-2 border-border pl-2 text-2xs">
                    <li className="text-muted-foreground">{d.blurb}</li>
                    {r.dims[d.id].contributions.map((c) => <li key={c.factor} className="flex justify-between gap-2"><span className="truncate">{c.label} <span className="text-muted-foreground">({String(c.value)})</span></span><span className="tabular-nums">{c.friction}</span></li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="mb-2 flex items-center justify-between"><p className="text-xs font-semibold">Dimension weights</p>
            <label className="sr-only" htmlFor="wp">Weight preset</label>
            <select id="wp" className="rounded border border-border px-1 py-0.5 text-2xs" value="" onChange={(e) => { const p = WEIGHT_PRESETS.find((x) => x.id === e.target.value); if (p) onWeights({ ...p.w }); }}><option value="">Preset…</option>{WEIGHT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          </div>
          <div className="space-y-1">{DIMS.map((d) => <Range key={d.id} label={d.label} value={weights[d.id]} min={0} max={3} step={0.1} onChange={(v) => onWeights({ ...weights, [d.id]: v })} />)}</div>
        </div>
      </aside>
    </div>
  );
}
