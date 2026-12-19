// Design analysis (Design Intelligence): the predicted visual hierarchy of a captured page or Figma frame,
// drawn on the page itself, with the factors behind every element, your intended order against the
// prediction, and the design quality scores in the brief's twelve categories.
import { ReviewSwitch } from '../audit/ReviewSwitch';
import { takeIntelOpen } from '../../audit/pages';
import { readRoute } from '../../lib/route';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readIndex, loadCaptures, isActive } from '../../audit/pages';
import { inProject, useActiveProject } from '../../project/store';
import { auditPage } from '../../audit/engine';
import type { Capture } from '../../live/capture';
import { analyseHierarchy, compareIntended, FACTOR_LABEL, MODEL, type Factors, type HElement, type Hierarchy } from '../../intel/hierarchy';
import { designQuality, QUALITY, type Quality } from '../../intel/quality';
import { analyseComposition, LIMITS, type Composition } from '../../intel/composition';
import { devicesOf, renderableOf } from '../../intel/source';
import { cache, compCache, typeCache, colourCache, componentCache, analyseRest } from './cache';
import { TypographyView, ColourView } from './TypeColourViews';
import { ComponentsView } from './ComponentsView';
import { DecisionsView } from './DecisionsView';
import { RealClicks, useClickCheck } from './RealClicks';
import { loadDoc } from '../../canvas/model';
import { navigate, startAnalysis, type Slots } from '../shell/Nav';
import { Badge, Btn, EmptyState, PageHeader, PageTabs, cx, scoreFillCls } from '../ui';
import { SizeSwitch } from '../audit/SizeSwitch';

type Tab = 'hierarchy' | 'composition' | 'typography' | 'colour' | 'components' | 'decisions' | 'quality';
type Show = { tiers: boolean; order: boolean; heat: boolean; flags: boolean; clicks: boolean };
const TIER = { 1: { name: 'Primary', colour: '#e11d48' }, 2: { name: 'Secondary', colour: '#d97706' }, 3: { name: 'Tertiary', colour: '#94a3b8' } } as const;
const KIND: Record<HElement['kind'], string> = { heading: 'Heading', text: 'Text', cta: 'Action', link: 'Link', input: 'Field', image: 'Image', media: 'Media', icon: 'Icon' };
const INTENDED_KEY = (cap: string, dev: string) => `conversion-studio/intel/intended/v1/${cap}:${dev}`;
const readIntended = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 20) : []; } catch { return []; } };
const writeIntended = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };

export function IntelWorkspace({ flash: _flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const pages = useMemo(() => readIndex().filter((p) => inProject(p, project.id) && !p.variant && isActive(p)), [project.id]);
  const [pageId, setPageId] = useState(() => { const want = takeIntelOpen() ?? (readRoute()?.mode === 'intel' ? readRoute()?.id : null); return want && pages.some((p) => p.captureId === want) ? want : pages[0]?.captureId ?? ''; });
  const [cap, setCap] = useState<Capture | null>(null);
  const [device, setDevice] = useState('');
  const [tab, setTab] = useState<Tab>('hierarchy');
  useEffect(() => { let stop = false; setCap(null); if (!pageId) return; void loadCaptures([pageId]).then(([c]) => { if (stop || !c) return; setCap(c); const ds = devicesOf(c); setDevice((d) => (ds.some((x) => x.id === d) ? d : [...ds].reverse().find((x) => x.own)?.id ?? ds[ds.length - 1]?.id ?? '')); }); return () => { stop = true; }; }, [pageId]);

  if (!pages.length) return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader eyebrow="Design Intelligence" title="Design analysis" description="How a design guides attention and how it scores, from a captured page or a Figma frame." />
      <EmptyState title="Analyse a page first" body="Capture a live page (with the Reader extension) or bring in a Figma frame; it then appears here." actions={<><Btn variant="primary" onClick={() => startAnalysis('live')}>Analyze a page</Btn><Btn onClick={() => startAnalysis('figma')}>From Figma</Btn></>} />
    </div>
  );
  const devices = cap ? devicesOf(cap) : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 border-b border-border bg-card px-3 py-1"><ReviewSwitch value="design" captureId={pageId || null} /></div>
      <PageHeader eyebrow="Design Intelligence" title="Design analysis" description="Hierarchy, composition, type, colour and components, measured and drawn on the page, and each element judged in its context. Predictions come from measured properties, not eye tracking."
        actions={<>
          <label className="flex items-center gap-1.5 text-sm text-subtle-foreground">Page <select aria-label="Page" value={pageId} onChange={(e) => setPageId(e.target.value)} className="h-8 max-w-[min(260px,60vw)] rounded-md border border-border bg-card px-2 text-sm text-foreground">{pages.map((p) => <option key={p.captureId} value={p.captureId}>{p.title || p.url}</option>)}</select></label>
        </>}>
        {cap && devices.length > 1 && <div className="mb-2"><SizeSwitch label={cap.mode === 'figma' ? 'Frame' : 'Size'} shots={cap.shots.filter((x) => devices.some((d) => d.id === x.device))} value={device} onChange={setDevice} note={(x) => (devices.find((d) => d.id === x.device)?.own ? undefined : 'analysed on the widest copy of the page')} /></div>}
        <PageTabs label="Analysis" value={tab} onChange={setTab} options={[{ value: 'hierarchy', label: 'Visual hierarchy' }, { value: 'composition', label: 'Composition' }, { value: 'typography', label: 'Typography' }, { value: 'colour', label: 'Colour' }, { value: 'components', label: 'Components' }, { value: 'decisions', label: 'Element intent' }, { value: 'quality', label: 'Design quality' }]} />
      </PageHeader>
      {!cap ? <p role="status" className="p-6 text-sm text-muted-foreground">Loading the page…</p>
        : tab === 'hierarchy' ? <HierarchyView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : tab === 'composition' ? <CompositionView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : tab === 'typography' ? <TypographyView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : tab === 'colour' ? <ColourView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : tab === 'components' ? <ComponentsView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : tab === 'decisions' ? <DecisionsView key={`${cap.id}:${device}`} cap={cap} device={device} />
        : <QualityView key={`${cap.id}:${device}`} cap={cap} device={device} />}
    </div>
  );
}

