// Right-hand insights: 14-dimension score + decision cards, ethics check, psychology explorer.
import { useMemo, useState, type ReactNode } from 'react';
import { MARKET_LABEL, type Paywall, type Market } from '../../paywall/types';
import { DIMS, band, ethicsChecklist, fixAll, type Decision, type Dim, type PaywallEvaluation } from '../../paywall/scoring';
import { PRINCIPLES } from '../../paywall/principles';
import { explore, inputsFrom, INPUT_META, FORMULAS, type ExploreInputs } from '../../paywall/explorer';
import { sourceById, shortName } from '../../data/sources';
import { Btn, EvidenceBadge, Tabs, Range, Toggle, Select, Icon, I, cx } from '../ui';
import { InfoTip } from '../onboarding/InfoTip';
import { LiveReportCard } from './LiveChecks';
const BUY_AREAS = ['value', 'pricing', 'trust', 'cta', 'friction', 'checkout'] as const;

type Up = (fn: (p: Paywall) => Paywall, key?: string) => void;
export type InsightTab = 'score' | 'ethics' | 'psychology';

const toneCls = { good: 'text-green-700', ok: 'text-sky-700', warn: 'text-amber-700', bad: 'text-red-700' } as const;
const barCls = (v: number) => (v >= 80 ? 'bg-green-500' : v >= 65 ? 'bg-sky-500' : v >= 50 ? 'bg-amber-500' : 'bg-red-500');

export function Sources({ ids }: { ids: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => { const s = sourceById(id); return s ? <a key={id} href={s.url} target="_blank" rel="noreferrer" title={`${s.title} (${s.org})`} className="rounded bg-ink-100 px-1.5 py-px text-[11px] text-ink-600 hover:bg-ink-200 hover:text-ink-900">{shortName(s)} ↗</a> : null; })}
    </div>
  );
}

function DecisionCard({ d, onFix }: { d: Decision; onFix: () => void }) {
  const [open, setOpen] = useState(false);
  const neg = d.polarity === 'negative';
  const total = Object.values(d.impacts).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <li className={cx('rounded-lg border', d.ethics ? 'border-red-300 bg-red-50/40' : 'border-ink-200')}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-2 px-2.5 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-lg">
        <span aria-hidden className={cx('mt-1 h-2 w-2 flex-none rounded-full', d.ethics ? 'bg-red-600' : neg ? 'bg-amber-500' : 'bg-green-500')} />
        <span className="flex-1">
          <span className="block text-[12px] font-medium leading-snug text-ink-900">{d.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-ink-500">
            <span className="rounded bg-ink-100 px-1">{d.area}</span>
            {d.ethics && <span className="rounded bg-red-600 px-1 font-semibold text-white">Ethics</span>}
            <EvidenceBadge e={d.evidence} />
            <span>{d.confidence} confidence</span>
          </span>
        </span>
        {total === 0 && d.title.startsWith('To fill in')
          ? <span className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-900">No score impact</span>
          : <span className={cx('text-[11px] font-semibold tabular-nums', total < 0 ? 'text-red-700' : 'text-green-700')}>{total > 0 ? '+' : ''}{total}</span>}
      </button>
      {open && (
        <div className="space-y-2 border-t border-ink-100 px-2.5 py-2 text-[12px] leading-relaxed text-ink-700">
          <p><strong className="text-ink-900">Why it matters. </strong>{d.why}</p>
          <p><strong className="text-ink-900">{neg ? 'Improve. ' : 'Keep it strong. '}</strong>{d.improvement}</p>
          <p><strong className="text-ink-900">Trade-offs. </strong>{d.tradeoffs}</p>
          <p className="text-[11px] text-ink-500">Principles: {d.principles.join(' · ')} · Affects: {Object.entries(d.impacts).map(([k, v]) => `${DIMS.find((x) => x.id === k)?.short} ${v! > 0 ? '+' : ''}${v}`).join(', ')}</p>
          <Sources ids={d.sources} />
          {d.fix && <Btn size="xs" variant="primary" onClick={onFix}><Icon d={I.wand} size={12} /> {d.fixLabel ?? 'Apply fix'}</Btn>}
        </div>
      )}
    </li>
  );
}

