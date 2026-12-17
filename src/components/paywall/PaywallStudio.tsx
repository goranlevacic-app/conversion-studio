import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { CompareView } from './CompareView';
import { VersionHistory } from './VersionHistory';
import { autoSnapshot, forgetDesign } from '../../lib/history';
import { TopBarSlot, type PaywallMode, type Slots, startAnalysis } from '../shell/Nav';
import { AuditWizard } from './AuditWizard';
import { LiveAnalysis } from './LiveAnalysis';
import { CREATE_EVENT } from './LiveChecks';
import type { PageFacts } from '../../live/facts';
const A11yAudit = lazy(() => import('./A11yAudit').then((m) => ({ default: m.A11yAudit })));
const TestLab = lazy(() => import('./TestLab').then((m) => ({ default: m.TestLab })));
const StrategyView = lazy(() => import('./StrategyView').then((m) => ({ default: m.StrategyView })));
import { usePaywalls, validatePaywall } from '../../lib/paywallStore';
import { PAYWALL_TEMPLATES } from '../../paywall/templates';
import { evaluatePaywall, band } from '../../paywall/scoring';
import { paywallFileName } from '../../paywall/naming';
import { download } from '../../lib/download';
import { PaywallPreview, DEVICE_WIDTH, type Device } from './PaywallPreview';
import { SECTIONS, SectionPanel, type SectionId } from './PaywallEditor';
import { PaywallInsights, ScoreRing, type InsightTab } from './PaywallInsights';
import { Btn, Icon, I, Menu, Modal, Segmented, cx } from '../ui';
import { ShareDialog } from '../ShareDialog';
import { makeShareLink } from '../../lib/share';
import type { Paywall } from '../../paywall/types';
import { applyRegion } from '../../paywall/regions';
import { strategyOf } from '../../paywall/strategy';

const ex = () => import('../../paywall/export');

export interface StudioHandle { setSection: (s: SectionId) => void; setInsight: (t: InsightTab) => void; openExport: () => void }

