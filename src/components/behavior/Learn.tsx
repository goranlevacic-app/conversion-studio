// Learning lab: short self-experiments demonstrating behavioural principles with the user's own measurements.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LearnData } from '../../lib/behaviorStore';
import { emptyLearn } from '../../lib/behaviorStore';
import { fittsID, hickH } from '../../behavior/principles';
import { mean, median, fmtMs } from '../../behavior/bstats';
import { Btn, Segmented, cx } from '../ui';
import { Scatter, KindBadge } from './charts';
import { SourceLinks } from '../AnalysisPanel';

type Ex = 'fitts' | 'hick' | 'wording' | 'hierarchy' | 'trust' | 'steps';
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

export function linreg(pts: { x: number; y: number }[]) {
  const n = pts.length;
  if (n < 3) return null;
  const mx = mean(pts.map((p) => p.x)), my = mean(pts.map((p) => p.y));
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0), sxy = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
  if (!sxx) return null;
  const b = sxy / sxx, a = my - b * mx;
  const ssr = pts.reduce((s, p) => s + (p.y - (a + b * p.x)) ** 2, 0), sst = pts.reduce((s, p) => s + (p.y - my) ** 2, 0);
  return { a, b, r2: sst ? 1 - ssr / sst : 0, n };
}

const VARY = 'Your numbers reflect one person, one device and one moment. Practice, fatigue, input device, screen size, motivation and what you expected all shift them. A self-experiment shows that an effect exists and roughly how it feels; it cannot tell you how your users will behave. That needs representative participants and enough of them.';

export function Learn({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [ex, setEx] = useState<Ex>('fitts');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Exercise" value={ex} onChange={setEx} options={[{ value: 'fitts', label: 'Target size' }, { value: 'hick', label: 'Number of choices' }, { value: 'wording', label: 'Ambiguous wording' }, { value: 'hierarchy', label: 'Visual hierarchy' }, { value: 'trust', label: 'Trust & risk' }, { value: 'steps', label: 'Extra steps' }]} />
        <Btn size="xs" variant="ghost" className="ml-auto" onClick={() => set(() => emptyLearn())}>Clear my results</Btn>
      </div>
      {ex === 'fitts' && <FittsEx data={data} set={set} />}
      {ex === 'hick' && <HickEx data={data} set={set} />}
      {ex === 'wording' && <WordingEx data={data} set={set} />}
      {ex === 'hierarchy' && <HierarchyEx data={data} set={set} />}
      {ex === 'trust' && <TrustEx data={data} set={set} />}
      {ex === 'steps' && <StepsEx data={data} set={set} />}
      <p className="rounded-md bg-muted p-2.5 text-xs text-subtle-foreground"><strong>Why individual results vary: </strong>{VARY}</p>
    </div>
  );
}

function Shell({ title, intro, sources, children, result }: { title: string; intro: string; sources: string[]; children: ReactNode; result: ReactNode }) {
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="rounded-lg border border-border bg-card p-3">
        <div className="mb-1 flex items-center gap-2"><h3 className="text-sm font-semibold">{title}</h3><span className="ml-auto flex gap-1.5"><SourceLinks ids={sources} /></span></div>
        <p className="mb-3 text-xs text-subtle-foreground">{intro}</p>
        {children}
      </section>
      <aside className="space-y-2 rounded-lg border border-border bg-card p-3"><div className="flex items-center gap-2"><h3 className="text-xs font-semibold">Your results</h3><KindBadge k="measured" /></div>{result}</aside>
    </div>
  );
}

function FittsEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const arena = useRef<HTMLDivElement>(null);
  const trials = useRef<{ w: number; d: number }[]>([]);
  const [i, setI] = useState(-1);
  const [armed, setArmed] = useState(false);
  const t0 = useRef(0);
  const run = useRef<LearnData['fitts']>([]);
  const start = () => { const w = arena.current?.clientWidth ?? 600; const maxD = Math.max(160, w - 120); trials.current = shuffle([24, 44, 80].flatMap((ww) => [0.25, 0.55, 0.9].flatMap((f) => [{ w: ww, d: Math.round(maxD * f) }, { w: ww, d: Math.round(maxD * f) }]))); run.current = []; setI(0); setArmed(false); };
  const tr = trials.current[i];
  const finish = () => {
    const hits = run.current.filter((r) => !r.miss);
    const reg = linreg(hits.map((r) => ({ x: fittsID(r.d, r.w), y: r.mt })));
    set((d) => ({ ...d, fitts: run.current, calibration: reg ? { a: Math.round(reg.a), b: Math.round(reg.b), r2: reg.r2, n: reg.n, device: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse' } : d.calibration }));
    setI(-1);
  };
  const hit = (miss: boolean) => {
    const mt = performance.now() - t0.current;
    run.current.push({ id: i, w: tr.w, d: tr.d, mt: Math.round(mt), miss });
    if (i + 1 >= trials.current.length) finish(); else { setI(i + 1); setArmed(false); }
  };
  const pts = data.fitts.filter((r) => !r.miss).map((r) => ({ x: fittsID(r.d, r.w), y: r.mt }));
  const cal = data.calibration;
  return (
    <Shell title="How target size and distance affect interaction time" intro="Click the grey start dot, then the blue target as quickly and accurately as you can. 18 trials vary width (24–80px) and distance. Your times are fitted to MT = a + b·log₂(D/W+1). The fit becomes your personal calibration for the Fitts principle." sources={['fitts-1954', 'mackenzie-1992', 'nng-fitts']}
      result={pts.length ? <>
        <Scatter points={pts} line={cal ? { a: cal.a, b: cal.b } : undefined} xLabel="Index of difficulty (bits)" yLabel="Movement time (ms)" />
        {cal && <p className="text-xs">MT ≈ <strong>{cal.a} + {cal.b}·ID</strong> ms · R² = {cal.r2.toFixed(2)} · n = {cal.n} ({cal.device})</p>}
        <p className="text-2xs text-muted-foreground">Misses: {data.fitts.filter((r) => r.miss).length} of {data.fitts.length}. Smaller, farther targets usually take longer and are missed more. That’s the speed–accuracy trade-off.</p>
      </> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div ref={arena} className="relative h-[300px] overflow-hidden rounded-md border border-border bg-card-2" onPointerDown={(e) => { if (armed && e.target === e.currentTarget) hit(true); }}>
        {i < 0 && <div className="grid h-full place-items-center"><Btn variant="primary" onClick={start}>Start 18 trials</Btn></div>}
        {i >= 0 && tr && <>
          <button type="button" aria-label="Start dot" onPointerDown={(e) => { e.stopPropagation(); t0.current = performance.now(); setArmed(true); }} className={cx('absolute top-1/2 h-8 w-8 -translate-y-1/2 rounded-full', armed ? 'bg-ink-300' : 'bg-ink-700')} style={{ left: 24 }} />
          {armed && <button type="button" aria-label="Target" onPointerDown={(e) => { e.stopPropagation(); hit(false); }} className="absolute top-1/2 -translate-y-1/2 rounded bg-primary" style={{ left: 24 + 16 + tr.d - tr.w / 2, width: tr.w, height: tr.w }} />}
          <span className="absolute bottom-2 right-3 text-2xs text-muted-foreground">Trial {i + 1}/{trials.current.length}{armed ? '' : ': press the dark dot'}</span>
        </>}
      </div>
    </Shell>
  );
}

const WORDS = ['Apple', 'River', 'Candle', 'Pencil', 'Garden', 'Rocket', 'Violin', 'Ladder', 'Mirror', 'Basket', 'Planet', 'Wallet'];
function HickEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [trial, setTrial] = useState<{ n: number; opts: string[]; target: string } | null>(null);
  const [left, setLeft] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const t0 = useRef(0);
  const acc = useRef<LearnData['hick']>([]);
  const next = (queue: number[]) => {
    if (!queue.length) { set((d) => ({ ...d, hick: acc.current })); setTrial(null); return; }
    const n = queue[0]; const opts = shuffle(WORDS).slice(0, n);
    setTrial({ n, opts, target: opts[Math.floor(Math.random() * n)] }); setLeft(queue.slice(1)); setReady(false);
    window.setTimeout(() => { setReady(true); t0.current = performance.now(); }, 600 + Math.random() * 600);
  };
  const by = [1, 2, 4, 8].map((n) => ({ n, rts: data.hick.filter((h) => h.n === n && h.ok).map((h) => h.rt) })).filter((x) => x.rts.length);
  return (
    <Shell title="How the number of choices affects decision time" intro="A word appears; click the matching button. Rounds mix 1, 2, 4 and 8 options (24 trials). Per Hick–Hyman, simple choice time grows with log₂(n+1). Watch how much and how little it grows." sources={['hick-1952', 'hyman-1953', 'lawsofux-hick']}
      result={by.length ? <>
        <Scatter points={by.map((x) => ({ x: hickH(x.n), y: median(x.rts) }))} line={linreg(by.map((x) => ({ x: hickH(x.n), y: median(x.rts) }))) ?? undefined} xLabel="log₂(n+1) bits" yLabel="Median RT (ms)" />
        <ul className="text-xs">{by.map((x) => <li key={x.n}>{x.n} option{x.n > 1 ? 's' : ''}: median {fmtMs(median(x.rts))} (n={x.rts.length})</li>)}</ul>
        <p className="text-2xs text-muted-foreground">Errors: {data.hick.filter((h) => !h.ok).length}. Real pages add reading and judgement, so differences there are usually larger and less regular.</p>
      </> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div className="grid min-h-[260px] place-items-center rounded-md border border-border bg-card-2 p-4">
        {!trial && <Btn variant="primary" onClick={() => { acc.current = []; next(shuffle([1, 2, 4, 8].flatMap((n) => Array(6).fill(n)))); }}>Start 24 trials</Btn>}
        {trial && <div className="w-full text-center">
          <p className="mb-4 text-2xl font-bold" aria-live="polite">{ready ? trial.target : '…'}</p>
          {ready && <div className="mx-auto grid max-w-md grid-cols-4 gap-2">{trial.opts.map((o) => <button key={o} type="button" className="min-h-[44px] rounded-md border border-border-strong bg-card text-sm hover:bg-hover" onClick={() => { acc.current.push({ n: trial.n, rt: Math.round(performance.now() - t0.current), ok: o === trial.target }); next(left); }}>{o}</button>)}</div>}
          <p className="mt-3 text-2xs text-muted-foreground">{left.length} left</p>
        </div>}
      </div>
    </Shell>
  );
}

const DOCS = [{ doc: 'Invoice · March', vague: 'Continue', specific: 'Download invoice' }, { doc: 'Contract · v2', vague: 'Continue', specific: 'Sign contract' }, { doc: 'Receipt · #4821', vague: 'Continue', specific: 'Email receipt' }, { doc: 'Report · Q1', vague: 'Continue', specific: 'Share report' }];
function WordingEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [queue, setQueue] = useState<('vague' | 'specific')[]>([]);
  const [layout, setLayout] = useState(DOCS);
  const t0 = useRef(0);
  const acc = useRef<LearnData['wording']>([]);
  const cond = queue[0];
  const begin = () => { acc.current = []; const q = shuffle(['vague', 'vague', 'vague', 'specific', 'specific', 'specific'] as const); setQueue([...q]); setLayout(shuffle(DOCS)); t0.current = performance.now(); };
  const pick = (ok: boolean) => { acc.current.push({ cond, rt: Math.round(performance.now() - t0.current), ok }); const rest = queue.slice(1); if (!rest.length) set((d) => ({ ...d, wording: acc.current })); setQueue(rest); setLayout(shuffle(DOCS)); t0.current = performance.now(); };
  const s = (c: 'vague' | 'specific') => data.wording.filter((w) => w.cond === c);
  return (
    <Shell title="How ambiguous wording introduces uncertainty" intro="Task: “Download the March invoice.” In some rounds every button says “Continue”, so you must read the context. In others the buttons say what they do. 6 rounds, random order." sources={['nng-ui-copy', 'nng-get-started']}
      result={data.wording.length ? <ul className="space-y-1 text-xs">{(['vague', 'specific'] as const).map((c) => <li key={c}><strong>{c === 'vague' ? 'Generic labels' : 'Specific labels'}</strong>: median {fmtMs(median(s(c).map((x) => x.rt)))} · {s(c).filter((x) => !x.ok).length} wrong of {s(c).length}</li>)}<li className="text-2xs text-muted-foreground">Generic labels move the work of interpretation onto the user. Specific labels can also prevent confident wrong clicks.</li></ul> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div className="min-h-[220px] rounded-md border border-border bg-card-2 p-4">
        {!cond ? <div className="grid h-[200px] place-items-center"><Btn variant="primary" onClick={begin}>Start 6 rounds</Btn></div> : <>
          <p className="mb-3 text-sm font-semibold">Download the March invoice.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{layout.map((d) => <div key={d.doc} className="rounded-md border border-border bg-card p-2 text-xs"><p className="mb-2 text-subtle-foreground">{d.doc}</p><button type="button" className="min-h-[40px] w-full rounded-md bg-ink-800 px-2 text-xs text-ink-50" onClick={() => pick(d.doc.startsWith('Invoice'))}>{d[cond]}</button></div>)}</div>
          <p className="mt-2 text-2xs text-muted-foreground">{queue.length} left</p>
        </>}
      </div>
    </Shell>
  );
}

const ACTIONS = ['Export', 'Duplicate', 'Archive', 'Preview', 'Share', 'Print', 'Rename', 'Save changes'];
function HierarchyEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [queue, setQueue] = useState<('flat' | 'clear')[]>([]);
  const [order, setOrder] = useState(ACTIONS);
  const t0 = useRef(0);
  const acc = useRef<LearnData['hierarchy']>([]);
  const cond = queue[0];
  const begin = () => { acc.current = []; setQueue(shuffle(['flat', 'flat', 'flat', 'clear', 'clear', 'clear'] as const)); setOrder(shuffle(ACTIONS)); t0.current = performance.now(); };
  const click = (a: string) => { if (a !== 'Save changes') return; acc.current.push({ cond, rt: Math.round(performance.now() - t0.current) }); const rest = queue.slice(1); if (!rest.length) set((d) => ({ ...d, hierarchy: acc.current })); setQueue(rest); setOrder(shuffle(ACTIONS)); t0.current = performance.now(); };
  const s = (c: 'flat' | 'clear') => data.hierarchy.filter((w) => w.cond === c).map((x) => x.rt);
  return (
    <Shell title="How visual hierarchy influences discoverability" intro="Find and click “Save changes”. In flat rounds every action looks the same. In clear rounds the main action is emphasised. 6 rounds; positions shuffle each time." sources={['material-buttons', 'sdt']}
      result={data.hierarchy.length ? <ul className="space-y-1 text-xs"><li><strong>Flat</strong>: median {fmtMs(median(s('flat')))}</li><li><strong>Clear hierarchy</strong>: median {fmtMs(median(s('clear')))}</li><li className="text-2xs text-muted-foreground">Emphasis helps only when it marks the action people want. Emphasising the wrong one speeds up the wrong click.</li></ul> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div className="min-h-[200px] rounded-md border border-border bg-card-2 p-4">
        {!cond ? <div className="grid h-[180px] place-items-center"><Btn variant="primary" onClick={begin}>Start 6 rounds</Btn></div> : <>
          <div className="flex flex-wrap gap-2">{order.map((a) => <button key={a} type="button" onClick={() => click(a)} className={cx('min-h-[40px] rounded-md px-3 text-sm', cond === 'clear' && a === 'Save changes' ? 'bg-primary font-semibold text-white' : 'border border-border-strong bg-card text-foreground')}>{a}</button>)}</div>
          <p className="mt-2 text-2xs text-muted-foreground">{queue.length} left</p>
        </>}
      </div>
    </Shell>
  );
}

function TrustEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [queue, setQueue] = useState<('plain' | 'signals')[]>([]);
  const acc = useRef<LearnData['trust']>([]);
  const cond = queue[0];
  const rate = (v: number) => { acc.current.push({ cond, rating: v }); const rest = queue.slice(1); if (!rest.length) set((d) => ({ ...d, trust: acc.current })); setQueue(rest); };
  const avg = (c: 'plain' | 'signals') => { const r = data.trust.filter((x) => x.cond === c).map((x) => x.rating); return r.length ? mean(r).toFixed(1) : '—'; };
  return (
    <Shell title="How trust and perceived risk affect willingness to act" intro="You’ll see the same €49 payment step twice, once plain and once with genuine reassurance. Rate how willing you’d be to continue. This is self-report, not behaviour." sources={['pavlou-2003', 'baymard-checkout']}
      result={data.trust.length ? <><p className="text-xs">Plain: <strong>{avg('plain')}</strong>/7 · With trust information: <strong>{avg('signals')}</strong>/7</p><KindBadge k="reported" /><p className="text-2xs text-muted-foreground">Seeing both versions makes the difference obvious, which inflates it. Real users see one version, so test between-subjects.</p></> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div className="grid min-h-[220px] place-items-center rounded-md border border-border bg-card-2 p-4">
        {!cond ? <Btn variant="primary" onClick={() => { acc.current = []; setQueue(shuffle(['plain', 'signals'] as const)); }}>Start</Btn> : (
          <div className="w-full max-w-sm space-y-3">
            <div className="rounded-lg border border-border bg-card p-4 text-sm">
              <p className="font-semibold">Annual plan · €49</p>
              {cond === 'signals' && <ul className="my-2 space-y-0.5 text-xs text-subtle-foreground"><li>🔒 Payment processed by a regulated provider</li><li>↩ Full refund within 30 days, no questions</li><li>✉ Receipt and cancellation link sent by email</li></ul>}
              <div className="mt-2 rounded-md bg-ink-900 py-2 text-center font-semibold text-ink-50">Pay €49</div>
            </div>
            <fieldset><legend className="mb-1 text-xs">How willing would you be to continue?</legend><div className="flex gap-1">{[1, 2, 3, 4, 5, 6, 7].map((v) => <button key={v} type="button" className="h-10 w-10 rounded-md border border-border-strong bg-card text-sm hover:bg-hover" onClick={() => rate(v)}>{v}</button>)}</div></fieldset>
          </div>
        )}
      </div>
    </Shell>
  );
}

function StepsEx({ data, set }: { data: LearnData; set: (fn: (d: LearnData) => LearnData) => void }) {
  const [queue, setQueue] = useState<('one' | 'three')[]>([]);
  const [step, setStep] = useState(0);
  const t0 = useRef(0);
  const acc = useRef<LearnData['steps']>([]);
  const cond = queue[0];
  const fields = ['Name (any)', 'City (any)', 'Favourite colour'];
  useEffect(() => { if (cond) { t0.current = performance.now(); setStep(0); } }, [cond, queue.length]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cond === 'three' && step < 2) { setStep(step + 1); return; }
    acc.current.push({ cond, ms: Math.round(performance.now() - t0.current) });
    const rest = queue.slice(1); if (!rest.length) set((d) => ({ ...d, steps: acc.current })); setQueue(rest);
  };
  const s = (c: 'one' | 'three') => data.steps.filter((x) => x.cond === c).map((x) => x.ms);
  const shown = useMemo(() => (cond === 'one' ? fields : [fields[step]]), [cond, step]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Shell title="How unnecessary steps increase completion friction" intro="Fill the same three fields twice: once on one screen and once split over three screens. Type anything; nothing is stored." sources={['baymard-checkout', 'nng-progressive']}
      result={data.steps.length ? <ul className="space-y-1 text-xs"><li><strong>One screen</strong>: {fmtMs(median(s('one')))}</li><li><strong>Three screens</strong>: {fmtMs(median(s('three')))}</li><li className="text-2xs text-muted-foreground">Splitting can still be right when steps are long or conditional. Measure completion, not only time.</li></ul> : <p className="text-xs text-muted-foreground">Run the exercise to see your data.</p>}>
      <div className="grid min-h-[220px] place-items-center rounded-md border border-border bg-card-2 p-4">
        {!cond ? <Btn variant="primary" onClick={() => { acc.current = []; setQueue(shuffle(['one', 'three'] as const)); }}>Start</Btn> : (
          <form key={`${cond}-${step}-${queue.length}`} onSubmit={submit} className="w-full max-w-xs space-y-2" autoComplete="off">
            <p className="text-2xs text-muted-foreground">{cond === 'three' ? `Step ${step + 1} of 3` : 'Single step'}</p>
            {shown.map((f, i) => <label key={f} className="block text-xs">{f}<input required autoFocus={i === 0} className="mt-0.5 h-10 w-full rounded-md border border-border-strong px-2 text-base" /></label>)}
            <button type="submit" className="min-h-[40px] w-full rounded-md bg-ink-900 text-sm font-semibold text-ink-50">{cond === 'three' && step < 2 ? 'Next' : 'Finish'}</button>
          </form>
        )}
      </div>
    </Shell>
  );
}