export function ScoreRing({ value, size = 64, decorative = false }: { value: number; size?: number; decorative?: boolean }) {
  const r = size / 2 - 5, c = 2 * Math.PI * r;
  const b = band(value);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `Overall ${value} of 100, ${b.label}` })}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--ink-200))" strokeWidth="6" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="6" strokeLinecap="round" stroke={value >= 80 ? 'rgb(var(--green-500))' : value >= 65 ? 'rgb(var(--sky-500))' : value >= 50 ? 'rgb(var(--amber-500))' : 'rgb(var(--red-500))'} strokeDasharray={`${(value / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="53%" textAnchor="middle" dominantBaseline="middle" fontSize={size / 3.4} fontWeight="700" fill="rgb(var(--ink-900))">{value}</text>
    </svg>
  );
}

const LEGEND = [
  { min: 80, cls: 'bg-green-500', label: '80+ strong' },
  { min: 65, cls: 'bg-sky-500', label: '65–79 good, with gaps' },
  { min: 50, cls: 'bg-amber-500', label: '50–64 needs work' },
  { min: 0, cls: 'bg-red-500', label: 'under 50 significant issues' },
];

function DimRow({ id, e }: { id: Dim; e: PaywallEvaluation }) {
  const d = DIMS.find((x) => x.id === id)!;
  const v = e.scores[id];
  return (
    <li className="grid grid-cols-[1fr_90px_28px] items-center gap-2 text-[12px]">
      <span className="flex items-center gap-1 text-ink-700">{d.short}<InfoTip title={d.label}>{d.help}</InfoTip></span>
      <span className="h-1.5 rounded-full bg-ink-100" aria-hidden><span className={cx('block h-1.5 rounded-full', barCls(v))} style={{ width: `${v}%` }} /></span>
      <span className="text-right font-semibold tabular-nums">{v}<span className="sr-only"> of 100, {band(v).label}</span></span>
    </li>
  );
}

