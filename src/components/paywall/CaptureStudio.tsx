// The production page as captured at real device sizes: switch sizes, see all side by side, read the
// audit as numbered markers on the screenshot, inspect individual elements, and compare the original
// with an optimised version whose recommendations can be applied one by one.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Paywall } from '../../paywall/types';
import { answersToPaywall } from '../../paywall/audit';
import { decisions, evaluatePaywall, DIMS, type Dim } from '../../paywall/scoring';
import { analyzeFacts, enrichFromFacts } from '../../live/analyze';
import { auditDevice, crossDevice, CATEGORY_LABEL, BASIS_LABEL, type DeviceAudit, type Finding, type PageElement } from '../../live/visual';
import { sizeLabel, customSize, type Capture, type Shot, type DeviceSize } from '../../live/capture';
import type { Box } from '../../live/facts';
import { PaywallPreview, DEVICE_WIDTH, type Device } from './PaywallPreview';
import { AuditWizard } from './AuditWizard';
import { Btn, Modal, Segmented, cx } from '../ui';

type View = 'audit' | 'compare' | 'answers';
const TONE = { bad: { ring: 'border-red-500 bg-red-500/10', dot: 'bg-red-500', text: 'Problem' }, warn: { ring: 'border-amber-500 bg-amber-400/10', dot: 'bg-amber-500', text: 'Warning' }, info: { ring: 'border-sky-500 bg-sky-400/10', dot: 'bg-sky-500', text: 'Note' }, good: { ring: 'border-green-500 bg-green-400/10', dot: 'bg-green-500', text: 'OK' } } as const;
const ORDER = { bad: 0, warn: 1, info: 2, good: 3 } as const;
const labelOf = (s: Shot) => sizeLabel(s);
/** The 1440 desktop (or the widest up to it) opens first. */
export const defaultDevice = (shots: Shot[]) => (shots.find((s) => s.width === 1440 && !s.mobile) ?? [...shots].filter((s) => s.width <= 1440).sort((a, b) => b.width - a.width)[0] ?? shots[0]).device;
const previewDevice = (s: Shot): Device => (s.width < 600 ? 'mobile' : s.width < 1100 ? 'tablet' : 'desktop');

/** Fits content of a given width into its container. */
function useFit(width: number, max = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const fit = () => { const w = el.clientWidth - 2; if (w > 0) setScale(Math.min(max, w / width)); };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [width, max]);
  return { ref, scale };
}

interface Audited { shot: Shot; label: string; audit: DeviceAudit; numbered: Finding[] }