export function PaywallStudio({ flash, register, incoming, incomingFacts, incomingTab, mode: modeProp, onMode, slots }: { flash: (m: string) => void; register?: (h: StudioHandle) => void; incoming?: { design: Paywall; nonce: number } | null; incomingFacts?: { facts: PageFacts; nonce: number } | null; incomingTab?: { tabId: number; nonce: number } | null; mode?: PaywallMode; onMode?: (m: PaywallMode) => void; slots?: Slots }) {
  const st = usePaywalls();
  const p = st.active;
  const [section, setSection] = useState<SectionId>('plans');
  const [device, setDevice] = useState<Device>(p.platform === 'native-mobile' || p.platform === 'mobile-web' ? 'mobile' : 'desktop');
  const [insight, setInsight] = useState<InsightTab>('score');
  const [pane, setPane] = useState<'edit' | 'canvas' | 'insights'>('canvas');
  const [modal, setModal] = useState<null | 'export' | 'rename' | 'delete' | 'import' | 'new' | 'share' | 'audit' | 'a11y' | 'history' | 'save-version' | 'live'>(null);
  const [liveFacts, setLiveFacts] = useState<PageFacts | null>(null);
  const [annotate, setAnnotate] = useState(true);
  // Controlled by the app's main switch; falls back to local state when rendered on its own (tests).
  const [localMode, setLocalMode] = useState<PaywallMode>('edit');
  const mode = modeProp ?? localMode;
  const setMode = (m: PaywallMode) => (onMode ? onMode(m) : setLocalMode(m));
  const [region, setRegion] = useState<string>('base');
  const [importErr, setImportErr] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const e = useMemo(() => evaluatePaywall(p), [p]);
  const canvasRef = useRef<HTMLDivElement>(null);
  // Autosave a version 2 s after edits settle (the history module keeps at most one per 10 minutes).
  useEffect(() => { const t = window.setTimeout(() => autoSnapshot(p), 2000); return () => window.clearTimeout(t); }, [p]);
  // Designs created from a reopened production capture (Score tab → Open the capture).
  useEffect(() => { const h = (e: Event) => { const np = (e as CustomEvent<Paywall>).detail; if (np) createAudited(np); }; window.addEventListener(CREATE_EVENT, h); return () => window.removeEventListener(CREATE_EVENT, h); });
  /** A design rebuilt from an audit or a live analysis: into the benchmark when in Strategy, else opened in Design. */
  const createAudited = (np: Paywall) => {
    if (mode === 'strategy') {
      const id = st.addInBackground(np);
      st.updateById(p.id, (x) => ({ ...x, strategy: { ...strategyOf(x), benchmark: [...strategyOf(x).benchmark, id] } }));
      setModal(null); flash(`“${np.name}” added to the benchmark`); return;
    }
    st.importOne(np, true); setModal(null); setMode('edit'); setInsight('score'); flash(np.live ? 'Analysis created. Measurements and decisions are on the right.' : 'Audit created. Read the decisions on the right.');
  };
  /** Copies a design to use as another version, without leaving the current workspace. */
  const dupAsB = (id: string, suffix = 'B') => { const src = st.items.find((x) => x.id === id) ?? p; const nid = st.addInBackground({ ...src, name: `${src.name.replace(/ \([A-D]\)$/, '')} (${suffix})` }); flash(`Copy “${src.name} (${suffix})” created`); return nid; };
  const [scale, setScale] = useState(1);
  const innerRef = useRef<HTMLDivElement>(null);
  const [innerH, setInnerH] = useState(0);
  useEffect(() => {
    const el = innerRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setInnerH(el.offsetHeight));
    ro.observe(el); return () => ro.disconnect();
  }, [mode, device, p.id]);

  useEffect(() => { register?.({ setSection, setInsight, openExport: () => setModal('export') }); });
  useEffect(() => {
    if (!incoming) return;
    if (validatePaywall(incoming.design)) { st.importOne({ ...incoming.design, name: incoming.design.name.replace(/ \(imported\)$/, '') + ' (shared)' }); flash('Opened a copy of the shared design'); }
    else flash('That link doesn’t contain a valid paywall design');
  }, [incoming?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (incomingFacts) { setLiveFacts(incomingFacts.facts); setModal('live'); } }, [incomingFacts?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const [liveTab, setLiveTab] = useState<number | null>(null);
  useEffect(() => { if (incomingTab) { setLiveFacts(null); setLiveTab(incomingTab.tabId); setModal('live'); } }, [incomingTab?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone, preview the mobile layout at full size by default.
  useEffect(() => { setDevice(p.platform === 'native-mobile' || p.platform === 'mobile-web' || window.innerWidth < 640 ? 'mobile' : 'desktop'); }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The canvas element is re-created when you come back to Design from another workspace,
  // so re-attach on mode changes too. Ignore zero widths from detached/hidden canvases.
  useEffect(() => {
    const el = canvasRef.current; if (!el) return;
    // Never below 45%: smaller, the prototype's own controls get too small to use (WCAG 2.5.8); the preview scrolls instead.
    const fit = () => { if (el.clientWidth > 48) setScale(Math.max(0.45, Math.min(1, (el.clientWidth - 48) / DEVICE_WIDTH[device]))); };
    const ro = new ResizeObserver(fit);
    ro.observe(el); fit(); return () => ro.disconnect();
  }, [device, mode]);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Undo applies to the design, so only where the design is being edited (not in Compare or Test).
      if (mode !== 'edit' && mode !== 'strategy') return;
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? st.redo() : st.undo(); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });

  const save = async (name: string, content: string | Blob, mime: string) => flash(await download(name, content, mime));
  const b = band(e.overall, !!e.draft?.length);
  const exports = [
    { id: 'html', title: 'Interactive prototype', desc: 'One HTML file with CSS and a little JavaScript. Plan choice, billing toggle, checkout steps, validation and success all work. Open it in any browser or hand it to developers.', file: paywallFileName(p, 'html'), run: async () => save(paywallFileName(p, 'html'), (await ex()).htmlPrototype(p), 'text/html') },
    { id: 'tokens', title: 'Design tokens (DTCG)', desc: 'Colours, radii, spacing, type and motion in the W3C Design Tokens format. Import into Figma with Tokens Studio or a variables-import plugin.', file: paywallFileName(p, 'tokens.json'), run: async () => save(paywallFileName(p, 'tokens.json'), (await ex()).paywallTokens(p), 'application/json') },
    { id: 'spec', title: 'Developer & design spec', desc: 'Plans, pricing rules, copy, checkout behaviour, responsive rules and accessibility requirements.', file: paywallFileName(p, 'spec.md'), run: async () => save(paywallFileName(p, 'spec.md'), (await ex()).paywallSpec(p), 'text/markdown') },
    { id: 'report', title: 'Evaluation report (PDF)', desc: 'Scores, every decision with reasoning, trade-offs, ethics check and sources. For stakeholders.', file: paywallFileName(p, 'report.pdf'), run: async () => { const [m, r] = await Promise.all([ex(), import('../../behavior/report')]); save(paywallFileName(p, 'report.pdf'), await r.markdownToPdf(m.paywallReport(p), `Paywall evaluation: ${p.name}`), 'application/pdf'); } },
    { id: 'md', title: 'Evaluation report (Markdown)', desc: 'The same report as editable text.', file: paywallFileName(p, 'report.md'), run: async () => save(paywallFileName(p, 'report.md'), (await ex()).paywallReport(p), 'text/markdown') },
    { id: 'react', title: 'React component library (TSX)', desc: 'Typed, dependency-free components (Button with states, BillingToggle, PriceTag, PlanCard, FeatureTable, TrustRow, Paywall) with this design’s data and CSS custom properties that match the tokens. Responsive and reduced-motion aware.', file: paywallFileName(p, 'components.tsx'), run: async () => { const m = await import('../../paywall/reactExport'); save(paywallFileName(p, 'components.tsx'), m.reactLibrary(p), 'text/plain'); } },
    { id: 'figma', title: 'Figma plugin file', desc: 'Open the Conversion Studio Figma plugin and import this file: it builds editable variables, text styles, components, desktop and mobile screens, every checkout step and a clickable prototype, with each decision as a Dev Mode annotation.', file: paywallFileName(p, 'figma.json'), run: async () => { const m = await import('../../paywall/figmaExport'); save(paywallFileName(p, 'figma.json'), JSON.stringify(m.figmaExport(p), null, 2), 'application/json'); } },
    { id: 'json', title: 'Design file (JSON)', desc: 'Back up this design or open it on another device.', file: paywallFileName(p, 'paywall.json'), run: () => save(paywallFileName(p, 'paywall.json'), JSON.stringify(p, null, 2), 'application/json') },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Inside the main region, and only when the preview is on screen (otherwise it would lead nowhere). */}
      {mode === 'edit' && <a href="#preview" className="skip-link" onClick={(ev) => { ev.preventDefault(); setPane('canvas'); const el = document.getElementById('preview'); el?.focus(); el?.scrollIntoView?.({ block: 'start' }); }}>Skip to preview</a>}
      <TopBarSlot slots={slots}
        left={<>
        <Menu label={<span className="max-w-[110px] sm:max-w-[200px] truncate font-semibold">{p.name}</span>} items={[
          ...st.items.filter((x) => x.id !== p.id).map((x) => ({ label: `Open “${x.name}”`, onSelect: () => st.open(x.id) })),
          ...(st.items.length > 1 ? ['sep' as const] : []),
          { label: 'New from template…', onSelect: () => setModal('new') },
          { label: 'Audit a live page or Figma design', hint: 'Design Analysis: full audit at every screen size', onSelect: () => startAnalysis('live') },
          { label: 'Import a live page or Figma frame…', hint: 'Rebuild it here as an editable design to redesign and score', onSelect: () => { setLiveFacts(null); setModal('live'); } },
          { label: 'Audit by answering questions…', hint: 'Score a page from quick answers', onSelect: () => setModal('audit') },
          { label: 'Rename…', onSelect: () => setModal('rename') },
          { label: 'Duplicate', hint: 'Make a version to compare', onSelect: () => { st.duplicate(); flash('Duplicated'); } },
          { label: 'Save version…', hint: 'Name this state to come back to', onSelect: () => setModal('save-version') },
          { label: 'Version history…', hint: 'Autosaves and named versions', onSelect: () => setModal('history') },
          { label: 'Share link…', hint: 'Anyone with the link gets a copy', onSelect: () => setModal('share') },
          'sep',
          { label: 'Open from file…', onSelect: () => { setImportErr(''); setModal('import'); } },
          { label: 'Delete design…', danger: true, onSelect: () => setModal('delete') },
        ]} />
        <div className={cx('flex items-center gap-0.5 max-sm:hidden', mode !== 'edit' && mode !== 'strategy' && 'invisible')} aria-hidden={mode !== 'edit' && mode !== 'strategy' ? true : undefined}>
          <Btn size="sm" variant="ghost" onClick={st.undo} disabled={!st.canUndo} aria-label="Undo" title="Undo (Ctrl/⌘ Z)"><Icon d={I.undo} size={15} /></Btn>
          <Btn size="sm" variant="ghost" onClick={st.redo} disabled={!st.canRedo} aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)"><Icon d={I.redo} size={15} /></Btn>
        </div>
        </>}
        right={<>
          {/* Name is built from the visible text (plus hidden words), so speech-input users can say what they see. */}
          <button type="button" onClick={() => { setInsight('score'); setPane('insights'); }} className="flex min-h-[32px] items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-hover">
            <span className="sr-only">Score {e.overall},</span>{' '}<ScoreRing value={e.overall} size={30} decorative /><span className="text-xs font-medium text-subtle-foreground max-xl:sr-only">{b.label}</span><span className="sr-only">. Open insights</span>
          </button>
          <span className="max-sm:hidden"><Btn onClick={() => setModal('share')} title="A link that opens a copy of this design">Share design</Btn></span>
          <span data-tour="export"><Btn variant="primary" onClick={() => setModal('export')}><Icon d={I.download} size={13} /><span className="max-sm:sr-only">Export</span></Btn></span>
        </>} />
      {mode === 'edit' && <div className="flex-none border-b border-border bg-card px-3 py-1.5 lg:hidden"><Segmented label="Pane" size="xs" value={pane} onChange={setPane} options={[{ value: 'edit', label: 'Edit' }, { value: 'canvas', label: 'Preview' }, { value: 'insights', label: 'Insights' }]} /></div>}
      {mode === 'compare' && <CompareView items={st.items} initialA={p.id} onClose={() => setMode('edit')} onDuplicate={dupAsB} onEdit={(id) => { st.open(id); setMode('edit'); flash('Editing version B'); }} />}
      {mode === 'strategy' && <Suspense fallback={<div role="status" className="grid flex-1 place-items-center text-sm text-muted-foreground">Loading…</div>}><StrategyView items={st.items} active={p} updateById={st.updateById} flash={flash} onAudit={() => { setLiveFacts(null); setModal('live'); }} /></Suspense>}
      {mode === 'test' && <Suspense fallback={<div role="status" className="grid flex-1 place-items-center text-sm text-muted-foreground">Loading…</div>}><TestLab items={st.items} active={p} updateById={st.updateById} flash={flash} onDuplicate={dupAsB} /></Suspense>}
      {mode === 'edit' && <div className="grid min-h-0 flex-1 lg:grid-cols-[320px_minmax(0,1fr)_360px]">
        {/* Left: sections + properties */}
        <aside aria-label="Edit design" className={cx('min-h-0 flex-col border-r border-border bg-card', pane === 'edit' ? 'flex' : 'hidden lg:flex')}>
          <nav aria-label="Sections" data-tour="sections" className="grid grid-cols-3 gap-1 border-b border-border p-2">
            {SECTIONS.map((s) => {
              const issues = e.decisions.filter((d) => d.polarity === 'negative' && sectionOf(d.area) === s.id).length;
              return (
                <button key={s.id} type="button" aria-current={section === s.id ? 'true' : undefined} onClick={() => setSection(s.id)} title={s.hint}
                  className={cx('relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-2xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', section === s.id ? 'bg-accent-100 text-primary-text' : 'text-subtle-foreground hover:bg-hover hover:text-foreground')}>
                  <Icon d={s.icon} size={16} />{s.label.replace('Headline & copy', 'Copy').replace('Comparison table', 'Table')}
                  {issues > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-warning px-1 text-2xs font-bold text-black" aria-label={`${issues} issues`}>{issues}</span>}
                </button>
              );
            })}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3" data-tour="properties">
            <h2 className="mb-0.5 text-base font-semibold">{SECTIONS.find((s) => s.id === section)!.label}</h2>
            <p className="mb-3 text-2xs text-muted-foreground">{SECTIONS.find((s) => s.id === section)!.hint}</p>
            <SectionPanel id={section} p={p} up={st.update} />
          </div>
        </aside>

        {/* Canvas */}
        <section ref={canvasRef} id="preview" tabIndex={-1} data-tour="canvas" aria-label="Preview" className={cx('studio-canvas relative min-h-0 min-w-0 overflow-auto', pane === 'canvas' ? 'block' : 'hidden lg:block')}>
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-background/85 px-4 py-2 text-2xs text-muted-foreground backdrop-blur">
            
            {<div data-tour="device"><Segmented label="Device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'tablet', label: 'Tablet' }, { value: 'mobile', label: 'Mobile' }]} /></div>}
            {(p.regions?.length ?? 0) > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-subtle-foreground"><span aria-hidden>Region</span>
            <select aria-label="Preview region" value={p.regions!.some((r) => r.id === region) ? region : 'base'} onChange={(ev) => setRegion(ev.target.value)} className="rounded-md border border-border bg-card px-1.5 py-1 text-xs text-foreground">
              <option value="base">Base ({p.pricing.currency})</option>
              {p.regions!.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.symbol.trim()})</option>)}
            </select>
          </label>
        )}
            {<label className="flex min-h-[28px] cursor-pointer items-center gap-2 rounded-md px-1.5 text-xs text-subtle-foreground max-md:hidden hover:bg-hover"><input type="checkbox" checked={annotate} onChange={(ev) => setAnnotate(ev.target.checked)} className="h-[18px] w-[18px] accent-primary" />Show issue flags</label>}
           
            <span className="rounded-full bg-card/80 px-2 py-0.5 backdrop-blur">Interactive prototype · {device} {DEVICE_WIDTH[device]}px{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ''}</span>
            {p.activeSegment !== 'base' && <span className="rounded-full bg-accent-100 px-2 py-0.5 text-primary-text">Variation: {p.segments.find((s) => s.id === p.activeSegment)?.name}</span>}
            {log.length > 0 && <span className="ml-auto hidden truncate rounded-full bg-card/80 px-2 py-0.5 md:inline" title="Your clicks in the prototype">Last action: {log[0]}</span>}
          </div>
          <div className="flex justify-center px-6 pb-10 pt-2">
            <div style={{ width: DEVICE_WIDTH[device] * scale, height: innerH ? innerH * scale : undefined }}>
              <div ref={innerRef} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: DEVICE_WIDTH[device] }} className={cx('shadow-[0_30px_80px_-30px_rgba(0,0,0,.7)]', device === 'mobile' && 'rounded-[34px] border-[6px] border-border-strong')}>
                <PaywallPreview key={p.id} paywall={applyRegion(p, region)} device={device} annotate={annotate} onEvent={(ev) => setLog((l) => [ev, ...l].slice(0, 20))} />
              </div>
            </div>
          </div>
        </section>

        {/* Insights */}
        <aside aria-label="Insights" data-tour="insights" className={cx('min-h-0 border-l border-border bg-card', pane === 'insights' ? 'block' : 'hidden lg:block')}>
          <PaywallInsights p={p} e={e} up={st.update} flash={flash} tab={insight} setTab={setInsight} onA11y={() => setModal('a11y')} />
        </aside>
      </div>}

      {modal === 'export' && (
        <Modal title="Export" onClose={() => setModal(null)}>
          <ul className="space-y-2">
            {exports.map((x) => (
              <li key={x.id} className="flex items-start gap-3 rounded-lg border border-border p-2.5">
                <div className="flex-1"><div className="text-sm font-medium text-foreground">{x.title}</div><p className="text-xs leading-relaxed text-muted-foreground">{x.desc}</p><code className="text-2xs text-muted-foreground">{x.file}</code></div>
                <Btn size="sm" onClick={x.run}><Icon d={I.download} size={12} /> Save</Btn>
              </li>
            ))}
          </ul>
          {e.ethics.length > 0 && <p className="mt-3 rounded-md bg-danger-50 p-2 text-xs text-destructive-text border border-danger-200">This design still has {e.ethics.length} deceptive pattern{e.ethics.length > 1 ? 's' : ''}. Fix them in the Ethics tab before shipping.</p>}
        </Modal>
      )}
      {modal === 'share' && <ShareDialog title={`Share “${p.name}”`} what="this paywall design" onClose={() => setModal(null)} makeLink={() => { const { measured: _m, ...rest } = p; return makeShareLink('paywall', rest); }} />}
      {modal === 'a11y' && <Suspense fallback={null}><A11yAudit p={applyRegion(p, region)} onClose={() => setModal(null)} /></Suspense>}
      {modal === 'audit' && <AuditWizard onClose={() => setModal(null)} onCreate={createAudited} />}
      {modal === 'live' && <LiveAnalysis key={liveFacts?.capturedAt ?? (liveTab !== null ? `tab-${liveTab}` : 'new')} initialFacts={liveFacts} initialTab={liveTab} onClose={() => { setModal(null); setLiveFacts(null); setLiveTab(null); }} onManual={() => setModal('audit')} onCreate={(np) => { setLiveFacts(null); createAudited(np); }} />}
      {modal === 'new' && (
        <Modal title="Start a new design" onClose={() => setModal(null)}>
          <ul className="space-y-2">
            {PAYWALL_TEMPLATES.map((t) => (
              <li key={t.id}><button type="button" onClick={() => { st.create(t.id); setModal(null); setSection('plans'); flash(`Created “${t.name}”`); }} className="w-full rounded-lg border border-border p-2.5 text-left hover:border-accent-400 hover:bg-primary-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="text-sm font-medium text-foreground">{t.name}</div><div className="text-xs text-muted-foreground">{t.description}</div>
              </button></li>
            ))}
          </ul>
          <button type="button" onClick={() => { setLiveFacts(null); setModal('live'); }} className="mt-2 w-full rounded-lg border border-dashed border-border-strong p-2.5 text-left hover:border-accent-400"><div className="text-sm font-medium text-foreground">Import a live design</div><div className="text-xs text-muted-foreground">Rebuild an existing page (link), Figma frame or HTML here as an editable design. For a full audit, use Design Analysis in the sidebar.</div></button>
          <p className="mt-3 text-2xs text-muted-foreground">Templates include placeholder testimonials and numbers. They’re flagged until you replace them with real ones.</p>
        </Modal>
      )}
      {modal === 'rename' && (
        <Modal title="Rename design" onClose={() => setModal(null)} footer={<Btn variant="primary" onClick={() => setModal(null)}>Done</Btn>}>
          <label className="block text-xs">Name<input autoFocus className="mt-1 w-full rounded border border-border bg-card px-2 py-1.5" defaultValue={p.name} onBlur={(ev) => ev.target.value.trim() && st.update((x) => ({ ...x, name: ev.target.value.trim() }))} /></label>
        </Modal>
      )}
      {(modal === 'history' || modal === 'save-version') && (
        <VersionHistory p={p} focusSave={modal === 'save-version'} flash={flash} onClose={() => setModal(null)}
          onRestore={(s) => { st.update(() => ({ ...s.design, id: p.id })); flash(`Restored “${s.label}” (undo available)`); }}
          onRestoreCopy={(s) => { st.importOne({ ...s.design, name: `${s.design.name} (${new Date(s.at).toLocaleDateString()})` }, true); setModal(null); flash('Opened the version as a new design'); }} />
      )}
      {modal === 'delete' && (
        <Modal title={`Delete “${p.name}”?`} onClose={() => setModal(null)} footer={<><Btn onClick={() => setModal(null)}>Cancel</Btn><Btn variant="danger" onClick={() => { forgetDesign(p.id); st.remove(); setModal(null); flash('Design deleted'); }}>Delete</Btn></>}>
          This removes the design from this browser. Export the design file first if you want a backup.
        </Modal>
      )}
      {modal === 'import' && (
        <Modal title="Open design file" onClose={() => setModal(null)}>
          <input type="file" accept=".json,application/json" className="block text-xs" onChange={(ev) => { const f = ev.target.files?.[0]; if (!f) return; f.text().then((txt) => { try { const d = JSON.parse(txt); if (validatePaywall(d)) { st.importOne(d); setModal(null); flash('Design opened'); } else setImportErr('This isn’t a paywall design file.'); } catch { setImportErr('Invalid JSON.'); } }); }} />
          {importErr && <p className="mt-2 text-xs text-destructive-text" role="alert">{importErr}</p>}
        </Modal>
      )}
    </div>
  );
}

function sectionOf(area: string): SectionId {
  return ({ Plans: 'plans', Pricing: 'pricing', Copy: 'copy', Trust: 'trust', CTA: 'copy', Checkout: 'checkout', Style: 'style', Audience: 'audience' } as Record<string, SectionId>)[area] ?? 'basics';
}