function ScoreTab({ p, e, up, flash, onA11y }: { p: Paywall; e: PaywallEvaluation; up: Up; flash: (m: string) => void; onA11y?: () => void }) {
  const [filter, setFilter] = useState<'issues' | 'strengths'>('issues');
  const [allScores, setAllScores] = useState(false);
  const list = e.decisions.filter((d) => (filter === 'issues' ? d.polarity === 'negative' : d.polarity === 'positive'));
  const fixable = e.decisions.filter((d) => d.polarity === 'negative' && d.fix).length;
  const todo = e.decisions.filter((d) => d.title.startsWith('To fill in')).length;
  const b = band(e.overall);
  const dims = DIMS.map((d) => d.id).sort((x, y) => e.scores[x] - e.scores[y]);
  const weakest = dims.slice(0, 3);
  return (
    <div className="space-y-4 p-3">
      {/* 1. Summary: the overall verdict and what to do about it */}
      <div className="flex items-center gap-3" data-tour="score">
        <ScoreRing value={e.overall} />
        <div className="flex-1">
          <div className={cx('text-[13px] font-semibold', toneCls[b.tone])}>{b.label}</div>
          <p className="text-[11px] leading-snug text-ink-500">Design-quality assessment across 13 dimensions{e.ethics.length ? '. Capped at 59 while deceptive patterns remain.' : '.'}{todo ? ` ${todo} placeholder${todo === 1 ? '' : 's'} to fill in.` : ''}</p>
          {fixable > 0 && <Btn size="xs" variant="primary" className="mt-1.5" onClick={() => { const r = fixAll(p); up(() => r.paywall); flash(`Applied ${r.applied} fix${r.applied > 1 ? 'es' : ''} (undo available)`); }}><Icon d={I.wand} size={12} /> Apply {fixable} safe fix{fixable > 1 ? 'es' : ''}</Btn>}
        </div>
      </div>
      {/* No single "conversion" number: design quality by the areas that matter most for buying, each on its own. */}
      <section aria-label="Quality by area" className="rounded-lg border border-ink-200 p-2.5">
        <div className="flex items-center justify-between text-[12px]"><span className="flex items-center gap-1 font-medium">Quality by area <InfoTip title="Design quality, not a forecast">Each area is scored on its own from the design. There is deliberately no combined conversion number: design scores don’t predict a conversion rate. Compare designs with real results in Test → Live results.</InfoTip></span></div>
        <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">{BUY_AREAS.map((id) => { const d = DIMS.find((x) => x.id === id)!; return <li key={id} className="text-[11.5px]"><span className="flex justify-between"><span>{d.short}</span><span className="font-semibold tabular-nums">{e.scores[id]}</span></span><span className="mt-0.5 block h-1 rounded-full bg-ink-100" aria-hidden><span className={cx('block h-1 rounded-full', barCls(e.scores[id]))} style={{ width: `${e.scores[id]}%` }} /></span></li>; })}</ul>
      </section>

      {p.live && <LiveReportCard report={p.live} />}

      {/* 2. The weakest areas, always visible; the other ten on request */}
      <section aria-labelledby="dim-h">
        <div className="mb-1.5 flex items-center justify-between">
          <h3 id="dim-h" className="text-[12px] font-semibold">{allScores ? 'All 13 dimensions, weakest first' : 'Weakest areas'}</h3>
          <button type="button" aria-expanded={allScores} aria-controls="dim-list" onClick={() => setAllScores(!allScores)} className="min-h-[24px] rounded px-1.5 text-[11px] font-medium text-accent-700 hover:bg-ink-100">{allScores ? 'Show fewer' : 'Show all 13'}</button>
        </div>
        <ul id="dim-list" className="space-y-1.5">{(allScores ? dims : weakest).map((id) => <DimRow key={id} id={id} e={e} />)}</ul>
        <ul aria-label="What the bar colours mean" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-500">
          {LEGEND.map((l) => <li key={l.min} className="flex items-center gap-1"><span aria-hidden className={cx('inline-block h-2 w-3 rounded-sm', l.cls)} />{l.label}</li>)}
        </ul>
      </section>

      {/* 3. Decisions behind the scores */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[12px] font-semibold">Design decisions</h3>
          <div role="radiogroup" aria-label="Show" className="inline-flex rounded-md border border-ink-200 p-0.5 text-[11px]">
            {(['issues', 'strengths'] as const).map((f) => <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cx('min-h-[24px] rounded px-2 py-0.5', filter === f ? 'bg-ink-200 font-medium text-ink-900' : 'text-ink-500')}>{f === 'issues' ? `To improve (${e.decisions.filter((d) => d.polarity === 'negative').length})` : `Working (${e.decisions.filter((d) => d.polarity === 'positive').length})`}</button>)}
          </div>
        </div>
        {list.length ? <ul className="space-y-1.5">{list.map((d) => <DecisionCard key={d.id} d={d} onFix={() => { up(d.fix!); flash(`${d.fixLabel ?? 'Fix'} applied`); }} />)}</ul> : <p className="text-[12px] text-ink-500">{filter === 'issues' ? 'Nothing flagged. Validate with real people next.' : 'No strengths detected yet.'}</p>}
      </div>
      {onA11y && <Btn size="sm" className="w-full justify-center" onClick={onA11y}>Run automated accessibility check (all stages)</Btn>}
    </div>
  );
}