// ---------------------------------------------------------------- the hierarchy view

function HierarchyView({ cap, device }: { cap: Capture; device: string }) {
  const src = useMemo(() => renderableOf(cap, device), [cap, device]);
  const frame = useRef<HTMLIFrameElement>(null), box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<Hierarchy | null>(() => cache.get(`${cap.id}:${device}`) ?? null);
  const [err, setErr] = useState('');
  const [fit, setFit] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const [show, setShow] = useState<Show>({ tiers: true, order: true, heat: false, flags: true, clicks: false });
  const ikey = INTENDED_KEY(cap.id, device);
  const [intended, setIntendedState] = useState<string[]>(() => readIntended(ikey));
  const [marking, setMarking] = useState(false);
  const setIntended = (v: string[]) => { setIntendedState(v); writeIntended(ikey, v); };
  const marked = useRef({ marking, intended }); marked.current = { marking, intended };
  const real = useClickCheck(cap, src?.width ?? 1440, h, () => frame.current?.contentDocument);

  useEffect(() => { const el = box.current; if (!el || !src) return; const m = () => setFit(Math.min(1, (el.clientWidth - 24) / src.width)); m(); const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect(); }, [src]);
  const onLoad = useCallback(() => {
    const d = frame.current?.contentDocument, w = frame.current?.contentWindow; if (!d || !w) return;
    // Wait for fonts and images, then analyse.
    void Promise.race([(d as Document & { fonts?: FontFaceSet }).fonts?.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      try { const r = analyseHierarchy(d, w); cache.set(`${cap.id}:${device}`, r); analyseRest(`${cap.id}:${device}`, d, w, r); setH(r); setErr(''); } catch (e) { setErr((e as Error).message); }
    });
    d.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const t = (e.target as Element).closest?.('[data-cs-id]'); if (!t) return;
      let id: string | null = t.getAttribute('data-cs-id');
      const known = new Set((cache.get(`${cap.id}:${device}`)?.elements ?? []).map((x) => x.el));
      for (let x: Element | null = t; x && id && !known.has(id); x = x.parentElement) id = x.parentElement?.getAttribute('data-cs-id') ?? null;
      if (!id) return;
      const m = marked.current;
      if (m.marking) { if (!m.intended.includes(id)) setIntended([...m.intended, id]); }
      else setSel(id);
    }, true);
  }, [cap.id, device]); // eslint-disable-line react-hooks/exhaustive-deps

  // The overlay lives inside the page copy, so it scrolls with it.
  useEffect(() => {
    const d = frame.current?.contentDocument; if (!d?.body || !h) return;
    d.getElementById('cs-intel')?.remove();
    const layer = d.createElement('div'); layer.id = 'cs-intel';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483647';
    const flagged = new Set(h.flags.flatMap((f) => f.els));
    const add = (css: string, text?: string) => { const x = d.createElement('div'); x.style.cssText = css; if (text) x.textContent = text; layer.appendChild(x); return x; };
    if (show.heat) for (const e of h.elements.slice(0, 60)) { const r = Math.max(e.box.w, e.box.h) * 0.7 + 30, a = (e.prominence / 100) ** 2; add(`position:absolute;left:${e.box.x + e.box.w / 2 - r}px;top:${e.box.y + e.box.h / 2 - r}px;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:radial-gradient(circle,rgba(239,68,68,${0.55 * a}) 0%,rgba(250,204,21,${0.35 * a}) 45%,rgba(250,204,21,0) 70%);mix-blend-mode:multiply`); }
    for (const e of h.elements) {
      const on = e.el === sel, inIntended = intended.indexOf(e.el);
      if (!on && !(show.tiers && e.tier < 3) && !(show.order && e.order) && !(show.flags && flagged.has(e.el)) && inIntended < 0) continue;
      const c = TIER[e.tier].colour;
      const b = add(`position:absolute;left:${e.box.x}px;top:${e.box.y}px;width:${e.box.w}px;height:${e.box.h}px;box-sizing:border-box;border:${on ? 3 : e.tier === 1 ? 2.5 : 1.5}px ${show.flags && flagged.has(e.el) ? 'dashed' : 'solid'} ${on ? '#2563eb' : show.tiers || show.flags ? c : 'transparent'}`);
      if (show.order && e.order) { const t = d.createElement('span'); t.textContent = String(e.order); t.style.cssText = `position:absolute;left:-11px;top:-11px;min-width:22px;height:22px;padding:0 4px;box-sizing:border-box;border-radius:11px;background:${c};color:#fff;font:700 12px/22px system-ui,sans-serif;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.35)`; b.appendChild(t); }
      if (inIntended >= 0) { const t = d.createElement('span'); t.textContent = `#${inIntended + 1}`; t.style.cssText = 'position:absolute;right:-6px;top:-11px;height:22px;padding:0 6px;border-radius:11px;background:#2563eb;color:#fff;font:700 12px/22px system-ui,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.35)'; b.appendChild(t); }
    }
    // Real clicks: a green disc per clicked element, sized by its share of clicks.
    if (show.clicks && real.check) {
      const byEl = new Map(h.elements.map((e) => [e.el, e]));
      for (const g of real.check.groups) for (const id of g.els) {
        const e = byEl.get(id); if (!e || !g.clicks) continue;
        const r = 14 + Math.sqrt(g.share) * 46;
        const x = add(`position:absolute;left:${e.box.x + e.box.w / 2 - r}px;top:${e.box.y + e.box.h / 2 - r}px;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:rgba(22,163,74,.28);border:2px solid rgba(21,128,61,.85);box-sizing:border-box;display:grid;place-items:center;font:700 12px/1 system-ui,sans-serif;color:#14532d`, `${Math.round(g.share * 100)}%`);
        x.setAttribute('data-cs-click', g.label);
      }
    }
    add(`position:absolute;left:0;top:${h.viewport.h}px;width:${h.page.w}px;border-top:2px dashed rgba(37,99,235,.7)`);
    d.body.appendChild(layer);
  }, [h, show, sel, intended, real.check]);

  if (!src) return <EmptyState title="No copy of this page to analyse" body="Visual hierarchy is measured on the page itself. Captures made with Reader extension 2.8 keep a copy at every width; open the page in Page audits and take one from the canvas, or capture it again." actions={<Btn onClick={() => navigate('audit')}>Open Page audits</Btn>} />;
  const selEl = h?.elements.find((e) => e.el === sel) ?? null;
  const cmp = h && intended.length ? compareIntended(h, intended) : null;
  const byTier = (t: 1 | 2 | 3) => h?.elements.filter((e) => e.tier === t) ?? [];
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[260px_minmax(0,1fr)_320px]">
      <aside aria-label="Hierarchy" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <section>
          <h3 className="mb-1 font-semibold">Show on the page</h3>
          {([['tiers', 'Tiers (primary, secondary)'], ['order', 'Predicted order of attention'], ['heat', 'Predicted attention heat map'], ['flags', 'Problems (dashed)'], ...(real.check ? [['clicks', 'Real clicks (green)']] : [])] as [keyof Show, string][]).map(([k, l]) => <label key={k} className="flex min-h-7 items-center gap-2"><input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} className="accent-primary" />{l}</label>)}
          <p className="mt-1 text-xs text-muted-foreground">The dashed blue line is the end of the first screen.</p>
        </section>
        {h && ([1, 2, 3] as const).map((t) => (
          <section key={t}>
            <h3 className="mb-1 flex items-center gap-1.5 font-semibold"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: TIER[t].colour }} />{TIER[t].name} <span className="font-normal text-muted-foreground">{byTier(t).length}</span></h3>
            <ul className="space-y-px">{byTier(t).slice(0, t === 3 ? 12 : 20).map((e) => <li key={e.el}><button type="button" onClick={() => setSel(e.el)} className={cx('flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-left hover:bg-hover', sel === e.el && 'bg-primary-soft')}><span className="w-7 flex-none tabular-nums text-muted-foreground">{e.prominence}</span><span className="truncate">{e.label}</span><span className="ml-auto flex-none text-2xs text-muted-foreground">{KIND[e.kind]}</span></button></li>)}</ul>
            {t === 3 && byTier(3).length > 12 && <p className="px-1 text-2xs text-muted-foreground">{byTier(3).length - 12} more</p>}
          </section>
        ))}
      </aside>
      <div ref={box} className="relative min-h-[420px] overflow-auto bg-muted p-3">
        <div style={{ width: src.width * fit, height: src.height * fit }} className="mx-auto">
          <iframe ref={frame} title={`Page copy for analysis, ${src.label}`} srcDoc={src.html} sandbox="allow-same-origin" onLoad={onLoad}
            className="origin-top-left bg-white shadow-frame" style={{ width: src.width, height: src.height, border: 0, transform: `scale(${fit})` }} />
        </div>
        {!h && !err && <p role="status" className="absolute left-4 top-4 rounded bg-card px-2 py-1 text-xs shadow">Measuring the page…</p>}
        {err && <p role="alert" className="absolute left-4 top-4 rounded bg-danger-50 px-2 py-1 text-xs text-destructive-text border border-danger-200">The analysis failed on this page: {err}</p>}
      </div>
      <aside aria-label="Design intelligence" className="min-h-0 space-y-4 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        <p className="rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200"><strong>Predicted, not observed.</strong> Prominence combines measured size, type weight, contrast, colour, space around and position (model v{MODEL.version}). Confirm with people: a five-second test or a first-click test.</p>
        {selEl ? <ElementPanel e={selEl} onClose={() => setSel(null)} /> : <p className="text-muted-foreground">Click an element on the page, or in the lists, to see why it ranks where it does.</p>}
        {h && (
          <section>
            <h3 className="mb-1 font-semibold">Where the hierarchy works against the page <span className="font-normal text-muted-foreground">{h.flags.length}</span></h3>
            {!h.flags.length ? <p className="text-success-text">No problems found by the {h.passed.length} hierarchy checks.</p> : (
              <ul className="space-y-2">{h.flags.map((f) => (
                <li key={f.id} className="rounded-md border border-border p-2">
                  <p className="font-medium"><Badge tone={f.severity === 'major' ? 'bad' : 'warn'}>{f.severity === 'major' ? 'Major' : 'Minor'}</Badge> {f.title}</p>
                  <dl className="mt-1 space-y-1 text-xs">
                    <div><dt className="inline font-medium">Evidence (measured inputs): </dt><dd className="inline">{f.evidence}</dd></div>
                    <div><dt className="inline font-medium">Why it matters: </dt><dd className="inline">{f.why}</dd></div>
                    <div><dt className="inline font-medium">Suggested change: </dt><dd className="inline">{f.fix}</dd></div>
                    <div><dt className="inline font-medium">Alternatives: </dt><dd className="inline">{f.alternatives.join('; ')}.</dd></div>
                    <div><dt className="inline font-medium">Validate with: </dt><dd className="inline">a first-click or five-second test with 5–8 people.</dd></div>
                  </dl>
                  <button type="button" className="mt-1 text-xs font-medium text-primary-text underline" onClick={() => setSel(f.els[0])}>Show on the page</button>
                </li>))}</ul>
            )}
          </section>
        )}
        {h && <RealClicks cap={cap} path={real.path} device={real.device} data={real.data} check={real.check} targets={real.targets} onShow={setSel} />}
        {h && (
          <section>
            <h3 className="mb-1 font-semibold">Your intended order</h3>
            <p className="mb-1.5 text-subtle-foreground">Click the elements on the page in the order people should notice them; the prediction is compared with it.</p>
            <div className="flex flex-wrap gap-1.5">
              <Btn size="xs" variant={marking ? 'primary' : 'default'} onClick={() => setMarking(!marking)}>{marking ? 'Done marking' : intended.length ? 'Add more' : 'Mark the intended order'}</Btn>
              {intended.length > 0 && <Btn size="xs" variant="ghost" onClick={() => setIntended([])}>Clear</Btn>}
            </div>
            {marking && <p role="status" className="mt-1 text-primary-text">Marking: click elements on the page, most important first.</p>}
            {cmp && cmp.rows.length > 0 && (
              <>
                <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Element</th><th className="font-medium">Intended</th><th className="font-medium">Predicted</th></tr></thead>
                  <tbody>{cmp.rows.map((r) => <tr key={r.el} className="border-t border-border"><td className="max-w-[150px] truncate py-0.5"><button type="button" onClick={() => setSel(r.el)} className="hover:underline">{r.label}</button></td><td className="tabular-nums">{r.intended}</td><td className={cx('tabular-nums', Math.abs(r.diff) >= 2 && 'font-semibold text-destructive-text')}>{r.predicted}{r.diff ? ` (${r.diff > 0 ? '+' : ''}${r.diff})` : ''}</td></tr>)}</tbody></table>
                <p className="mt-1 text-subtle-foreground">{cmp.rho === null ? 'Mark at least three elements for an agreement score.' : <>Agreement (Spearman’s ρ): <strong>{cmp.rho}</strong> {cmp.rho >= 0.8 ? '— the design leads people the way you intend, as predicted.' : cmp.rho >= 0.4 ? '— partly; the rows in red are predicted out of place.' : '— the prediction differs from your intention; start with the rows in red.'}</>}</p>
              </>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}

function ElementPanel({ e, onClose }: { e: HElement; onClose: () => void }) {
  const W = MODEL.weights;
  return (
    <section aria-label="Selected element">
      <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{e.label}</h3><button type="button" aria-label="Close" onClick={onClose} className="text-muted-foreground hover:text-foreground">×</button></div>
      <p className="text-subtle-foreground">{KIND[e.kind]} · <span style={{ color: TIER[e.tier].colour }} className="font-medium">{TIER[e.tier].name}</span> · prominence {e.prominence}{e.order ? ` · ${e.order}${['st', 'nd', 'rd'][e.order - 1] ?? 'th'} in the predicted order` : ''}{e.aboveFold ? '' : ' · below the first screen'}</p>
      <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Factor</th><th className="font-medium">Weight</th><th className="w-[40%] font-medium">Value</th></tr></thead>
        <tbody>{(Object.keys(W) as (keyof Factors)[]).map((k) => <tr key={k} className="border-t border-border"><td className="py-0.5">{FACTOR_LABEL[k]}</td><td className="tabular-nums text-muted-foreground">{Math.round(W[k] * 100)}%</td><td><span className="flex items-center gap-1.5"><span className="h-1.5 rounded bg-accent-500" style={{ width: `${Math.max(2, e.factors[k] * 70)}px` }} aria-hidden /><span className="tabular-nums">{e.factors[k].toFixed(2)}</span></span></td></tr>)}</tbody></table>
      <p className="mt-1 text-xs text-muted-foreground">Measured: {[e.measured.fontSize ? `${Math.round(e.measured.fontSize)}px` : null, e.measured.fontWeight ? `weight ${e.measured.fontWeight}` : null, e.measured.contrast ? `contrast ${e.measured.contrast}:1${e.kind === 'cta' ? (e.measured.filled ? ' (fill)' : ' (label)') : ''}` : null, `${Math.round(e.box.w)}×${Math.round(e.box.h)}px`, `${e.measured.gap}px to the nearest element`].filter(Boolean).join(' · ')}.</p>
    </section>
  );
}

// ---------------------------------------------------------------- the quality view

function QualityView({ cap, device }: { cap: Capture; device: string }) {
  const [h, setH] = useState<Hierarchy | null | undefined>(() => cache.get(`${cap.id}:${device}`));
  const audit = useMemo(() => auditPage(cap), [cap]);
  // Without a hierarchy for this width yet, measure it in a hidden copy.
  useEffect(() => {
    if (h !== undefined) return;
    const src = renderableOf(cap, device); if (!src) { setH(null); return; }
    let stop = false;
    void import('../../figma/validate').then(({ inFrame }) => inFrame(src.html, src.width, src.height, (d, w) => { const hh = analyseHierarchy(d, w); analyseRest(`${cap.id}:${device}`, d, w, hh); return hh; })).then((hh) => { if (stop) return; cache.set(`${cap.id}:${device}`, hh); setH(hh); }).catch(() => { if (!stop) setH(null); });
    return () => { stop = true; };
  }, [cap, device, h]);
  const comp = h ? compCache.get(`${cap.id}:${device}`) ?? null : null;
  const typ = h ? typeCache.get(`${cap.id}:${device}`) ?? null : null, col = h ? colourCache.get(`${cap.id}:${device}`) ?? null : null, cmp = h ? componentCache.get(`${cap.id}:${device}`) ?? null : null;
  const q = useMemo(() => designQuality(audit, h ?? null, comp, typ, col, cmp), [audit, h, comp, typ, col, cmp]);
  // After canvas edits: the latest measured iteration, scored the same way (without its hierarchy, which needs that copy rendered).
  const [after, setAfter] = useState<{ label: string; at: string; q: Quality } | null>(null);
  useEffect(() => {
    const it = loadDoc(cap.mode === 'figma' ? `${cap.id}:${device}` : cap.id).iterations?.slice(-1)[0]; if (!it) { setAfter(null); return; }
    let stop = false; void loadCaptures([it.captureId]).then(([v]) => { if (!stop && v) setAfter({ label: it.label, at: it.at, q: designQuality(auditPage(v), null) }); });
    return () => { stop = true; };
  }, [cap, device]);
  const base = after ? designQuality(audit, null) : null;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-[980px] space-y-4 text-sm">
        <p className="text-subtle-foreground"><strong className="text-2xl tabular-nums text-foreground">{q.overall ?? '–'}</strong> <span className="text-muted-foreground">/ 100 design quality, the mean of the {q.evaluated} categories with enough checks (at least two). {h === undefined ? 'Measuring the visual hierarchy, composition, typography, colour and components…' : h ? `Includes the predicted visual hierarchy${[comp && 'composition', typ && 'typography', col && 'colour', cmp && 'component'].filter(Boolean).length ? ` and the ${[comp && 'composition', typ && 'typography', col && 'colour', cmp && 'component'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')} analys${[comp, typ, col, cmp].filter(Boolean).length > 1 ? 'es' : 'is'}` : ''}.` : 'The design analyses couldn’t be measured (no copy of the page).'}</span></p>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Category</th><th className="font-medium">Score</th><th className="font-medium">Confidence</th><th className="font-medium">Checks</th>{after && <th className="font-medium">After edits</th>}</tr></thead>
          <tbody>{q.scores.map((s) => {
            const def = QUALITY.find((d) => d.id === s.id)!; const a = after?.q.scores.find((x) => x.id === s.id); const b0 = base?.scores.find((x) => x.id === s.id);
            const delta = a?.score !== null && a?.score !== undefined && b0?.score !== null && b0?.score !== undefined ? a.score - b0.score : null;
            return (
              <tr key={s.id} className="border-b border-border align-top">
                <td className="py-1.5 pr-2"><button type="button" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)} className="text-left font-medium hover:underline">{s.label}</button>
                  {open === s.id && <div className="mt-1 space-y-1 text-xs font-normal text-subtle-foreground"><p><strong>Criteria:</strong> {def.criteria}</p><p><strong>Not covered:</strong> {def.notCovered}</p>
                    {s.contributions.length ? <ul className="list-disc pl-5">{s.contributions.slice(0, 12).map((c, i) => <li key={`${c.rule}${i}`}>{c.status === 'found' ? <span className="text-destructive-text">Found</span> : <span className="text-success-text">Passed</span>}: {c.title}{c.rule.startsWith('hi-') ? ' (predicted hierarchy)' : /^(co|tp|cl|cp)-/.test(c.rule) ? ` (${c.rule.startsWith('co-') ? 'composition' : c.rule.startsWith('tp-') ? 'typography' : c.rule.startsWith('cp-') ? 'components' : 'colour'}, ${c.measured ? 'measured' : 'judged'})` : c.measured ? ' (measured)' : ' (judged)'}{c.penalty ? ` · −${c.penalty}` : ''}</li>)}</ul> : null}</div>}
                </td>
                <td className="tabular-nums">{s.score === null ? <span className="text-muted-foreground" title={s.reason}>Not evaluated</span> : <span className="flex items-center gap-2"><span aria-hidden className={cx('h-1.5 rounded-full', scoreFillCls(s.score))} style={{ width: `${s.score * 0.8}px` }} />{s.score}</span>}</td>
                <td className="text-subtle-foreground">{s.confidence ?? '–'}</td>
                <td className="tabular-nums text-subtle-foreground">{s.found} found · {s.passed} passed</td>
                {after && <td className="tabular-nums">{a?.score ?? '–'}{delta ? <span className={delta > 0 ? 'text-success-text' : 'text-destructive-text'}> ({delta > 0 ? '+' : ''}{delta})</span> : null}</td>}
              </tr>
            );
          })}</tbody>
        </table>
        {after && <p className="text-xs text-muted-foreground">“After edits” is the last measured iteration from the canvas ({after.label}, {new Date(after.at).toLocaleString()}): your edits applied to the live page and audited again. Both columns there leave out the predicted hierarchy so they compare like with like.</p>}
        <p className="text-xs text-muted-foreground">Scored like the audit’s dimensions: each finding takes points by severity (critical 30, major 15, minor 6; half in a category where it counts second). </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the composition view

type CShow = { grid: boolean; align: boolean; rhythm: boolean; sections: boolean; balance: boolean; grouping: boolean };
function CompositionView({ cap, device }: { cap: Capture; device: string }) {
  const src = useMemo(() => renderableOf(cap, device), [cap, device]);
  const frame = useRef<HTMLIFrameElement>(null), box = useRef<HTMLDivElement>(null);
  const [c, setC] = useState<Composition | null>(() => compCache.get(`${cap.id}:${device}`) ?? null);
  const [err, setErr] = useState('');
  const [fit, setFit] = useState(1);
  const [show, setShow] = useState<CShow>({ grid: true, align: true, rhythm: false, sections: true, balance: false, grouping: true });
  const [focus, setFocus] = useState<string[]>([]);
  useEffect(() => { const el = box.current; if (!el || !src) return; const m = () => setFit(Math.min(1, (el.clientWidth - 24) / src.width)); m(); const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect(); }, [src]);
  const onLoad = useCallback(() => {
    const d = frame.current?.contentDocument, w = frame.current?.contentWindow; if (!d || !w) return;
    d.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
    void Promise.race([(d as Document & { fonts?: FontFaceSet }).fonts?.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      try { const hh = cache.get(`${cap.id}:${device}`) ?? analyseHierarchy(d, w); cache.set(`${cap.id}:${device}`, hh); const r = analyseComposition(d, w, hh); compCache.set(`${cap.id}:${device}`, r); setC(r); setErr(''); } catch (e) { setErr((e as Error).message); }
    });
  }, [cap.id, device]);
  useEffect(() => {
    const d = frame.current?.contentDocument; if (!d?.body || !c) return;
    d.getElementById('cs-intel')?.remove();
    const layer = d.createElement('div'); layer.id = 'cs-intel';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483647';
    const add = (css: string, text?: string) => { const x = d.createElement('div'); x.style.cssText = 'position:absolute;box-sizing:border-box;' + css; if (text) x.textContent = text; layer.appendChild(x); return x; };
    const boxOf = (id: string) => { const el = d.querySelector(`[data-cs-id="${id}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + d.defaultView!.scrollX, y: r.top + d.defaultView!.scrollY, w: r.width, h: r.height }; };
    const tag = (b: { x: number; y: number }, text: string, bg: string) => add(`left:${b.x}px;top:${Math.max(0, b.y - 18)}px;background:${bg};color:#fff;font:600 11px/16px system-ui,sans-serif;padding:0 5px;border-radius:3px;white-space:nowrap`, text);
    if (show.balance) {
      const cw = c.viewport.w / c.balance.cols, ch = c.viewport.h / c.balance.rows;
      c.balance.cells.forEach((row, ri) => row.forEach((v, ci) => { if (v > 0.02) add(`left:${ci * cw}px;top:${ri * ch}px;width:${cw}px;height:${ch}px;background:rgba(124,58,237,${0.45 * v})`); }));
      add(`left:${c.container.left + (c.container.right - c.container.left) / 2}px;top:0;width:0;height:${c.viewport.h}px;border-left:1px dashed rgba(124,58,237,.6)`);
      add(`left:${c.balance.cx - 12}px;top:${c.balance.cy - 12}px;width:24px;height:24px;border:3px solid #7c3aed;border-radius:50%;background:rgba(255,255,255,.6)`);
    }
    if (show.grid && c.grid) {
      const g = c.grid, cw = (g.width - (g.columns - 1) * g.gutter) / g.columns;
      for (let k = 0; k < g.columns; k++) add(`left:${g.left + k * (cw + g.gutter)}px;top:0;width:${cw}px;height:${c.page.h}px;background:rgba(244,63,94,.06);border-left:1px solid rgba(244,63,94,.3);border-right:1px solid rgba(244,63,94,.3)`);
    }
    if (show.sections) for (const sct of c.sections) {
      add(`left:${sct.box.x + 1}px;top:${sct.box.y + 1}px;width:${sct.box.w - 2}px;height:${sct.box.h - 2}px;border:2px dashed rgba(37,99,235,.55)`);
      if (sct.padTop !== null && sct.padTop > 0) add(`left:${sct.box.x + 8}px;top:${sct.box.y}px;width:${sct.box.w - 16}px;height:${sct.padTop}px;background:repeating-linear-gradient(45deg,rgba(37,99,235,.08) 0 6px,transparent 6px 12px)`);
      tag({ x: sct.box.x + 6, y: sct.box.y + 20 }, `${sct.label.slice(0, 28)} · ${sct.padTop ?? '–'}/${sct.padBottom ?? '–'}px · ${Math.round(sct.coverage * 100)}% filled`, '#2563eb');
    }
    if (show.rhythm) for (const g of c.gaps) { if (g.px < 2) continue; add(`left:${g.x - 3}px;top:${g.y}px;width:4px;height:${g.px}px;background:${g.onScale ? 'rgba(16,185,129,.85)' : 'rgba(239,68,68,.9)'}`); if (!g.onScale) tag({ x: g.x + 3, y: g.y + g.px / 2 + 8 }, `${g.px}px`, '#dc2626'); }
    if (show.align) for (const m of c.nearMisses) { const b = boxOf(m.el); if (!b) continue; add(`left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;border:2px solid #ef4444`); add(`left:${m.line}px;top:${b.y - 16}px;width:1px;height:${b.h + 32}px;background:#ef4444`); tag(b, `${Math.abs(m.off)}px off`, '#dc2626'); }
    if (show.grouping) for (const p of c.proximity) { const b = boxOf(p.heading); if (!b) continue; add(`left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;border:2px solid #d97706`); tag(b, `${p.above}px above · ${p.below}px below`, '#b45309'); }
    for (const id of focus) { const b = boxOf(id); if (b) add(`left:${b.x - 3}px;top:${b.y - 3}px;width:${b.w + 6}px;height:${b.h + 6}px;border:3px solid #2563eb;border-radius:4px`); }
    add(`left:0;top:${c.viewport.h}px;width:${c.page.w}px;border-top:2px dashed rgba(37,99,235,.7)`);
    d.body.appendChild(layer);
    if (focus[0]) { const b = boxOf(focus[0]); if (b) d.defaultView!.scrollTo({ top: Math.max(0, b.y - 120), behavior: 'smooth' }); }
  }, [c, show, focus]);
  if (!src) return <EmptyState title="No copy of this page to analyse" body="Composition is measured on the page itself. Captures made with Reader extension 2.8 keep a copy at every width; open the page in Page audits and take one from the canvas, or capture it again." actions={<Btn onClick={() => navigate('audit')}>Open Page audits</Btn>} />;
  const maxGap = Math.max(1, ...(c?.rhythm.values.map((v) => v.count) ?? [1]));
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[280px_minmax(0,1fr)_320px]">
      <aside aria-label="Composition" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <section>
          <h3 className="mb-1 font-semibold">Show on the page</h3>
          {([['grid', 'Column grid'], ['align', 'Edges that almost line up'], ['sections', 'Sections and their spacing'], ['grouping', 'Headings away from their content'], ['rhythm', 'Vertical spacing (red: off the scale)'], ['balance', 'Visual weight, first screen']] as [keyof CShow, string][]).map(([k, l]) => <label key={k} className="flex min-h-7 items-center gap-2"><input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} className="accent-primary" />{l}</label>)}
        </section>
        {c && (
          <>
            <section aria-label="Grid">
              <h3 className="mb-0.5 font-semibold">Grid <span className="font-normal text-muted-foreground">measured</span></h3>
              {c.grid ? <p>{c.grid.columns} columns, {c.grid.gutter}px gutters, across {Math.round(c.grid.width)}px from x={Math.round(c.grid.left)}. It places <strong>{Math.round(c.grid.explained * 100)}%</strong> of {c.grid.checked} layout block edges.</p> : <p className="text-muted-foreground">Too few layout blocks to fit a grid.</p>}
              <p className="text-subtle-foreground">{c.lines.length} shared alignment lines; {c.nearMisses.length} near miss{c.nearMisses.length === 1 ? '' : 'es'} (1–{LIMITS.nearMax}px off).</p>
            </section>
            <section aria-label="Spacing rhythm">
              <h3 className="mb-0.5 font-semibold">Vertical rhythm <span className="font-normal text-muted-foreground">measured</span></h3>
              <p>{Math.round(c.rhythm.onScale * 100)}% of gaps are multiples of <strong>{c.rhythm.base}px</strong>; {c.rhythm.distinct} different values.</p>
              <div className="mt-1 flex h-16 items-end gap-px" aria-hidden>{c.rhythm.values.slice(0, 40).map((v) => <span key={v.px} title={`${v.px}px × ${v.count}`} className={cx('w-1.5 rounded-t', v.px % c.rhythm.base <= 1 || c.rhythm.base - (v.px % c.rhythm.base) <= 1 ? 'bg-emerald-500' : 'bg-destructive')} style={{ height: `${Math.max(4, (v.count / maxGap) * 100)}%` }} />)}</div>
              <p className="text-2xs text-muted-foreground">Gap sizes, smallest first; height = how often. Green: on the {c.rhythm.base}px scale.</p>
            </section>
            <section aria-label="Balance and density">
              <h3 className="mb-0.5 font-semibold">Balance and density <span className="font-normal text-muted-foreground">measured, judged against limits</span></h3>
              <p>First screen: {Math.round(c.balance.leftShare * 100)}% of visual weight in the left half; centre {Math.round(Math.abs(c.balance.offsetX) * 100)}% {c.balance.offsetX < 0 ? 'left' : 'right'} of the middle. {Math.round(c.balance.aboveFoldShare * 100)}% of the page’s visual weight is in the first screen. Content covers {Math.round(c.density.firstScreen * 100)}% of it.</p>
            </section>
            <section aria-label="Sections">
              <h3 className="mb-0.5 font-semibold">Sections <span className="font-normal text-muted-foreground">{c.sections.length}</span></h3>
              {c.sections.length ? <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Section</th><th className="font-medium">Space top/bottom</th><th className="font-medium">Filled</th></tr></thead><tbody>{c.sections.map((x) => <tr key={x.el} className="border-t border-border"><td className="max-w-[120px] truncate py-0.5"><button type="button" className="hover:underline" onClick={() => setFocus([x.el])}>{x.label}</button></td><td className="tabular-nums">{x.padTop ?? '–'} / {x.padBottom ?? '–'}px</td><td className="tabular-nums">{Math.round(x.coverage * 100)}%</td></tr>)}</tbody></table> : <p className="text-muted-foreground">No full-width sections found.</p>}
            </section>
          </>
        )}
      </aside>
      <div ref={box} className="relative min-h-[420px] overflow-auto bg-muted p-3">
        <div style={{ width: src.width * fit, height: src.height * fit }} className="mx-auto">
          <iframe ref={frame} title={`Page copy for composition, ${src.label}`} srcDoc={src.html} sandbox="allow-same-origin" onLoad={onLoad}
            className="origin-top-left bg-white shadow-frame" style={{ width: src.width, height: src.height, border: 0, transform: `scale(${fit})` }} />
        </div>
        {!c && !err && <p role="status" className="absolute left-4 top-4 rounded bg-card px-2 py-1 text-xs shadow">Measuring the layout…</p>}
        {err && <p role="alert" className="absolute left-4 top-4 rounded bg-danger-50 px-2 py-1 text-xs text-destructive-text border border-danger-200">The analysis failed on this page: {err}</p>}
      </div>
      <aside aria-label="Composition findings" className="min-h-0 space-y-3 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        <p className="rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">Positions, gaps, alignment and coverage are <strong>measured</strong> on the page. Whether a lopsided or crowded screen is a problem is <strong>judged</strong> against stated limits; each finding says which.</p>
        {c && (!c.flags.length ? <p className="text-success-text">No composition problems found by the {c.passed.length} checks.</p> : (
          <ul className="space-y-2">{c.flags.map((f) => (
            <li key={f.id} className="rounded-md border border-border p-2">
              <p className="font-medium"><Badge tone={f.severity === 'major' ? 'bad' : 'warn'}>{f.severity === 'major' ? 'Major' : 'Minor'}</Badge> <Badge tone="neutral">{f.measured ? 'Measured' : 'Judged'}</Badge> {f.title}</p>
              <dl className="mt-1 space-y-1 text-xs">
                <div><dt className="inline font-medium">Evidence: </dt><dd className="inline">{f.evidence}</dd></div>
                <div><dt className="inline font-medium">Why it matters: </dt><dd className="inline">{f.why}</dd></div>
                <div><dt className="inline font-medium">Suggested change: </dt><dd className="inline">{f.fix}</dd></div>
                <div><dt className="inline font-medium">Alternatives: </dt><dd className="inline">{f.alternatives.join('; ')}.</dd></div>
                <div><dt className="inline font-medium">Validate with: </dt><dd className="inline">{f.validate}</dd></div>
              </dl>
              {f.els.length > 0 && <button type="button" className="mt-1 text-xs font-medium text-primary-text underline" onClick={() => setFocus(f.els.slice(0, 12))}>Show on the page</button>}
            </li>))}</ul>
        ))}
      </aside>
    </div>
  );
}
