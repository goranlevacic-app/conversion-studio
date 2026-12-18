// User flows: map how people move between pages or screens, check the route to a goal and compare
// it with an optimised route.
//  Left: flows and new-flow sources (crawl a site, record a journey, Figma prototype).
//  Centre: the flow diagram (screens with thumbnails, connections, the route highlighted).
//  Right: start and goal, effort estimates, issues, steps, optimised route, the selected screen.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Flow, FlowNode } from '../../flows/model';
import { flowFromPages, flowFromFigma } from '../../flows/model';
import { analyzeFlow, roleLabel, type FlowAnalysis, type FlowSeverity } from '../../flows/analyze';
import { flowReportMarkdown } from '../../flows/report';
import { crawlSite, recordJourney, captureSteps, type RecordedStep } from '../../flows/sources';
import { DEVICE_SIZES, loadCapture, type Capture } from '../../live/capture';
import { ROLE_LABEL, type ScreenRole } from '../../live/flow';
import { addToAudit, readIndex, requestAuditOpen, sessionCaptures, isActive } from '../../audit/pages';
import { extensionAtLeast, extensionVersion, EXTENSION_ZIP } from '../../live/extension';
import { PUBLIC_URL } from '../../lib/share';
import { persist } from '../../lib/persist';
import { navigate, type Slots } from '../shell/Nav';
import { Btn, Segmented, cx } from '../ui';

import { readFlows, flowFacts, FLOWS_KEY as KEY } from '../../flows/store';
import { inProject, projectOf, setActiveProject, stamp, useActiveProject } from '../../project/store';
import { useOnSynced } from '../../cloud/onSynced';
import { FlowTraffic } from './FlowTraffic';
import { DecideButton } from '../decisions/DecideButton';
import { fromFlowIssue } from '../../evidence/finding';
import { readRoute, writeRoute, onRouteChange, routeUrl } from '../../lib/route';
const SEV: Record<FlowSeverity, { label: string; dot: string }> = { critical: { label: 'Critical', dot: 'bg-destructive' }, major: { label: 'Major', dot: 'bg-orange-500' }, minor: { label: 'Minor', dot: 'bg-warning-400' }, info: { label: 'Note', dot: 'bg-info' } };
const getCapture = async (id?: string): Promise<Capture | undefined> => (id ? sessionCaptures.get(id) ?? (await loadCapture(id).catch(() => undefined)) : undefined);

