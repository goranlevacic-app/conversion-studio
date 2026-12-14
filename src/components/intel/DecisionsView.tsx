// Design analysis → Decisions: each significant element judged in the page's context, with observed facts,
// inferred intent and predicted behaviour kept apart, recommendations in full, and an optional AI second opinion.
import { useEffect, useRef, useState } from 'react';
import type { Capture } from '../../live/capture';
import { analyseHierarchy } from '../../intel/hierarchy';
import { analyseComponents } from '../../intel/components';
import { analyseDecisions, reviewMessages, AUDIENCES, GOALS, PAGE_TYPES, QUESTIONS, ROLE_LABEL, type Audience, type Basis, type ContextInput, type DecisionReport, type Goal, type Inferred, type PageType } from '../../intel/decisions';
import { currentEngine, readAiSettings } from '../../ai/engines';
import { cache, compCache, typeCache, colourCache, componentCache, analyseRest } from './cache';
import { FrameShell, noCopy, overlay, readEdits, usePageFrame, writeEdits } from './TypeColourViews';
import { Badge, Btn, cx } from '../ui';

const CONTEXT_KEY = (cap: string) => `conversion-studio/intel/context/v1/${cap}`;
/** Numbers and sizes of effect in an AI answer that the evidence sent doesn't contain. */
export function unsupportedClaims(answer: string, evidence: string): string[] {
  const ev = evidence.toLowerCase();
  const found = answer.match(/\b\d+(?:[.,]\d+)?\s?(?:%|x|×|px|percent|times)?|\b(?:double[sd]?|triple[sd]?|quadruple[sd]?|halve[sd]?|tenfold)\b/gi) ?? [];
  return [...new Set(found.map((x) => x.trim()))].filter((x) => !ev.includes(x.toLowerCase().replace(/\s/g, '')) && !ev.includes(x.toLowerCase()));
}
const BASIS: Record<Basis, { label: string; tone: string }> = { measured: { label: 'Observed', tone: 'bg-info-100 text-info-text' }, inferred: { label: 'Inferred intent', tone: 'bg-violet-100 text-violet-900' }, predicted: { label: 'Predicted behaviour', tone: 'bg-warning-100 text-warning-text' } };
const BasisTag = ({ b }: { b: Basis }) => <span className={cx('rounded px-1 text-2xs font-medium', BASIS[b].tone)}>{BASIS[b].label}</span>;
const Verdict = ({ v }: { v: 'fits' | 'concern' | 'not evaluated' }) => <Badge tone={v === 'fits' ? 'good' : v === 'concern' ? 'warn' : 'neutral'}>{v === 'fits' ? 'Fits' : v === 'concern' ? 'Concern' : 'Not evaluated'}</Badge>;
const Source = ({ i }: { i: Inferred<unknown> }) => <span className="block text-2xs text-muted-foreground">{i.source === 'entered' ? 'Entered by you.' : `Inferred (${i.confidence} confidence): ${i.evidence.join('; ')}.`}</span>;