function EthicsTab({ p, e, up, flash }: { p: Paywall; e: PaywallEvaluation; up: Up; flash: (m: string) => void }) {
  const list = ethicsChecklist(e);
  const fails = list.filter((x) => !x.pass).length;
  return (
    <div className="space-y-3 p-3" data-tour="ethics">
      <div className={cx('rounded-lg p-3', fails ? 'bg-red-50 text-red-900' : 'bg-green-50 text-green-900')}>
        <div className="text-[13px] font-semibold">{fails ? `${fails} deceptive pattern${fails > 1 ? 's' : ''} found` : 'No deceptive patterns found'}</div>
        <p className="mt-1 text-[11px] leading-relaxed opacity-80">Checks are based on the FTC dark-patterns report, Mathur et al. (2019), consumer law for the selected market and Baymard checkout research. They help, but aren’t legal advice. Check with counsel before launch.</p>
      </div>
      <Select label="Market" value={p.market ?? 'global'} onChange={(v: Market) => up((x) => ({ ...x, market: v }))} options={(Object.keys(MARKET_LABEL) as Market[]).map((m) => ({ value: m, label: MARKET_LABEL[m] }))} hint={(p.market ?? 'global') === 'global' ? 'Pick a market to see which specific rules apply.' : 'Issues below include this market’s rules and sources (checked November 2026).'} />
      <ul className="space-y-1.5">
        {list.map((c) => (
          <li key={c.id} className={cx('rounded-lg border px-2.5 py-2', !c.pass ? 'border-red-300' : c.pending ? 'border-dashed border-amber-400' : 'border-ink-200')}>
            <div className="flex items-start gap-2">
              <span aria-hidden className={cx('mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full text-[11px] font-bold text-white', !c.pass ? 'bg-red-600' : c.pending ? 'bg-amber-600' : 'bg-green-600')}>{!c.pass ? '!' : c.pending ? '…' : '✓'}</span>
              <div className="flex-1">
                <div className="text-[12px] font-medium">{c.label}{c.pending && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-900">To fill in</span>}<span className="sr-only">{!c.pass ? ': failed' : c.pending ? ': placeholder to fill in' : ': passed'}</span></div>
                <div className="text-[11px] text-ink-500">{c.pass && !c.pending ? c.explain : c.decision!.why}</div>
                {(!c.pass || c.pending) && <div className="mt-1.5 flex flex-wrap items-center gap-2"><Sources ids={c.decision!.sources} />{c.decision!.fix && <Btn size="xs" variant="primary" onClick={() => { up(c.decision!.fix!); flash('Fixed'); }}>{c.decision!.fixLabel}</Btn>}</div>}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Meter({ label, cur, val, invert, help }: { label: string; cur: number; val: number; invert?: boolean; help: string }) {
  const d = val - cur;
  const better = invert ? d < 0 : d > 0;
  return (
    <div>
      <div className="flex items-center justify-between text-[12px]"><span className="flex items-center gap-1">{label}<InfoTip title={label}>{help}</InfoTip></span><span className="tabular-nums"><span className="text-ink-400">{cur} →</span> <strong>{val}</strong>{d !== 0 && <span className={cx('ml-1 text-[11px]', better ? 'text-green-700' : 'text-red-700')}>{d > 0 ? '+' : ''}{d}</span>}</span></div>
      <div className="relative mt-1 h-2 rounded-full bg-ink-100">
        <div className="absolute inset-y-0 left-0 rounded-full bg-ink-300" style={{ width: `${cur}%` }} />
        <div className={cx('absolute top-0 h-2 rounded-full', invert ? 'bg-amber-500' : 'bg-accent-500', 'opacity-80')} style={{ width: `${val}%` }} />
      </div>
    </div>
  );
}

function PsychologyTab({ p, e }: { p: Paywall; e: PaywallEvaluation }) {
  const base = useMemo(() => inputsFrom(p, e.ethics.length), [p, e.ethics.length]);
  const [inp, setInp] = useState<ExploreInputs | null>(null);
  const cur = explore(base);
  const i = inp ?? base;
  const out = explore(i);
  const set = (patch: Partial<ExploreInputs>) => setInp({ ...i, ...patch });
  const nums: (keyof ExploreInputs)[] = ['plans', 'features', 'discount', 'trialDays', 'steps', 'fields', 'priceIndex'];
  const RANGES: Record<string, [number, number, number]> = { plans: [1, 8, 1], features: [0, 40, 1], discount: [0, 60, 5], trialDays: [0, 30, 1], steps: [1, 7, 1], fields: [1, 20, 1], priceIndex: [0.5, 2, 0.05] };
  const [openP, setOpenP] = useState<string | null>(null);
  return (
    <div className="space-y-4 p-3">
      <div>
        <h3 className="text-[12px] font-semibold">What-if explorer</h3>
        <p className="text-[11px] leading-relaxed text-ink-500">Starts from your current design. Move the sliders to see how each lever shifts four <strong>heuristic indexes</strong> (0–100). They show direction and relative size from published principles, not predicted results.</p>
      </div>
      <div className="space-y-2.5 rounded-lg bg-ink-50 p-3">
        <Meter label="Decision effort" cur={cur.decisionEffort} val={out.decisionEffort} invert help="Effort to choose a plan. Lower is easier." />
        <Meter label="Cognitive effort" cur={cur.cognitiveEffort} val={out.cognitiveEffort} invert help="Reading, comparing and form-filling load. Lower is easier." />
        <Meter label="Purchase confidence" cur={cur.confidence} val={out.confidence} help="How safe the decision is likely to feel." />
        <Meter label="Combined index" cur={cur.potential} val={out.potential} help="Weighted mix of the above, for comparing scenarios. An index, not a conversion rate." />
      </div>
      <div className="space-y-3">
        {nums.map((k) => { const [mn, mx, st] = RANGES[k]; return (
          <div key={k}>
            <Range label={INPUT_META[k].label} value={i[k] as number} min={mn} max={mx} step={st} onChange={(v) => set({ [k]: v } as Partial<ExploreInputs>)} />
            <p className="text-[11px] text-ink-400">{INPUT_META[k].principle} · {INPUT_META[k].help}</p>
          </div>
        ); })}
        {(['socialProof', 'guarantee', 'renewalClear', 'decoy'] as const).map((k) => <Toggle key={k} label={INPUT_META[k].label} hint={`${INPUT_META[k].principle}`} checked={i[k]} onChange={(v) => set({ [k]: v })} />)}
        <Range label={INPUT_META.deceptive.label} value={i.deceptive} min={0} max={5} onChange={(v) => set({ deceptive: v })} />
        <Btn size="xs" disabled={!inp} onClick={() => setInp(null)}><Icon d={I.reset} size={12} /> Back to current design</Btn>
      </div>
      <details className="rounded-md border border-ink-200 p-2 text-[11px] text-ink-600">
        <summary className="cursor-pointer font-medium">How the indexes are calculated</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">{FORMULAS.map((f) => <li key={f}>{f}</li>)}</ul>
        <p className="mt-2">Weights are designer judgments informed by the sources in the principle library, not fitted to data.</p>
      </details>
      <div>
        <h3 className="mb-2 text-[12px] font-semibold">Principles in your design</h3>
        <ul className="space-y-1.5">
          {PRINCIPLES.map((pr) => { const a = pr.assess(p); return (
            <li key={pr.id} className="rounded-lg border border-ink-200">
              <button type="button" aria-expanded={openP === pr.id} onClick={() => setOpenP(openP === pr.id ? null : pr.id)} className="flex w-full items-start gap-2 px-2.5 py-2 text-left">
                <span className={cx('mt-0.5 rounded px-1.5 text-[11px] font-semibold', a.status === 'good' ? 'bg-green-100 text-green-800' : a.status === 'watch' ? 'bg-amber-100 text-amber-800' : a.status === 'risk' ? 'bg-red-100 text-red-800' : 'bg-ink-100 text-ink-500')}>{a.status === 'n/a' ? 'Not used' : a.status === 'good' ? 'Good' : a.status === 'watch' ? 'Watch' : 'Risk'}</span>
                <span className="flex-1"><span className="block text-[12px] font-medium">{pr.name}</span><span className="block text-[11px] text-ink-500">{a.text}</span></span>
              </button>
              {openP === pr.id && <PrincipleBody pr={pr} />}
            </li>
          ); })}
        </ul>
      </div>
    </div>
  );
}

export function PrincipleBody({ pr }: { pr: (typeof PRINCIPLES)[number] }) {
  const Row = ({ k, children }: { k: string; children: ReactNode }) => <p><strong className="text-ink-900">{k}. </strong>{children}</p>;
  return (
    <div className="space-y-1.5 border-t border-ink-100 px-2.5 py-2 text-[12px] leading-relaxed text-ink-700">
      <Row k="The idea">{pr.idea}</Row>
      <Row k="Use it ethically">{pr.ethical}</Row>
      <Row k="Misuse to avoid">{pr.misuse}</Row>
      <Row k="Limits of the evidence">{pr.limits}</Row>
      <Sources ids={pr.sources} />
    </div>
  );
}

export function PaywallInsights({ p, e, up, flash, tab, setTab, onA11y }: { p: Paywall; e: PaywallEvaluation; up: Up; flash: (m: string) => void; tab: InsightTab; setTab: (t: InsightTab) => void; onA11y?: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-ink-200 px-2"><Tabs label="Insights" value={tab} onChange={setTab} tabs={[{ id: 'score', label: 'Score' }, { id: 'ethics', label: <span>Ethics{e.ethics.length > 0 && <span className="ml-1 rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{e.ethics.length}</span>}</span> }, { id: 'psychology', label: 'Psychology' }]} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'score' && <ScoreTab p={p} e={e} up={up} flash={flash} onA11y={onA11y} />}
        {tab === 'ethics' && <EthicsTab p={p} e={e} up={up} flash={flash} />}
        {tab === 'psychology' && <PsychologyTab p={p} e={e} />}
      </div>
    </div>
  );
}