export function FlowsWorkspace({ flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const [flows, setFlows] = useState<Flow[]>(readFlows);
  useOnSynced('flow', () => setFlows(readFlows()));
  const [current, setCurrent] = useState<string | null>(() => { const r = readRoute(); return r?.mode === 'flows' && r.id && flows.some((f) => f.id === r.id) ? r.id : flows.find((f) => inProject(f))?.id ?? null; });
  const project = useActiveProject();
  const shown = flows.filter((f) => inProject(f, project.id));
  const firstProject = useRef(project.id);
  useEffect(() => { const f = flows.find((x) => x.id === current); if (f && !inProject(f)) setActiveProject(projectOf(f)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (firstProject.current === project.id) return; firstProject.current = project.id; const all = readFlows(); setFlows(all); if (!all.some((f) => f.id === current && inProject(f, project.id))) setCurrent(all.find((f) => inProject(f, project.id))?.id ?? null); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const r = readRoute(); if (current && r?.id !== current) writeRoute({ mode: 'flows', id: current, params: {} }, !!r?.id); }, [current]);
  useEffect(() => onRouteChange((r) => { if (r?.mode === 'flows' && r.id && r.id !== current && readFlows().some((f) => f.id === r.id)) setCurrent(r.id); }), [current]);
  const [pane, setPane] = useState<'list' | 'diagram' | 'results'>('diagram');
  const save = (f: Flow[]) => { setFlows(f); persist(KEY, JSON.stringify(f)); };
  const flow = flows.find((f) => f.id === current) ?? null;
  const added = (f: Flow) => { f = stamp(f, project.id); save([f, ...flows]); setCurrent(f.id); setPane('diagram'); flash(`Flow “${f.name}” mapped: ${f.nodes.length} screens`); };
  const update = (f: Flow) => save(flows.map((x) => (x.id === f.id ? f : x)));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none border-b border-border bg-card px-2 py-1 lg:hidden">
        <Segmented label="Panel" value={pane} onChange={(v: typeof pane) => setPane(v)} options={[{ value: 'list', label: `Flows (${shown.length})` }, { value: 'diagram', label: 'Diagram' }, { value: 'results', label: 'Results' }]} />
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[270px_minmax(0,1fr)]">
        <aside aria-label="Flows" className={cx('min-h-0 overflow-y-auto border-r border-border bg-card p-3', pane !== 'list' && 'max-lg:hidden')}>
          <NewFlow onFlow={added} flash={flash} />
          <h2 className="mb-1 mt-4 text-sm font-semibold text-foreground">Flows</h2>
          {!shown.length ? <p className="text-xs text-muted-foreground">No flows in “{project.name}” yet.</p> : (
            <ul className="space-y-1">{shown.map((f) => (
              <li key={f.id} className={cx('rounded-md border', current === f.id ? 'border-accent-400 bg-primary-soft/50' : 'border-transparent hover:bg-hover')}>
                <button type="button" onClick={() => { setCurrent(f.id); setPane('diagram'); }} aria-current={current === f.id ? 'page' : undefined} className="block w-full px-2 py-1.5 text-left">
                  <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
                  <span className="block text-2xs text-muted-foreground">{f.source === 'figma' ? 'Figma prototype' : f.source === 'record' ? 'Recorded journey' : 'Site crawl'} · {f.nodes.length} screens</span>
                </button>
                <button type="button" onClick={() => { const rest = flows.filter((x) => x.id !== f.id); save(rest); if (current === f.id) setCurrent(rest.find((x) => inProject(x, project.id))?.id ?? null); }} className="mb-1 ml-2 text-2xs text-muted-foreground underline">Remove</button>
              </li>
            ))}</ul>
          )}
        </aside>
        <div className={cx('min-h-0', pane === 'list' && 'max-lg:hidden')}>
          {flow ? <FlowView key={flow.id} flow={flow} onChange={update} pane={pane} flash={flash} /> : (
            <div className="grid h-full place-items-center bg-background p-6"><div className="max-w-md text-center"><span aria-hidden className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground shadow-xs"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 6h4v4H5zM15 14h4v4h-4zM9 8h3a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2" /></svg></span><h2 className="text-lg font-semibold text-foreground">Map a user flow</h2><p className="mt-1 text-sm text-subtle-foreground">Crawl a site from a start page, record a journey by clicking through it yourself, or use a Figma prototype sent to the Audit. Then pick a start and a goal: the route, the effort per step, dead ends, pass-through steps and missing states are checked, and an optimised route is suggested.</p></div></div>
          )}
        </div>
      </div>
    </div>
  );
}

function NewFlow({ onFlow, flash }: { onFlow: (f: Flow) => void; flash: (m: string) => void }) {
  const [src, setSrc] = useState<'crawl' | 'record' | 'figma'>('crawl');
  const [url, setUrl] = useState(''), [size, setSize] = useState('d1440');
  const [max, setMax] = useState(8), [depth, setDepth] = useState(2), [scope, setScope] = useState('');
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [err, setErr] = useState('');
  const [steps, setSteps] = useState<RecordedStep[] | null>(null);
  const stopRef = useRef(false), finishRef = useRef<(() => void) | null>(null);
  const ext = extensionVersion();
  const dev = DEVICE_SIZES.find((d) => d.id === size)!;
  const figmaPages = readIndex().filter((p) => p.source === 'figma' && inProject(p) && isActive(p));
  const [pick, setPick] = useState<Set<string>>(new Set());
  const finishPages = async (caps: Capture[], failed: string[], source: 'crawl' | 'record', rec?: RecordedStep[]) => {
    if (!caps.length) throw new Error(failed[0] ?? 'No page could be captured.');
    const { stored } = await addToAudit(caps);
    if (!stored) flash('Couldn’t store the captures in this browser; they will be gone after a reload.');
    const host = (() => { try { return new URL(caps[0].url).host; } catch { return caps[0].title; } })();
    onFlow(flowFromPages(caps, { name: `${source === 'crawl' ? 'Crawl' : 'Journey'}: ${host}`, source, start: rec?.[0]?.url ?? caps[0].url, steps: rec, notes: [
      source === 'crawl' ? `Crawled within ${host}, up to ${max} pages and ${depth} link${depth === 1 ? '' : 's'} deep; connections are the links each page contains.` : 'Recorded in your browser; each page was then loaded again fresh to capture it, so pages that depend on a form you sent may look different.',
      `Captured at ${dev.label} (${dev.width}×${dev.height}). Every page is also in the Audit.`, ...failed.map((f) => `Not captured: ${f}`)] }));
  };
  const crawl = async () => {
    setBusy(true); setErr(''); stopRef.current = false;
    try { const r = await crawlSite(url, dev, { max, depth, scope }, setProgress, () => stopRef.current); await finishPages(r.caps, r.failed, 'crawl'); setUrl(''); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  const record = async () => {
    setBusy(true); setErr(''); setSteps([]);
    try {
      const r = recordJourney(url, setSteps); finishRef.current = r.finish;
      const got = await r.done; finishRef.current = null;
      if (!got.length) throw new Error('No pages were recorded.');
      const c = await captureSteps(got, dev, setProgress);
      await finishPages(c.caps, c.failed, 'record', got); setUrl(''); setSteps(null);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); finishRef.current = null; }
  };
  const fromFigma = async () => {
    setErr('');
    const caps = (await Promise.all([...pick].map(getCapture))).filter(Boolean) as Capture[];
    if (!caps.length) { setErr('Those Figma pages aren’t stored in this browser any more.'); return; }
    const f = flowFromFigma(caps, { name: `Prototype: ${caps[0].figma?.fileName ?? 'Figma'}` });
    if (f.nodes.length < 2) { setErr('Choose pages with at least two frames.'); return; }
    onFlow(f); setPick(new Set());
  };
  const inp = 'mt-1 h-8 w-full rounded-md border border-border bg-card px-2 text-sm';
  return (
    <section aria-label="New flow">
      <h2 className="text-sm font-semibold text-foreground">New flow</h2>
      <div className="mt-1"><Segmented label="Source" value={src} onChange={(v: typeof src) => setSrc(v)} options={[{ value: 'crawl', label: 'Crawl' }, { value: 'record', label: 'Record' }, { value: 'figma', label: 'Figma' }]} /></div>
      {src !== 'figma' && <>
        <label className="mt-2 block text-xs">Start page<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" className={inp} /></label>
        <label className="mt-1.5 block text-xs">Size<select value={size} onChange={(e) => setSize(e.target.value)} className={inp}>{DEVICE_SIZES.map((d) => <option key={d.id} value={d.id}>{d.label} ({d.width}×{d.height})</option>)}</select></label>
      </>}
      {src === 'crawl' && <>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <label className="text-xs">Pages (3–15)<input type="number" min={3} max={15} value={max} onChange={(e) => setMax(Math.max(3, Math.min(15, Number(e.target.value) || 8)))} className={inp} /></label>
          <label className="text-xs">Link depth<select value={depth} onChange={(e) => setDepth(Number(e.target.value))} className={inp}>{[1, 2, 3].map((d) => <option key={d}>{d}</option>)}</select></label>
        </div>
        <label className="mt-1.5 block text-xs">Only paths starting with (optional)<input value={scope} onChange={(e) => setScope(e.target.value)} placeholder="/pricing" className={inp} /></label>
        <p className="mt-1 text-2xs text-muted-foreground">Stays on the start page’s site; pricing, sign-up and checkout links go first.</p>
        {busy ? <Btn className="mt-1.5 w-full" onClick={() => { stopRef.current = true; }}>Stop after this page</Btn> : <Btn variant="primary" className="mt-1.5 w-full" disabled={!ext || !url.trim()} onClick={() => void crawl()}>Crawl and map</Btn>}
      </>}
      {src === 'record' && <>
        <p className="mt-1 text-2xs text-muted-foreground">A window opens on the start page. Click through the journey as a customer would (it notes each page and what you clicked), then close the window or press Finish. Each page is then captured fresh.</p>
        {busy && steps ? <>
          <ol className="mt-1.5 max-h-36 list-decimal space-y-0.5 overflow-y-auto pl-5 text-xs">{steps.map((s, i) => <li key={i}><span className="font-medium">{s.title || s.url}</span>{s.via && <span className="text-muted-foreground"> ← “{s.via.text}”</span>}</li>)}</ol>
          {finishRef.current && <Btn variant="primary" className="mt-1.5 w-full" onClick={() => finishRef.current?.()}>Finish recording ({steps.length} page{steps.length === 1 ? '' : 's'})</Btn>}
        </> : <Btn variant="primary" className="mt-1.5 w-full" disabled={!ext || !extensionAtLeast(2, 4) || !url.trim() || busy} onClick={() => void record()}>Start recording</Btn>}
        {ext && !extensionAtLeast(2, 4) && <p className="mt-1 text-xs text-warning-text">Recording needs Reader extension 2.4. <a className="underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the update</a>.</p>}
      </>}
      {src === 'figma' && <>
        {figmaPages.length ? <>
          <p className="mt-1 text-2xs text-muted-foreground">Pages sent from the Figma plugin to the Audit. Choose the frames of one prototype; connections come from their prototype links.</p>
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">{figmaPages.map((p) => <li key={p.captureId}><label className="flex items-center gap-1.5 text-xs"><input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={pick.has(p.captureId)} onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(p.captureId); else n.delete(p.captureId); setPick(n); }} /><span className="truncate">{p.title}</span></label></li>)}</ul>
          <div className="mt-1 flex gap-1.5"><Btn size="xs" onClick={() => setPick(new Set(figmaPages.map((p) => p.captureId)))}>All</Btn><Btn variant="primary" className="flex-1" disabled={pick.size === 0} onClick={() => void fromFigma()}>Map prototype</Btn></div>
        </> : <p className="mt-1.5 text-xs text-subtle-foreground">No Figma frames yet. In Figma, run the Conversion Studio plugin and use <strong>Send to audit</strong> on the frames of your prototype. <button type="button" className="text-primary-text underline" onClick={() => navigate('audit')}>Go to the Audit</button></p>}
      </>}
      {src !== 'figma' && !ext && <p className="mt-1.5 rounded-md bg-primary-soft/60 p-2 text-xs text-subtle-foreground">Live sites are read by the Reader extension in your own browser. <a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download it</a>, unzip, load it unpacked in <code>chrome://extensions</code>, then reload this page.</p>}
      {busy && progress && <p role="status" className="mt-1.5 text-xs text-subtle-foreground">{progress}</p>}
      {err && <p role="alert" className="mt-1.5 text-xs text-destructive-text">{err}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- one flow

function FlowView({ flow, onChange, pane, flash }: { flow: Flow; onChange: (f: Flow) => void; pane: string; flash: (m: string) => void }) {
  const [caps, setCaps] = useState<Map<string, Capture>>(new Map());
  const [sel, setSel] = useState<string | null>(() => { const r = readRoute(); return r?.mode === 'flows' && r.id === flow.id && flow.nodes.some((n) => n.id === r.params.screen) ? r.params.screen : null; });
  useEffect(() => { writeRoute({ mode: 'flows', id: flow.id, params: sel ? { screen: sel } : {} }); }, [sel, flow.id]);
  const copyLink = () => { const url = routeUrl({ mode: 'flows', id: flow.id, params: sel ? { screen: sel } : {} }); void navigator.clipboard?.writeText(url).then(() => flash('Link copied. It opens this flow in this browser; use Reports to share with others.'), () => flash(url)); };
  const [tab, setTab] = useState<'issues' | 'steps' | 'traffic' | 'optimised'>('issues');
  useEffect(() => {
    let stop = false;
    void Promise.all([...new Set(flow.nodes.map((n) => n.captureId).filter(Boolean) as string[])].map(async (id) => [id, await getCapture(id)] as const)).then((list) => { if (!stop) setCaps(new Map(list.filter((x) => x[1]) as [string, Capture][])); });
    return () => { stop = true; };
  }, [flow.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts = useMemo(() => flowFacts(flow, caps), [flow, caps]);
  const a = useMemo(() => analyzeFlow(flow, facts), [flow, facts]);
  const node = flow.nodes.find((n) => n.id === sel) ?? null;
  const name = (id: string) => flow.nodes.find((n) => n.id === id)?.title ?? id;
  const download = () => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([flowReportMarkdown(flow, a)], { type: 'text/markdown' })); el.download = `flow-${flow.name.replace(/[^\w]+/g, '-').toLowerCase().slice(0, 40)}.md`; el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 2000); flash('Flow report downloaded'); };
  const sel_ = 'h-8 w-full rounded-md border border-border bg-card px-1.5 text-sm';
  return (
    <div className="grid h-full min-h-0 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label="Flow diagram" className={cx('flex min-h-0 flex-col', pane === 'results' && 'max-lg:hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1.5 text-xs">
          <strong className="text-foreground">{flow.name}</strong>
          <span className="text-muted-foreground">{flow.nodes.length} screens · {flow.edges.length} connections</span>
          <Legend />
          <Btn size="xs" className="ml-auto" onClick={copyLink}>Copy link</Btn><Btn size="xs" onClick={download}>Export report</Btn>
        </div>
        <Diagram flow={flow} a={a} caps={caps} sel={sel} onSel={setSel} />
      </section>
      <aside aria-label="Flow results" className={cx('flex min-h-0 flex-col border-l border-border bg-card', pane === 'diagram' && 'max-lg:hidden')}>
        <div className="flex-none space-y-2 border-b border-border px-3 py-2 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-subtle-foreground">Start<select className={sel_} value={flow.start} onChange={(e) => onChange({ ...flow, start: e.target.value })}>{flow.nodes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
            <label className="text-xs text-subtle-foreground">Goal<select className={sel_} value={flow.goal ?? ''} onChange={(e) => onChange({ ...flow, goal: e.target.value || null })}><option value="">No goal</option>{flow.nodes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
          </div>
          {a.path ? <dl className="grid grid-cols-4 gap-1 text-center">
            {[['Steps', a.totals.steps - 1], ['Est. time', `${a.totals.seconds}s`], ['Fields', a.totals.fields], ['Decision', `${a.totals.decisions}s`]].map(([k, v]) => <div key={k} className="rounded-md bg-card-2 py-1"><dt className="text-2xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
          </dl> : flow.goal ? <p className="text-destructive-text">No route from the start to the goal.</p> : <p className="text-muted-foreground">Choose a goal to check the route.</p>}
          {a.path && <p className="text-2xs text-muted-foreground">Times are Keystroke-Level Model estimates for a practised user (clicks, typing, thinking); decision time from Hick–Hyman. Not measured; reading time not included.</p>}
          <Segmented label="Results" value={tab} onChange={(v: typeof tab) => { setTab(v); setSel(null); }} options={[{ value: 'issues', label: `Issues (${a.issues.length})` }, { value: 'steps', label: 'Steps' }, { value: 'traffic', label: 'Traffic' }, { value: 'optimised', label: 'Optimised' }]} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
          {node ? <NodeDetail node={node} flow={flow} a={a} cap={node.captureId ? caps.get(node.captureId) : undefined} onClose={() => setSel(null)} onRole={(r) => onChange({ ...flow, nodes: flow.nodes.map((n) => (n.id === node.id ? { ...n, role: r } : n)) })} name={name} />
            : tab === 'issues' ? <Issues a={a} name={name} onSel={setSel} flow={flow} flash={flash} />
            : tab === 'steps' ? <Steps a={a} onSel={setSel} />
            : tab === 'traffic' ? <FlowTraffic flow={flow} a={a} caps={caps} onChange={onChange} onSel={setSel} flash={flash} />
            : <Optimised a={a} />}
          {!node && <details className="mt-3 text-xs text-subtle-foreground"><summary className="cursor-pointer">What this flow can’t see ({flow.notes.length + 1})</summary><ul className="list-disc pl-4">{flow.notes.map((n) => <li key={n}>{n}</li>)}<li>Hover, error and loading states appear only if they were captured or drawn.</li></ul></details>}
        </div>
      </aside>
    </div>
  );
}

const Legend = () => <span className="flex flex-wrap items-center gap-x-2 text-2xs text-subtle-foreground"><span><span aria-hidden className="mr-0.5 inline-block h-2 w-4 rounded bg-primary align-middle" />route</span><span><span aria-hidden className="mr-0.5 inline-block h-2.5 w-2.5 rounded-sm border-2 border-danger-600 align-middle" />dead end</span><span><span aria-hidden className="mr-0.5 inline-block h-2.5 w-2.5 rounded-sm border-2 border-warning-500 align-middle" />pass-through</span><span><span aria-hidden className="mr-0.5 inline-block h-2.5 w-2.5 rounded-sm border-2 border-dashed border-ink-400 align-middle" />unreachable</span></span>;

/** Layered diagram: columns by distance from the start; unreachable screens last. */
function Diagram({ flow, a, caps, sel, onSel }: { flow: Flow; a: FlowAnalysis; caps: Map<string, Capture>; sel: string | null; onSel: (id: string) => void }) {
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const W = 176, TH = 120, H = TH + 46, GX = 90, GY = 34;
  const layout = useMemo(() => {
    const depth = new Map<string, number>([[flow.start, 0]]); const q = [flow.start];
    while (q.length) { const c = q.shift()!; for (const e of flow.edges) if (e.from === c && !depth.has(e.to)) { depth.set(e.to, depth.get(c)! + 1); q.push(e.to); } }
    const maxD = Math.max(0, ...depth.values());
    const cols = new Map<number, string[]>();
    for (const n of flow.nodes) { const d = depth.get(n.id) ?? maxD + 1; cols.set(d, [...(cols.get(d) ?? []), n.id]); }
    const pos = new Map<string, { x: number; y: number }>();
    for (const [d, ids] of cols) ids.forEach((id, i) => pos.set(id, { x: 24 + d * (W + GX), y: 24 + i * (H + GY) }));
    const w = 48 + (Math.max(...cols.keys()) + 1) * (W + GX) - GX, h = 48 + Math.max(...[...cols.values()].map((c) => c.length)) * (H + GY) - GY;
    return { pos, w, h };
  }, [flow, W, H]);
  const urls = useMemo(() => { const m = new Map<string, string>(); for (const n of flow.nodes) { const c = n.captureId ? caps.get(n.captureId) : undefined; const s = c?.shots.find((x) => x.device === n.device) ?? c?.shots[0]; if (s) m.set(n.id, URL.createObjectURL(s.image)); } return m; }, [flow, caps]);
  useEffect(() => () => { for (const u of urls.values()) URL.revokeObjectURL(u); }, [urls]);
  // Start zoomed to fit the width (never above 100%).
  useEffect(() => { const w = box.current?.clientWidth; if (w) setZoom(Math.max(0.3, Math.min(1, (w - 8) / layout.w))); }, [layout.w]);
  const onPath = (f: string, t: string) => !!a.path && a.path.some((x, i) => x === f && a.path![i + 1] === t);
  const edges = flow.edges.filter((e) => layout.pos.has(e.from) && layout.pos.has(e.to));
  return (
    <div className="relative min-h-0 flex-1">
      <div className="absolute bottom-3 right-5 z-10 flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5 text-xs shadow">
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.3, zoom / 1.25))} className="h-7 w-7 rounded hover:bg-hover">−</button>
        <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(Math.min(2, zoom * 1.25))} className="h-7 w-7 rounded hover:bg-hover">+</button>
        <button type="button" onClick={() => { const w = box.current?.clientWidth; if (w) setZoom(Math.max(0.3, Math.min(1, (w - 8) / layout.w))); }} className="h-7 rounded px-1.5 hover:bg-hover">Fit</button>
      </div>
      <div ref={box} className="h-full overflow-auto bg-muted/50">
        <svg role="group" aria-label={`Flow diagram with ${flow.nodes.length} screens`} width={layout.w * zoom} height={layout.h * zoom} viewBox={`0 0 ${layout.w} ${layout.h}`} className="block">
          <defs>
            <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#9ca3af" /></marker>
            <marker id="arr-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="rgb(79 70 229)" /></marker>
          </defs>
          {edges.map((e, i) => {
            const p = layout.pos.get(e.from)!, q = layout.pos.get(e.to)!, on = onPath(e.from, e.to);
            const fwd = q.x > p.x;
            const x1 = fwd ? p.x + W : p.x + W / 2, y1 = fwd ? p.y + H / 2 : p.y + H, x2 = fwd ? q.x : q.x + W / 2, y2 = fwd ? q.y + H / 2 : q.y + H;
            const d = fwd ? `M${x1},${y1} C${x1 + GX / 2},${y1} ${x2 - GX / 2},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + 40} ${x2},${y2 + 40} ${x2},${y2}`;
            return <path key={i} d={d} fill="none" stroke={on ? 'rgb(79 70 229)' : '#9ca3af'} strokeWidth={on ? 3 : 1.3} strokeDasharray={e.kind === 'overlay' ? '5 4' : undefined} markerEnd={`url(#${on ? 'arr-on' : 'arr'})`} opacity={on ? 1 : 0.7}><title>{`${e.label} (${e.kind})`}</title></path>;
          })}
          {flow.nodes.map((n) => {
            const p = layout.pos.get(n.id)!; const dead = a.deadEnds.includes(n.id), pass = a.passThrough.includes(n.id), un = a.unreachable.includes(n.id), on = a.path?.includes(n.id);
            const stroke = sel === n.id ? 'rgb(79 70 229)' : dead ? '#dc2626' : pass ? '#f59e0b' : on ? 'rgb(129 140 248)' : '#d1d5db';
            const tag = n.id === flow.start ? 'Start' : n.id === flow.goal ? 'Goal' : null;
            return (
              <g key={n.id} role="button" tabIndex={0} aria-label={`${n.title}, ${roleLabel(n.role)}${tag ? `, ${tag.toLowerCase()}` : ''}${dead ? ', dead end' : ''}${pass ? ', pass-through' : ''}${un ? ', unreachable' : ''}`} aria-pressed={sel === n.id} onClick={() => onSel(n.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSel(n.id); } }} className="cursor-pointer outline-none [&:focus-visible>rect:first-child]:stroke-accent-600" transform={`translate(${p.x},${p.y})`}>
                <rect width={W} height={H} rx="8" className="fill-surface" stroke={stroke} strokeWidth={sel === n.id || dead || pass ? 2.5 : 1.3} strokeDasharray={un ? '5 4' : undefined} />
                <clipPath id={`c-${n.id.replace(/[^\w]/g, '_')}`}><rect x="6" y="6" width={W - 12} height={TH - 6} rx="4" /></clipPath>
                {urls.get(n.id) ? <image href={urls.get(n.id)} x="6" y="6" width={W - 12} height={TH - 6} preserveAspectRatio="xMidYMin slice" clipPath={`url(#c-${n.id.replace(/[^\w]/g, '_')})`} /> : <rect x="6" y="6" width={W - 12} height={TH - 6} rx="4" fill="#f3f4f6" />}
                <text x="8" y={TH + 18} fontSize="12" fontWeight="600" className="fill-ink-900">{n.title.length > 24 ? `${n.title.slice(0, 23)}…` : n.title}</text>
                <text x="8" y={TH + 34} fontSize="10.5" className="fill-ink-500">{roleLabel(n.role)}{a.path?.includes(n.id) ? ` · step ${a.path.indexOf(n.id) + 1}` : ''}</text>
                {tag && <g transform="translate(8,10)"><rect width={tag.length * 7 + 10} height="16" rx="8" fill="rgb(79 70 229)" /><text x="5" y="12" fontSize="10.5" fontWeight="600" fill="#fff">{tag}</text></g>}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function Issues({ a, name, onSel, flow, flash }: { a: FlowAnalysis; name: (id: string) => string; onSel: (id: string) => void; flow: Flow; flash: (m: string) => void }) {
  if (!a.issues.length) return <p className="text-subtle-foreground">No flow problems found by the checks that ran.</p>;
  return (
    <ul className="space-y-2.5">{a.issues.map((i) => (
      <li key={i.id} className="rounded-md border border-border p-2">
        <h3 className="flex items-start gap-1.5 font-semibold"><span aria-hidden className={cx('mt-1 h-2.5 w-2.5 flex-none rounded-full', SEV[i.severity].dot)} /><span><span className="sr-only">{SEV[i.severity].label}: </span>{i.title}</span></h3>
        <p className="mt-0.5 text-subtle-foreground">{i.problem}</p>
        <p className="mt-0.5"><strong>Do:</strong> {i.recommendation}</p>
        <p className="mt-0.5 text-2xs text-muted-foreground">{i.measured ? 'Measured from the flow' : 'Judged'} · {i.basis}{i.source ? ` · ${i.source}` : ''}</p>
        {i.nodes.length > 0 && <p className="mt-0.5 flex flex-wrap gap-1">{[...new Set(i.nodes)].slice(0, 6).map((id) => <button key={id} type="button" onClick={() => onSel(id)} className="rounded bg-muted px-1.5 text-xs hover:bg-accent-100">{name(id)}</button>)}</p>}
        <div className="mt-1.5"><DecideButton finding={fromFlowIssue(i, flow)} flash={flash} /></div>
      </li>
    ))}</ul>
  );
}

function Steps({ a, onSel }: { a: FlowAnalysis; onSel: (id: string) => void }) {
  if (!a.path) return <p className="text-subtle-foreground">Choose a start and a goal that are connected to see the steps.</p>;
  return (
    <ol className="space-y-1.5">{a.steps.map((s, i) => (
      <li key={s.node}><button type="button" onClick={() => onSel(s.node)} className="w-full rounded-md border border-border p-2 text-left hover:border-accent-400">
        <span className="flex justify-between gap-2 font-medium"><span>{i + 1}. {s.title}</span><span className="tabular-nums">{s.seconds}s</span></span>
        <span className="block text-xs text-subtle-foreground">{roleLabel(s.role)} · {s.choices} choice{s.choices === 1 ? '' : 's'} on first screen ({s.hick}s to decide) · {s.fields} field{s.fields === 1 ? '' : 's'}{s.scroll ? ' · way on is below the first screen' : ''}</span>
        {s.onward && <span className="block text-xs text-muted-foreground">Next: “{s.onward}”</span>}
        <span className="block text-2xs text-muted-foreground">KLM: {s.ops}</span>
      </button></li>
    ))}</ol>
  );
}

function Optimised({ a }: { a: FlowAnalysis }) {
  if (!a.path) return <p className="text-subtle-foreground">Choose a connected start and goal first.</p>;
  const o = a.optimised, t = a.totals;
  const row = (k: string, x: number | string, y: number | string) => <tr className="border-t border-border"><th scope="row" className="py-1 text-left font-medium text-subtle-foreground">{k}</th><td className="text-right tabular-nums">{x}</td><td className="text-right font-semibold tabular-nums">{y}</td></tr>;
  return (
    <div className="space-y-2">
      <table className="w-full text-sm"><thead><tr><th /><th className="text-right font-medium text-subtle-foreground">Now</th><th className="text-right font-medium text-subtle-foreground">Optimised</th></tr></thead><tbody>{row('Steps', t.steps - 1, o.totals.steps - 1)}{row('Form fields', t.fields, o.totals.fields)}{row('Characters typed', t.chars, o.totals.chars)}{row('Est. time', `${t.seconds}s`, `${o.totals.seconds}s`)}</tbody></table>
      <p className="text-2xs text-muted-foreground">Prediction from the same model (KLM), not a measured result. Test the change with real people before relying on it.</p>
      {o.changes.length ? <><h3 className="font-semibold">Changes</h3><ul className="list-disc space-y-0.5 pl-4">{o.changes.map((c) => <li key={c}>{c}</li>)}</ul></> : <p>No step to skip or field to defer was found on this route.</p>}
      <h3 className="font-semibold">Optimised route</h3>
      <ol className="list-decimal space-y-0.5 pl-5">{o.steps.map((s) => <li key={s.node}>{s.title}{s.change && <span className="text-muted-foreground"> ({s.change})</span>}</li>)}</ol>
    </div>
  );
}

function NodeDetail({ node, flow, a, cap, onClose, onRole, name }: { node: FlowNode; flow: Flow; a: FlowAnalysis; cap?: Capture; onClose: () => void; onRole: (r: ScreenRole) => void; name: (id: string) => string }) {
  const outs = flow.edges.filter((e) => e.from === node.id), ins = flow.edges.filter((e) => e.to === node.id);
  const step = a.steps.find((s) => s.node === node.id);
  return (
    <div className="space-y-2">
      <button type="button" onClick={onClose} className="text-xs font-medium text-primary-text underline">← Back</button>
      <h3 className="text-base font-semibold">{node.title}</h3>
      {node.url && <p className="break-all text-xs text-muted-foreground">{node.url}</p>}
      <label className="block text-xs text-subtle-foreground">What this screen is for (correct it if the guess is wrong)<select className="mt-0.5 h-8 w-full rounded-md border border-border bg-card px-1.5 text-sm" value={node.role} onChange={(e) => onRole(e.target.value as ScreenRole)}>{(Object.keys(ROLE_LABEL) as ScreenRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
      {step && <p>Step {a.path!.indexOf(node.id) + 1}: {step.choices} choices, {step.fields} fields, about {step.seconds}s.</p>}
      <div><h4 className="text-xs font-semibold text-subtle-foreground">Leads to ({outs.length})</h4><ul className="text-xs">{outs.slice(0, 12).map((e, i) => <li key={i}>“{e.label}” → {name(e.to)}</li>)}{!outs.length && <li className="text-muted-foreground">Nothing</li>}</ul></div>
      <div><h4 className="text-xs font-semibold text-subtle-foreground">Reached from ({ins.length})</h4><ul className="text-xs">{ins.slice(0, 12).map((e, i) => <li key={i}>{name(e.from)} via “{e.label}”</li>)}{!ins.length && <li className="text-muted-foreground">Nothing</li>}</ul></div>
      {cap && <Btn size="xs" onClick={() => { requestAuditOpen(cap.id); navigate('audit'); }}>Open this screen’s audit</Btn>}
    </div>
  );
}