export function DecisionsView({ cap, device }: { cap: Capture; device: string }) {
  const key = `${cap.id}:${device}`;
  const [input, setInputState] = useState<ContextInput>(() => readEdits(CONTEXT_KEY(cap.id)) as ContextInput);
  const setInput = (v: ContextInput) => { setInputState(v); writeEdits(CONTEXT_KEY(cap.id), v as Record<string, never>); };
  const [r, setR] = useState<DecisionReport | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const page = useRef<{ d: Document; w: Window } | null>(null);
  const run = (d: Document, w: Window, inp: ContextInput) => {
    try {
      const h = cache.get(key) ?? analyseHierarchy(d, w); cache.set(key, h);
      if (!compCache.has(key) || !typeCache.has(key) || !colourCache.has(key)) analyseRest(key, d, w, h);
      const p = componentCache.get(key) ?? analyseComponents(d, w, h); componentCache.set(key, p);
      const res = analyseDecisions(d, w, { h, c: compCache.get(key), t: typeCache.get(key), k: colourCache.get(key), p }, cap.url, inp);
      setR(res); setSel((s) => s && res.decisions.some((x) => x.id === s) ? s : res.decisions.find((x) => x.status === 'concern')?.id ?? res.decisions[0]?.id ?? null); setErr('');
    } catch (e) { setErr((e as Error).message); }
  };
  const pf = usePageFrame(cap, device, (d, w) => { page.current = { d, w }; run(d, w, input); });
  useEffect(() => { if (page.current) run(page.current.d, page.current.w, input); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [input]);
  const d = r?.decisions.find((x) => x.id === sel) ?? null;
  // Numbered markers on the page.
  useEffect(() => {
    const doc = pf.frame.current?.contentDocument; if (!doc?.body || !r) return;
    const o = overlay(doc);
    r.decisions.forEach((x, i) => { const b = o.boxOf(x.el); if (!b) return; const on = x.id === sel;
      o.add(`left:${b.x - 2}px;top:${b.y - 2}px;width:${b.w + 4}px;height:${b.h + 4}px;border:${on ? 3 : 2}px ${on ? 'solid' : 'dashed'} ${x.status === 'concern' ? '#d97706' : '#16a34a'};border-radius:4px`);
      o.add(`left:${Math.max(0, b.x - 12)}px;top:${Math.max(0, b.y - 12)}px;width:22px;height:22px;border-radius:11px;background:${x.status === 'concern' ? '#d97706' : '#16a34a'};color:#fff;font:700 12px/22px system-ui,sans-serif;text-align:center`, String(i + 1));
      if (x.els.length > 1) for (const id of x.els.slice(1)) o.outline(id, x.status === 'concern' ? '#d97706' : '#16a34a'); });
    if (d) { const b = o.boxOf(d.el); if (b) doc.defaultView!.scrollTo({ top: Math.max(0, b.y - 160), behavior: 'smooth' }); }
  }, [r, sel, d, pf.frame]);
  // AI second opinion (the person's own engine).
  const [ai, setAi] = useState<{ id: string; text: string; busy: boolean; engine: string; remote: boolean; error?: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const askAi = async () => {
    if (!d || !r) return;
    abort.current?.abort(); const ac = new AbortController(); abort.current = ac;
    const eng = currentEngine((p, t) => setAi((a) => a && a.busy && !a.text ? { ...a, error: undefined, engine: `${a.engine.split(' · ')[0]} · ${t || `loading ${Math.round(p * 100)}%`}` } : a));
    setAi({ id: d.id, text: '', busy: true, engine: eng.label, remote: eng.remote });
    try { await eng.chat(reviewMessages(d, r.context), { signal: ac.signal, maxTokens: 400, onToken: (t) => setAi((a) => a && a.id === d.id ? { ...a, text: a.text + t } : a) }); setAi((a) => a && { ...a, busy: false, engine: eng.label }); }
    catch (e) { if (!ac.signal.aborted) setAi((a) => a && { ...a, busy: false, error: (e as Error).message }); }
  };
  useEffect(() => () => abort.current?.abort(), []);
  if (!pf.src) return noCopy;
  const ctx = r?.context;
  const aiCfg = readAiSettings();
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[320px_minmax(0,1fr)_440px]">
      <aside aria-label="Context and decisions" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <section aria-label="Page context" className="space-y-2">
          <h3 className="font-semibold">Context</h3>
          <p className="text-xs text-subtle-foreground">Decisions are judged against this. Values you don’t set are inferred from the page and labelled.</p>
          {ctx && (
            <>
              <label className="block"><span className="font-medium">Page type</span>
                <select value={ctx.pageType.value} onChange={(e) => setInput({ ...input, pageType: e.target.value as PageType })} className="mt-0.5 block w-full rounded border border-border px-1 py-0.5">{Object.entries(PAGE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <Source i={ctx.pageType} /></label>
              <label className="block"><span className="font-medium">Audience</span>
                <select value={ctx.audience.value} onChange={(e) => setInput({ ...input, audience: e.target.value as Audience })} className="mt-0.5 block w-full rounded border border-border px-1 py-0.5">{Object.entries(AUDIENCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <Source i={ctx.audience} /></label>
              <label className="block"><span className="font-medium">Visitor goal</span>
                <select value={ctx.goal.value} onChange={(e) => setInput({ ...input, goal: e.target.value as Goal })} className="mt-0.5 block w-full rounded border border-border px-1 py-0.5">{Object.entries(GOALS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <Source i={ctx.goal} /></label>
              <label className="block"><span className="font-medium">Business objective</span>
                <input type="text" defaultValue={input.objective ?? ''} placeholder={ctx.objective.value} onBlur={(e) => setInput({ ...input, objective: e.target.value })} className="mt-0.5 block w-full rounded border border-border px-1 py-0.5" />
                <Source i={ctx.objective} /></label>
              {Object.keys(input).length > 0 && <button type="button" className="text-xs text-primary-text underline" onClick={() => setInput({})}>Use the inferred context</button>}
            </>
          )}
        </section>
        {r && (
          <section aria-label="Decisions">
            <h3 className="mb-1 font-semibold">Decisions <span className="font-normal text-muted-foreground">{r.decisions.filter((x) => x.status === 'concern').length} with concerns, of {r.decisions.length}</span></h3>
            {!r.decisions.length && <p className="text-muted-foreground">No significant elements found.</p>}
            <ol className="space-y-1">{r.decisions.map((x, i) => (
              <li key={x.id}><button type="button" aria-current={x.id === sel} onClick={() => setSel(x.id)} className={cx('flex w-full items-start gap-2 rounded border px-2 py-1 text-left', x.id === sel ? 'border-accent-400 bg-primary-soft' : 'border-border hover:bg-hover')}>
                <span className={cx('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-2xs font-bold text-white', x.status === 'concern' ? 'bg-warning' : 'bg-success')}>{i + 1}</span>
                <span className="min-w-0"><span className="font-medium">{ROLE_LABEL[x.role]}</span><span className="block truncate text-xs text-subtle-foreground">{x.label}</span>{x.recommendations.length > 0 && <span className="text-2xs text-warning-text">{x.recommendations.length} recommendation{x.recommendations.length === 1 ? '' : 's'}</span>}</span>
              </button></li>))}</ol>
          </section>
        )}
        {r && <section aria-label="Not evaluated"><h3 className="mb-0.5 font-semibold">Not evaluated</h3><ul className="list-disc pl-4 text-subtle-foreground">{r.notEvaluated.map((n) => <li key={n}>{n}</li>)}</ul></section>}
      </aside>
      <FrameShell {...pf} title={`Page copy for decisions, ${pf.src.label}`} status={r ? null : 'Reading the page…'} err={err} />
      <aside aria-label="Decision detail" className="min-h-0 space-y-3 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        <p className="rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">Each answer says what it rests on: <BasisTag b="measured" /> facts measured on the page, <BasisTag b="inferred" /> what the element seems to be for, <BasisTag b="predicted" /> what people are likely to do. Predictions aren’t verified until tested.</p>
        {d && (
          <article aria-label={`Decision: ${ROLE_LABEL[d.role]}`} className="space-y-3">
            <header><h3 className="text-base font-semibold">{ROLE_LABEL[d.role]}</h3><p className="text-subtle-foreground">{d.label}</p></header>
            <dl className="space-y-1.5">
              <div><dt><BasisTag b="measured" /></dt><dd className="mt-0.5">{d.facts.join(' · ')}</dd></div>
              <div><dt><BasisTag b="inferred" /></dt><dd className="mt-0.5">{d.intent}</dd></div>
              <div><dt><BasisTag b="predicted" /></dt><dd className="mt-0.5">{d.predicted}</dd></div>
            </dl>
            <table className="w-full text-xs"><caption className="sr-only">The decision, question by question</caption>
              <tbody>{d.answers.map((a) => (
                <tr key={a.q} className="border-t border-border align-top"><th scope="row" className="w-[34%] py-1 pr-2 text-left font-medium">{QUESTIONS[a.q]}</th><td className="py-1"><div className="mb-0.5 flex flex-wrap gap-1"><Verdict v={a.verdict} /><BasisTag b={a.basis} /></div>{a.text}</td></tr>))}</tbody></table>
            {d.recommendations.map((x) => (
              <section key={x.id} aria-label={`Recommendation: ${x.problem}`} className="rounded-md border border-warning-200 bg-warning-50/40 p-2">
                <h4 className="font-semibold">{x.problem}</h4>
                <dl className="mt-1 grid grid-cols-[110px_1fr] gap-x-2 gap-y-1 text-xs">
                  <dt className="font-medium">Evidence</dt><dd>{x.evidence} <BasisTag b={x.basis} /></dd>
                  <dt className="font-medium">Why it matters</dt><dd>{x.why}</dd>
                  <dt className="font-medium">Proposal</dt><dd>{x.proposal}</dd>
                  <dt className="font-medium">Alternatives</dt><dd>{x.alternatives.join('; ')}.</dd>
                  <dt className="font-medium">Expected impact</dt><dd>{x.impact} <BasisTag b="predicted" /></dd>
                  <dt className="font-medium">Complexity</dt><dd>{x.complexity.level}: {x.complexity.why}</dd>
                  <dt className="font-medium">Confidence</dt><dd>{x.confidence.level}: {x.confidence.why}</dd>
                  <dt className="font-medium">Trade-offs</dt><dd>{x.tradeoffs}</dd>
                  <dt className="font-medium">Validate with</dt><dd>{x.validate}</dd>
                </dl>
              </section>))}
            {!d.recommendations.length && <p className="text-success-text">No recommendation: the measured evidence doesn’t point to a better alternative for this context.</p>}
            <section aria-label="AI second opinion" className="rounded-md border border-border p-2">
              <h4 className="font-semibold">Second opinion from AI <span className="font-normal text-muted-foreground">optional</span></h4>
              <p className="text-xs text-subtle-foreground">Sends only the evidence above for this element to {aiCfg.engine === 'local' ? 'the model in this browser (nothing leaves the device)' : 'your AI provider, with your key'}. The answer is an opinion, not a measurement, and can be wrong. Choose the engine under Ask.</p>
              {ai?.id === d.id ? (
                <div className="mt-1">
                  <p className="text-2xs text-muted-foreground">{ai.engine}{ai.remote ? ' · sent to your provider' : ' · on this device'} · not verified</p>
                  {ai.error ? <p role="alert" className="text-destructive-text">{ai.error}</p> : <p className="whitespace-pre-wrap">{ai.text || (ai.busy ? 'Thinking…' : '')}</p>}
                  {!ai.busy && !ai.error && r && (() => { const bad = unsupportedClaims(ai.text, reviewMessages(d, r.context).map((m) => m.content).join('\n')); return bad.length > 0 && <p className="mt-1 rounded bg-danger-50 p-1 text-xs text-destructive-text border border-danger-200">Not in the evidence: {bad.map((x) => `“${x}”`).join(', ')}. No measurement here supports these figures; treat them as the model’s invention.</p>; })()}
                  {ai.busy ? <Btn size="sm" onClick={() => { abort.current?.abort(); setAi((a) => a && { ...a, busy: false }); }}>Stop</Btn> : <Btn size="sm" onClick={() => void askAi()}>Ask again</Btn>}
                </div>
              ) : <Btn size="sm" className="mt-1" onClick={() => void askAi()}>Ask for a second opinion</Btn>}
            </section>
          </article>
        )}
      </aside>
    </div>
  );
}