export function CaptureStudio({ capture, onClose, onBack, onCreate, onRecapture, busy, progress }: {
  capture: Capture; onClose: () => void; onBack?: () => void; onCreate: (p: Paywall) => void;
  onRecapture?: (sizes: DeviceSize[]) => void; busy?: boolean; progress?: string;
}) {
  const audited: Audited[] = useMemo(() => capture.shots.map((shot) => {
    const audit = auditDevice(shot.facts, { id: shot.device, width: shot.width, height: shot.height, mobile: shot.mobile });
    const numbered = audit.findings.filter((f) => f.tone !== 'good' && f.boxes.length).sort((a, b) => ORDER[a.tone] - ORDER[b.tone] || (a.boxes[0].y - b.boxes[0].y));
    return { shot, label: labelOf(shot), audit, numbered };
  }), [capture]);
  const cross = useMemo(() => crossDevice(audited.map((a) => ({ device: a.shot.device, label: a.label, facts: a.shot.facts, audit: a.audit }))), [audited]);
  const urls = useMemo(() => Object.fromEntries(capture.shots.map((s) => [s.device, URL.createObjectURL(s.image)])), [capture]);
  useEffect(() => () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)), [urls]);

  const [view, setView] = useState<View>('audit');
  const [device, setDevice] = useState<string>(defaultDevice(capture.shots));
  const [side, setSide] = useState(false);
  const [marks, setMarks] = useState(true);
  const [inspect, setInspect] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [selEl, setSelEl] = useState<string | null>(null);
  const [cw, setCw] = useState('1280'), [ch, setCh] = useState('800');
  const cur = audited.find((a) => a.shot.device === device) ?? audited[0];

  // Answers come from the widest capture (most content side by side).
  const primary = [...audited].sort((a, b) => b.shot.width - a.shot.width)[0];
  const base = useMemo(() => analyzeFacts(primary.shot.facts), [primary]);
  const [editAnswers, setEditAnswers] = useState(false);
  const report = useMemo(() => ({ ...base.report, captureId: capture.id, devices: audited.map((a) => ({ device: a.label, width: a.shot.width, height: a.shot.height, counts: a.audit.counts })) }), [base, capture.id, audited]);
  const rebuilt = useMemo(() => ({ ...enrichFromFacts(answersToPaywall(base.answers), primary.shot.facts), live: report }), [base, primary, report]);

  if (editAnswers) return <AuditWizard title={`Check the answers for “${base.answers.name}”`} intro="These answers were read from the captured page. Green ones were found on it, amber ones are guesses, and red ones can’t be seen from the page." initial={base.answers} evidence={base.report.evidence} onClose={() => setEditAnswers(false)} onCreate={(p) => onCreate({ ...enrichFromFacts(p, primary.shot.facts), live: report })} />;

  const select = (id: string | null) => { setSel(id); setSelEl(null); };
  const selFinding = cur.audit.findings.find((f) => f.id === sel) ?? cross.find((f) => f.id === sel) ?? null;
  const selElement = cur.audit.elements.find((e) => e.id === selEl) ?? null;

  return (
    <Modal size="full" title={`Production capture: ${capture.title}`} onClose={onClose} footer={<>
      {onBack && <Btn variant="ghost" onClick={onBack}>Back</Btn>}
      <Btn onClick={() => setEditAnswers(true)}>Check and edit answers</Btn>
      <Btn variant="primary" onClick={() => onCreate(rebuilt)}>Create design and score it</Btn>
    </>}>
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="View" value={view} onChange={(v: View) => setView(v)} options={[{ value: 'audit', label: 'Visual audit' }, { value: 'compare', label: 'Original vs optimised' }, { value: 'answers', label: 'Answers' }]} />
          {view !== 'answers' && <Segmented label="Device" value={side && view === 'audit' ? '__all' : device} onChange={(v: string) => { if (v === '__all') setSide(true); else { setSide(false); setDevice(v); select(null); } }} options={[...audited.map((a) => ({ value: a.shot.device, label: a.label })), ...(view === 'audit' && audited.length > 1 ? [{ value: '__all', label: 'Side by side' }] : [])]} />}
          {view === 'audit' && <>
            <label className="flex min-h-[28px] items-center gap-1.5 text-[12px]"><input type="checkbox" className="h-4 w-4 accent-accent-600" checked={marks} onChange={(e) => setMarks(e.target.checked)} />Annotations</label>
            {!side && <label className="flex min-h-[28px] items-center gap-1.5 text-[12px]"><input type="checkbox" className="h-4 w-4 accent-accent-600" checked={inspect} onChange={(e) => { setInspect(e.target.checked); setSelEl(null); }} />Inspect elements</label>}
          </>}
          {onRecapture && capture.mode === 'url' && view !== 'answers' && (
            <form className="ml-auto flex items-center gap-1 text-[12px]" onSubmit={(e) => { e.preventDefault(); const w = Number(cw), h = Number(ch); if (w >= 240 && w <= 2560 && h >= 320 && h <= 2000) onRecapture([customSize(w, h)]); }}>
              <label className="sr-only" htmlFor="cap-w">Width</label><input id="cap-w" inputMode="numeric" value={cw} onChange={(e) => setCw(e.target.value.replace(/\D/g, ''))} className="h-7 w-14 rounded border border-ink-200 bg-surface px-1 text-center" />
              <span aria-hidden>×</span>
              <label className="sr-only" htmlFor="cap-h">Height</label><input id="cap-h" inputMode="numeric" value={ch} onChange={(e) => setCh(e.target.value.replace(/\D/g, ''))} className="h-7 w-14 rounded border border-ink-200 bg-surface px-1 text-center" />
              <Btn size="xs" type="submit" disabled={busy}>{busy ? 'Capturing…' : 'Capture this size'}</Btn>
            </form>
          )}
        </div>
        {(busy || progress) && <p role="status" className="text-[12px] text-ink-600">{progress || 'Capturing…'}</p>}
        <CaptureNotes capture={capture} cur={side ? null : cur} />

        {view === 'audit' && side && (
          <div className="grid min-h-0 flex-1 gap-3 overflow-auto" style={{ gridTemplateColumns: `repeat(${audited.length}, minmax(0, 1fr))` }}>
            {audited.map((a) => (
              <section key={a.shot.device} aria-label={`${a.label} capture`} className="min-w-0">
                <h3 className="mb-1 flex items-center justify-between text-[12px] font-semibold"><span>{a.label} <span className="font-normal text-ink-500">{a.shot.width}×{a.shot.height}</span></span><Counts c={a.audit.counts} /></h3>
                <ShotCanvas a={a} url={urls[a.shot.device]} marks={marks} selected={null} onSelect={(id) => { setSide(false); setDevice(a.shot.device); select(id); }} />
              </section>
            ))}
          </div>
        )}

        {view === 'audit' && !side && (
          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-h-0 overflow-auto rounded-lg border border-ink-200 bg-ink-100/40 p-2">
              <ShotCanvas a={cur} url={urls[cur.shot.device]} marks={marks} selected={sel} onSelect={select} inspect={inspect} selEl={selEl} onSelectEl={(id) => { setSelEl(id); setSel(null); }} maxScale={cur.shot.width < 600 ? 1 : 0.9} />
            </div>
            <aside aria-label="Findings" className="min-h-0 overflow-y-auto pr-1">
              {selElement ? <ElementPanel el={selElement} findings={cur.audit.findings.filter((f) => f.elements.includes(selElement.id) || f.boxes.some((b) => overlapsBox(b, selElement.box)))} onClose={() => setSelEl(null)} onFinding={select} />
                : selFinding ? <FindingPanel f={selFinding} n={cur.numbered.indexOf(selFinding) + 1} onClose={() => select(null)} />
                : <FindingList a={cur} cross={cross} onSelect={select} />}
            </aside>
          </div>
        )}

        {view === 'compare' && <CompareOptimise cur={cur} url={urls[cur.shot.device]} rebuilt={rebuilt} onCreate={onCreate} />}

        {view === 'answers' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <p className="mb-2 text-[12px] text-ink-600">Read from the {primary.label.toLowerCase()} capture ({primary.shot.width}px). These answers build the design that gets scored; correct anything that’s wrong with <strong>Check and edit answers</strong>.</p>
            <ul className="space-y-1">{base.report.evidence.map((e) => (
              <li key={e.field} className="grid grid-cols-[150px_1fr] gap-2 border-t border-ink-100 pt-1 text-[12px]"><span className="font-medium text-ink-700">{e.label}</span><span className="text-ink-600"><span className={cx('mr-1.5 rounded px-1.5 py-px text-[11px] font-medium', e.status === 'found' ? 'bg-green-100 text-green-900' : e.status === 'guess' ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-900')}>{e.status === 'found' ? 'Found' : e.status === 'guess' ? 'Guess' : 'Check yourself'}</span>{e.note}</span></li>
            ))}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

const overlapsBox = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const Counts = ({ c }: { c: DeviceAudit['counts'] }) => <span className="flex gap-1.5 text-[11px] font-normal"><span className="text-red-700">{c.bad} problem{c.bad === 1 ? '' : 's'}</span><span className="text-amber-800">{c.warn} warning{c.warn === 1 ? '' : 's'}</span></span>;

function CaptureNotes({ capture, cur }: { capture: Capture; cur: Audited | null }) {
  const notes: string[] = [];
  if (capture.mode === 'tab') notes.push('Captured from an open tab: sizes were changed without reloading, so layouts that are chosen when the page loads may differ from a fresh visit.');
  if (cur?.shot.truncated) notes.push(`This page is ${cur.shot.page.h}px long; the capture shows the first ${cur.shot.imageH}px.`);
  if (cur && !cur.shot.loaded) notes.push('The page hadn’t finished loading within 30 seconds; some content may be missing.');
  if (cur && cur.shot.facts.texts.length < 15) notes.push('Very little text was found: the page may need a login, a cookie choice or a human check. Open it, get past that, and capture it from the open tab.');
  if (cur?.shot.facts.iframes) notes.push(`${cur.shot.facts.iframes} embedded frame(s) (often payment forms) appear in the screenshot but their contents can’t be measured.`);
  for (const f of capture.failed) notes.push(`${f.width}×${f.height} couldn’t be captured: ${f.error}`);
  return notes.length ? <ul className="space-y-0.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11.5px] text-amber-900">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null;
}

function ShotCanvas({ a, url, marks, selected, onSelect, inspect, selEl, onSelectEl, maxScale = 1 }: { a: Audited; url: string; marks: boolean; selected: string | null; onSelect: (id: string) => void; inspect?: boolean; selEl?: string | null; onSelectEl?: (id: string) => void; maxScale?: number }) {
  const { ref, scale } = useFit(a.shot.imageW, maxScale);
  const { shot, audit, numbered } = a;
  const sel = audit.findings.find((f) => f.id === selected);
  const S = (v: number) => v * scale;
  const boxStyle = (b: Box) => ({ left: S(b.x), top: S(b.y), width: Math.max(6, S(b.w)), height: Math.max(6, S(b.h)) });
  useEffect(() => { if (!sel?.boxes[0] || !ref.current) return; const sc = ref.current.closest('.overflow-auto'); sc?.scrollTo?.({ top: Math.max(0, S(sel.boxes[0].y) - 80), behavior: 'smooth' }); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} className="w-full">
      <div className="relative mx-auto overflow-hidden rounded shadow-[0_10px_40px_-20px_rgba(0,0,0,.6)]" style={{ width: S(shot.imageW), height: S(shot.imageH) }}>
        <img src={url} alt={`The page as captured at ${shot.width}×${shot.height}`} width={S(shot.imageW)} height={S(shot.imageH)} className="block select-none" draggable={false} />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-accent-500" style={{ top: S(audit.fold) }}><span className="absolute right-1 top-0.5 rounded bg-accent-600 px-1 text-[10px] font-medium text-white">End of first screen</span></div>
        {sel && sel.boxes.map((b, i) => <div key={i} aria-hidden className={cx('pointer-events-none absolute rounded border-2', TONE[sel.tone].ring)} style={boxStyle(b)} />)}
        {inspect && onSelectEl && [...audit.elements].slice(0, 80).sort((x, y) => y.box.w * y.box.h - x.box.w * x.box.h).map((e) => ( // big first, so nested elements stay clickable
          <button key={e.id} type="button" aria-label={`Inspect ${e.kind}: ${e.label.slice(0, 40)}`} onClick={() => onSelectEl(e.id)} className={cx('absolute rounded-sm border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent-500', selEl === e.id ? 'border-2 border-accent-600 bg-accent-500/15' : 'border-dashed border-accent-400/70 hover:bg-accent-500/10')} style={boxStyle(e.box)} />
        ))}
        {marks && numbered.map((f, i) => {
          const b = f.boxes[0];
          return <button key={f.id} type="button" aria-label={`${TONE[f.tone].text} ${i + 1}: ${f.title}`} title={f.title} onClick={() => onSelect(f.id)} className={cx('absolute z-10 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white shadow ring-2 ring-white outline-none focus-visible:ring-accent-500', TONE[f.tone].dot, selected === f.id && 'scale-125')} style={{ left: Math.max(0, Math.min(S(shot.imageW) - 24, S(b.x + b.w) - 12)), top: Math.max(0, S(b.y) - 12) }}>{i + 1}</button>;
        })}
      </div>
    </div>
  );
}

function FindingList({ a, cross, onSelect }: { a: Audited; cross: Finding[]; onSelect: (id: string) => void }) {
  const groups = Object.keys(CATEGORY_LABEL).map((c) => [c, a.audit.findings.filter((f) => f.category === c).sort((x, y) => ORDER[x.tone] - ORDER[y.tone])] as const).filter(([, l]) => l.length);
  return (
    <div className="space-y-3 text-[12.5px]">
      <div className="flex items-center justify-between"><h3 className="text-[13px] font-semibold">{a.label} · {a.shot.width}×{a.shot.height}</h3><Counts c={a.audit.counts} /></div>
      {a.audit.zoom < 1 && <p className="rounded bg-red-50 px-2 py-1 text-[11.5px] text-red-900">The page is wider than this screen, so phones show it zoomed out to {Math.round(a.audit.zoom * 100)}%: sizes below are as people see them.</p>}
      {cross.length > 0 && <section><h4 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">Across sizes</h4><ul className="space-y-1">{cross.map((f) => <Row key={f.id} f={f} onClick={() => onSelect(f.id)} />)}</ul></section>}
      {groups.map(([c, l]) => (
        <section key={c}><h4 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">{CATEGORY_LABEL[c as keyof typeof CATEGORY_LABEL]}</h4>
          <ul className="space-y-1">{l.map((f) => <Row key={f.id} f={f} n={a.numbered.indexOf(f) + 1 || undefined} onClick={() => onSelect(f.id)} />)}</ul>
        </section>
      ))}
    </div>
  );
}
const Row = ({ f, n, onClick }: { f: Finding; n?: number; onClick: () => void }) => (
  <li><button type="button" onClick={onClick} className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-ink-100">
    {n ? <span className={cx('mt-0.5 flex h-5 min-w-5 flex-none items-center justify-center rounded-full text-[10.5px] font-bold text-white', TONE[f.tone].dot)}>{n}</span> : <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', TONE[f.tone].dot)} />}
    <span className="min-w-0"><span className="sr-only">{TONE[f.tone].text}: </span><span className="font-medium text-ink-900">{f.title}</span><span className="block truncate text-[11.5px] text-ink-500">{f.detail}</span></span>
  </button></li>
);

function FindingPanel({ f, n, onClose }: { f: Finding; n: number; onClose: () => void }) {
  return (
    <div className="space-y-2 text-[12.5px]">
      <button type="button" onClick={onClose} className="text-[12px] font-medium text-accent-700 underline">← All findings</button>
      <h3 className="flex items-start gap-2 text-[14px] font-semibold">{n > 0 && <span className={cx('mt-0.5 flex h-5 min-w-5 flex-none items-center justify-center rounded-full text-[10.5px] font-bold text-white', TONE[f.tone].dot)}>{n}</span>}{f.title}</h3>
      <p className="text-ink-500">{TONE[f.tone].text} · {CATEGORY_LABEL[f.category]}</p>
      <Block title="Assessment">{f.detail}</Block>
      {f.recommendation && <Block title="Recommendation">{f.recommendation}</Block>}
      <Block title="Basis"><span className="rounded bg-ink-100 px-1.5 py-px text-[11px] font-medium">{BASIS_LABEL[f.basis]}</span>{f.source && <span className="ml-1.5 text-ink-600">{f.source}</span>}<span className="mt-1 block text-[11.5px] text-ink-500">{f.basis === 'heuristic' ? 'A rule of this tool, not a published standard: treat it as a prompt to check.' : f.basis === 'convention' ? 'Platform guidance or common practice.' : f.basis === 'standard' ? 'A published standard or regulation.' : 'Supported by published usability research.'} Its effect on conversion hasn’t been measured on your users.</span></Block>
    </div>
  );
}
function ElementPanel({ el, findings, onClose, onFinding }: { el: PageElement; findings: Finding[]; onClose: () => void; onFinding: (id: string) => void }) {
  const issues = findings.filter((f) => f.tone !== 'good');
  return (
    <div className="space-y-2 text-[12.5px]">
      <button type="button" onClick={onClose} className="text-[12px] font-medium text-accent-700 underline">← All findings</button>
      <h3 className="text-[14px] font-semibold">{({ cta: 'Main button', button: 'Button', headline: 'Headline', price: 'Price', plan: 'Plan card', field: 'Form field', checkbox: 'Checkbox', text: 'Text', overlay: 'Fixed layer' } as const)[el.kind]}: “{el.label.slice(0, 60)}”</h3>
      <table className="w-full text-[12px]"><tbody>{el.props.map(([k, v]) => <tr key={k} className="border-t border-ink-100"><th scope="row" className="w-28 py-1 pr-2 text-left font-medium text-ink-600">{k}</th><td className="py-1 text-ink-900">{v}</td></tr>)}<tr className="border-t border-ink-100"><th scope="row" className="py-1 pr-2 text-left font-medium text-ink-600">First screen</th><td>{el.aboveFold ? 'Yes' : 'No, below it'}</td></tr></tbody></table>
      <Block title={issues.length ? `${issues.length} issue${issues.length === 1 ? '' : 's'} here` : 'Assessment'}>
        {issues.length ? <ul className="space-y-1">{issues.map((f) => <li key={f.id}><button type="button" onClick={() => onFinding(f.id)} className="text-left"><span className={cx('mr-1.5 inline-block h-2 w-2 rounded-full', TONE[f.tone].dot)} /><span className="font-medium underline">{f.title}</span>{f.recommendation && <span className="block text-ink-600">{f.recommendation}</span>}</button></li>)}</ul>
          : 'No issues were found on this element by the checks that ran.'}
      </Block>
      {findings.some((f) => f.tone === 'good') && <Block title="Working well">{findings.filter((f) => f.tone === 'good').map((f) => f.title).join('; ')}</Block>}
    </div>
  );
}
const Block = ({ title, children }: { title: string; children: ReactNode }) => <section><h4 className="text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">{title}</h4><div className="mt-0.5 text-ink-800">{children}</div></section>;

// ---------------------------------------------------------------- original vs optimised

const KEY_DIMS: Dim[] = ['conversion', 'hierarchy', 'cta', 'trust', 'pricing', 'accessibility', 'friction', 'mobile'];
function CompareOptimise({ cur, url, rebuilt, onCreate }: { cur: Audited; url: string; rebuilt: Paywall; onCreate: (p: Paywall) => void }) {
  const recs = useMemo(() => decisions(rebuilt).filter((d) => d.polarity === 'negative' && d.fix), [rebuilt]);
  const [on, setOn] = useState<Set<string>>(() => new Set(recs.map((r) => r.title)));
  const [mode, setMode] = useState<'side' | 'original' | 'optimised'>('side');
  const optimised = useMemo(() => {
    let p = rebuilt;
    // Decisions are matched by title: their ids are regenerated on every evaluation.
    for (const r of recs) if (on.has(r.title)) { const d = decisions(p).find((x) => x.title === r.title && x.fix); if (d) p = d.fix!(p); }
    return { ...p, name: `${rebuilt.name} (optimised)` };
  }, [rebuilt, recs, on]);
  const e0 = useMemo(() => evaluatePaywall(rebuilt), [rebuilt]), e1 = useMemo(() => evaluatePaywall(optimised), [optimised]);
  const visual = cur.audit.findings.filter((f) => f.recommendation && f.tone !== 'good');
  const dev = previewDevice(cur.shot);
  return (
    <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-h-0 flex-col gap-2">
        <Segmented label="Show" value={mode} onChange={(v: typeof mode) => setMode(v)} options={[{ value: 'side', label: 'Side by side' }, { value: 'original', label: 'Original' }, { value: 'optimised', label: 'Optimised' }]} />
        <div className={cx('grid min-h-0 flex-1 gap-3 overflow-auto', mode === 'side' && 'grid-cols-2')}>
          {mode !== 'optimised' && <section aria-label="Original production design" className="min-w-0"><h3 className="mb-1 text-[12px] font-semibold">Original <span className="font-normal text-ink-500">production, as captured ({cur.label})</span></h3><ShotCanvas a={cur} url={url} marks={false} selected={null} onSelect={() => {}} /></section>}
          {mode !== 'original' && <section aria-label="Optimised design" className="min-w-0"><h3 className="mb-1 text-[12px] font-semibold">Optimised <span className="font-normal text-ink-500">rebuilt from the capture, {on.size} change{on.size === 1 ? '' : 's'} applied</span></h3><ScaledPreview paywall={optimised} device={dev} /></section>}
        </div>
      </div>
      <aside aria-label="Recommendations and scores" className="min-h-0 space-y-3 overflow-y-auto pr-1 text-[12.5px]">
        <section>
          <h3 className="text-[13px] font-semibold">Scores</h3>
          <p className="mb-1 text-[11.5px] text-ink-500">Heuristic scores from Conversion Studio’s model (0 to 100). They are predictions from design rules, not measured results. The original is scored from its rebuilt version.</p>
          <table className="w-full text-[12px]"><thead><tr className="text-left text-ink-500"><th scope="col" className="font-medium"> </th><th scope="col" className="font-medium">Original</th><th scope="col" className="font-medium">Optimised</th></tr></thead><tbody>
            <ScoreRow label="Overall UX score" a={e0.overall} b={e1.overall} />
            {KEY_DIMS.map((d) => <ScoreRow key={d} label={d === 'conversion' ? 'Conversion potential (est.)' : DIMS.find((x) => x.id === d)!.short} a={e0.scores[d]} b={e1.scores[d]} />)}
          </tbody></table>
          <p className="mt-1.5 rounded bg-ink-100 px-2 py-1 text-[11.5px] text-ink-700"><strong>Measured results:</strong> none yet. Create both versions as designs and run them in <strong>Test</strong> to measure real behaviour.</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5"><Btn size="xs" onClick={() => onCreate(rebuilt)}>Create original as design</Btn><Btn size="xs" variant="primary" onClick={() => onCreate(optimised)}>Create optimised as design</Btn></div>
        </section>
        <section>
          <h3 className="text-[13px] font-semibold">Recommendations you can apply ({on.size} of {recs.length})</h3>
          <div className="mb-1 flex gap-2 text-[11.5px]"><button type="button" className="text-accent-700 underline" onClick={() => setOn(new Set(recs.map((r) => r.title)))}>Apply all</button><button type="button" className="text-accent-700 underline" onClick={() => setOn(new Set())}>Remove all</button></div>
          {recs.length ? <ul className="space-y-1.5">{recs.map((r) => (
            <li key={r.title}><label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4 flex-none accent-accent-600" checked={on.has(r.title)} onChange={(e) => setOn((s) => { const n = new Set(s); if (e.target.checked) n.add(r.title); else n.delete(r.title); return n; })} /><span><span className="font-medium text-ink-900">{r.fixLabel ?? r.improvement}</span><span className="block text-[11.5px] text-ink-500">{r.title} · {r.evidence} evidence</span></span></label></li>
          ))}</ul> : <p className="text-ink-500">Nothing to apply automatically.</p>}
        </section>
        {visual.length > 0 && <section>
          <h3 className="text-[13px] font-semibold">Layout changes for your design tool ({cur.label})</h3>
          <p className="mb-1 text-[11.5px] text-ink-500">These come from the capture’s layout at this size and aren’t part of the rebuilt design: make them in the real page or Figma.</p>
          <ul className="space-y-1">{visual.map((f) => <li key={f.id} className="flex gap-1.5"><span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', TONE[f.tone].dot)} /><span><span className="font-medium">{f.title}.</span> {f.recommendation}</span></li>)}</ul>
        </section>}
      </aside>
    </div>
  );
}
const ScoreRow = ({ label, a, b }: { label: string; a: number; b: number }) => <tr className="border-t border-ink-100"><th scope="row" className="py-1 pr-2 text-left font-medium text-ink-700">{label}</th><td className="tabular-nums">{a}</td><td className="tabular-nums">{b} {b !== a && <span className={b > a ? 'text-green-700' : 'text-red-700'}>({b > a ? '+' : ''}{b - a})</span>}</td></tr>;

function ScaledPreview({ paywall, device }: { paywall: Paywall; device: Device }) {
  const { ref, scale } = useFit(DEVICE_WIDTH[device]);
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useEffect(() => { const el = inner.current; if (!el || typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(() => setH(el.offsetHeight)); ro.observe(el); return () => ro.disconnect(); }, []);
  return (
    <div ref={ref} className="w-full">
      <div className="mx-auto overflow-hidden rounded shadow-[0_10px_40px_-20px_rgba(0,0,0,.6)]" style={{ width: DEVICE_WIDTH[device] * scale, height: h ? h * scale : undefined }}>
        <div ref={inner} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: DEVICE_WIDTH[device] }}><PaywallPreview paywall={paywall} device={device} annotate={false} /></div>
      </div>
    </div>
  );
}
