// Conversion Studio shell: one top bar with the main workspace switch (desktop) or a bottom tab bar
// (phones), a slot where the active workspace puts its own controls, onboarding, help and settings.
import { UsageSettings } from './components/shell/UsageConsent';
import { track } from './lib/usage';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { readShareFromLocation, clearShareFromLocation, type SharePayload } from './lib/share';
import type { Paywall } from './paywall/types';
import { PaywallStudio, type StudioHandle } from './components/paywall/PaywallStudio';
// Loaded on demand: they pull in the behaviour lab, charts and exercises.
const CtaStudio = lazy(() => import('./CtaStudio').then((m) => ({ default: m.CtaStudio })));
const LearnHub = lazy(() => import('./components/LearnHub').then((m) => ({ default: m.LearnHub })));
const FlowsWorkspace = lazy(() => import('./components/flows/FlowsWorkspace').then((m) => ({ default: m.FlowsWorkspace })));
const IntelWorkspace = lazy(() => import('./components/intel/IntelWorkspace').then((m) => ({ default: m.IntelWorkspace })));
const SystemWorkspace = lazy(() => import('./components/system/SystemWorkspace').then((m) => ({ default: m.SystemWorkspace })));
const CompareWorkspace = lazy(() => import('./components/compare/CompareWorkspace').then((m) => ({ default: m.CompareWorkspace })));
const ProveWorkspace = lazy(() => import('./components/prove/ProveWorkspace').then((m) => ({ default: m.ProveWorkspace })));
const LibraryWorkspace = lazy(() => import('./components/library/LibraryWorkspace').then((m) => ({ default: m.LibraryWorkspace })));
const ReportsWorkspace = lazy(() => import('./components/reports/ReportsWorkspace').then((m) => ({ default: m.ReportsWorkspace })));
const AssistantPanel = lazy(() => import('./components/ai/AssistantPanel').then((m) => ({ default: m.AssistantPanel })));
const DecisionsWorkspace = lazy(() => import('./components/decisions/DecisionsWorkspace').then((m) => ({ default: m.DecisionsWorkspace })));
const Overview = lazy(() => import('./components/overview/Overview').then((m) => ({ default: m.Overview })));
const AuditWorkspace = lazy(() => import('./components/audit/AuditWorkspace').then((m) => ({ default: m.AuditWorkspace })));
const CloudPanel = lazy(() => import('./components/cloud/CloudPanel').then((m) => ({ default: m.CloudPanel })));
import type { CloudTab } from './components/cloud/CloudPanel';
const AutoSync = lazy(() => import('./components/SyncPanel').then((m) => ({ default: m.AutoSync })));
import { Welcome } from './components/onboarding/Welcome';
import { PUBLIC_URL } from './lib/share';
import { Checklist } from './components/onboarding/Checklist';
import { writeOnboarding, type Path } from './onboarding/checklist';
import { Tour, type TourStep } from './components/onboarding/Tour';
import { Btn, Modal, Icon, Segmented, buttonCls, cx, Notices, notify } from './components/ui';
import { useCloud } from './cloud/session';
import { OPEN_CTA_EVENT } from './audit/studioLink';
import { syncOf } from './cloud/sync';
import { persist } from './lib/persist';
import { DataBackup, SaveFailedBanner } from './components/DataBackup';
import { Sidebar, NavDrawer, LOGO, PaywallSwitch, ANALYZE_EVENT, MODES, NAV_EVENT, type AnalysisKind, readMode, toPaywallMode, fromPaywallMode, type Mode, type Slots } from './components/shell/Nav';
import { useActiveProject } from './project/store';
import type { LearnTab } from './components/LearnHub';
import { applyExclusions } from './accuracy/labels';

// Rules measured below the accuracy bar stay out of scores from the first audit on.
applyExclusions();
import { cloudConfig } from './cloud/config';
import { startCloud, startAutoSync } from './cloud/session';
import { useTheme, useDensity, type ThemePref, type Density } from './lib/theme';
import { readConfig as readSyncConfig } from './lib/sync';
import { decodeFacts, readFactsFromHash, type PageFacts } from './live/facts';
import { readRoute, writeRoute, onRouteChange } from './lib/route';
import { installFigmaBridge, FIGMA_IMPORT_HASH, FIGMA_IMPORT_EVENT, offerFigma, IMAGE_ONLY } from './live/figmaImport';

// Frames sent from the Figma plugin can arrive as soon as the page loads.
installFigmaBridge();

const VIEW_KEY = 'conversion-studio/view/v1';
const ONBOARD_KEY = 'conversion-studio/onboarded/v1';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { persist(k, v); };

/** Moves keyboard focus to a landmark; falls back to the main region if the target isn't on screen. */
function skipTo(id: string) {
  const el = document.getElementById(id);
  const target = el && el.offsetParent !== null ? el : document.getElementById('main');
  target?.focus();
  target?.scrollIntoView?.({ block: 'start' });
}

const IconBtn = ({ label, d, onClick, className }: { label: string; d: string; onClick: () => void; className?: string }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className={cx('grid h-8 w-8 flex-none place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}><Icon d={d} size={17} /></button>
);

export default function App() {
  // The address says which workspace (and object) is open: #/audit/<id>, #/flows/<id>, #/system… (lib/route.ts)
  // First run (no view saved yet, nothing onboarded): start on the Overview, behind the first question.
  const [mode, setModeState] = useState<Mode>(() => { const r = readRoute(); return r && MODES.some((m) => m.id === r.mode) ? (r.mode as Mode) : !read(VIEW_KEY) && !read(ONBOARD_KEY) && !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) ? 'home' : readMode(read(VIEW_KEY)); });
  const setMode = (m: Mode) => { setModeState(m); write(VIEW_KEY, m); };
  const firstRoute = useRef(true);
  useEffect(() => {
    const r = readRoute();
    // #/sample is a link to act on (below), not a view: leave it for the check that opens the sample project.
    if (window.location.hash === '#/sample') return;
    if (r?.mode !== mode) writeRoute({ mode, params: {} }, !firstRoute.current);
    firstRoute.current = false;
  }, [mode]);
  // Team sharing: connects when a cloud is configured (also completes a sign-in link) and syncs in the background.
  useEffect(() => { if (cloudConfig()) { void startCloud(); startAutoSync(); } }, []);
  // Continuous audit: due monitors run while the app is open; regressions are announced.
  useEffect(() => {
    // Loaded later so the audit engine stays out of the first download; only starts if this browser runs monitors.
    const t = setTimeout(() => { if (localStorage.getItem('conversion-studio/monitors/v1')?.length) void import('./monitor/scheduler').then((m) => m.startMonitorScheduler()); }, 3000);
    const on = (e: Event) => flash((e as CustomEvent<string>).detail); window.addEventListener('cs:monitor-alert', on);
    return () => { clearTimeout(t); window.removeEventListener('cs:monitor-alert', on); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onRouteChange((r) => { if (r && MODES.some((m) => m.id === r.mode)) setMode(r.mode as Mode); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Design System and Reports start over with the new project's pages when the project changes.
  const activeProj = useActiveProject(); const projectId = activeProj.id, projectName = activeProj.name;
  // Re-read when the cloud state changes, so the top bar says Shared once the project is.
  useCloud(); const sharedNow = !!syncOf(projectId);
  const [ask, setAsk] = useState(false);
  useEffect(() => { const on = () => setAsk(true); window.addEventListener('cs:ask', on); return () => window.removeEventListener('cs:ask', on); }, []);
  const [learnTab, setLearnTab] = useState<LearnTab>('library');
  const [welcome, setWelcome] = useState(() => !read(ONBOARD_KEY) && !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)));
  const [tour, setTour] = useState(false);
  const [help, setHelp] = useState(false);
  // Design analysis entry points (sidebar, phone top bar, or startAnalysis() from anywhere): one click opens the Audit ready to start.
  const [analysis, setAnalysis] = useState<{ kind: AnalysisKind; nonce: number; tabId?: number } | null>(null);
  const analyze = (kind: AnalysisKind, tabId?: number) => { track('analysis_started', { kind }); setWelcome(false); setMode('audit'); setAnalysis({ kind, nonce: Date.now(), tabId }); };
  useEffect(() => {
    const on = (e: Event) => { const k = (e as CustomEvent<{ kind?: AnalysisKind }>).detail?.kind; if (k === 'live' || k === 'figma') analyze(k); };
    window.addEventListener(ANALYZE_EVENT, on); return () => window.removeEventListener(ANALYZE_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [settings, setSettings] = useState(false);
  const [cloud, setCloud] = useState<CloudTab | null>(null);
  useEffect(() => { const on = (e: Event) => setCloud(((e as CustomEvent).detail as CloudTab) ?? 'team'); window.addEventListener('cs:open-share', on); return () => window.removeEventListener('cs:open-share', on); }, []);
  const [drawer, setDrawer] = useState(false);
  const [theme, setTheme] = useTheme();
  const [density, setDensity] = useDensity();
  const [syncOn] = useState(() => !!readSyncConfig()?.gistId);
  const studio = useRef<StudioHandle | null>(null);
  const flash = (m: string) => notify(m);
  // Top-bar slots that workspaces portal their own controls into.
  const [slotL, setSlotL] = useState<HTMLDivElement | null>(null);
  const [slotR, setSlotR] = useState<HTMLDivElement | null>(null);
  const slots: Slots = { left: slotL, right: slotR };

  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent).detail as { mode: Mode; learnTab?: LearnTab }; if (d.learnTab) setLearnTab(d.learnTab); setMode(d.mode); };
    window.addEventListener(NAV_EVENT, on); return () => window.removeEventListener(NAV_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Shared links: #share=… holds a compressed design. Ask before adding it.
  const [shared, setShared] = useState<SharePayload | null>(null);
  const [incomingPaywall, setIncomingPaywall] = useState<{ design: Paywall; nonce: number } | null>(null);
  const [incomingCta, setIncomingCta] = useState<{ design: unknown; nonce: number } | null>(null);
  // A finding about the main button opens it in CTA Studio (audit → studio).
  useEffect(() => { const on = (e: Event) => { setMode('buttons'); setIncomingCta({ design: (e as CustomEvent).detail, nonce: Date.now() }); }; window.addEventListener(OPEN_CTA_EVENT, on); return () => window.removeEventListener(OPEN_CTA_EVENT, on); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Page data from the bookmarklet: #analyze=… (untrusted; validated in decodeFacts).
  const [incomingFacts, setIncomingFacts] = useState<{ facts: PageFacts; nonce: number } | null>(null);
  const [incomingTab] = useState<{ tabId: number; nonce: number } | null>(null);
  useEffect(() => {
    const check = () => {
      // Opened by the Figma plugin: frames arrive by postMessage (see figmaImport.ts).
      if (window.location.hash.startsWith(FIGMA_IMPORT_HASH)) { history.replaceState(null, '', window.location.pathname + window.location.search); setWelcome(false); setMode('audit'); return; }
      // The sample project (#/sample, from the landing page or Overview): opened in its own project.
      if (window.location.hash === '#/sample') {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        if (!read(ONBOARD_KEY)) { write(ONBOARD_KEY, 'sample'); writeOnboarding({ path: 'sample', started: true, dismissed: false }); }
        setWelcome(false);
        void import('./sample/sample').then(({ openSampleProject }) => openSampleProject(flash)).then(() => { track('sample_opened'); setMode('home'); flash('Opened the sample project (a fictional company)'); }, (e) => flash((e as Error).message));
        return;
      }
      // From the Reader extension's toolbar button: a tab to capture (the app asks before capturing).
      const tab = /capture-tab=(\d{1,10})/.exec(window.location.hash);
      if (tab) { history.replaceState(null, '', window.location.pathname + window.location.search); analyze('live', Number(tab[1])); return; }
      const raw = readFactsFromHash(window.location.hash); if (!raw) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      decodeFacts(raw).then((facts) => { setWelcome(false); setMode('design'); setIncomingFacts({ facts, nonce: Date.now() }); }, (e) => flash(`Couldn’t read the page data: ${(e as Error).message}`));
    };
    check(); window.addEventListener('hashchange', check); return () => window.removeEventListener('hashchange', check);
  }, []);
  useEffect(() => {
    const on = () => { setWelcome(false); setMode('audit'); };
    window.addEventListener(FIGMA_IMPORT_EVENT, on); return () => window.removeEventListener(FIGMA_IMPORT_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Paste from Figma anywhere: a copied Figma selection is decoded and offered for import. Plain pastes
  // into text fields are left alone; a pasted picture outside a field gets an explanation.
  useEffect(() => {
    const on = (e: ClipboardEvent) => {
      const html = e.clipboardData?.getData('text/html') ?? '';
      const editable = (e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]');
      if (html.includes('(figma)') && html.includes('(/figma)')) {
        e.preventDefault();
        flash('Reading the Figma selection…');
        void import('./live/figmaPaste').then((m) => m.pasteToExport(html, { onProgress: flash })).then(({ export: ex }) => offerFigma(ex), (err) => flash((err as Error).message));
      } else if (!editable && !html && Array.from(e.clipboardData?.items ?? []).some((i) => i.type.startsWith('image/'))) {
        flash(IMAGE_ONLY);
      }
    };
    window.addEventListener('paste', on); return () => window.removeEventListener('paste', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const check = () => { if (/share=/.test(window.location.hash)) readShareFromLocation().then((p) => { if (p) { setShared(p); setWelcome(false); } else { flash('This share link is damaged or incomplete'); clearShareFromLocation(); } }); };
    check(); window.addEventListener('hashchange', check); return () => window.removeEventListener('hashchange', check);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openShared = () => {
    if (!shared) return;
    if (shared.k === 'paywall') { setMode('design'); setIncomingPaywall({ design: shared.d as Paywall, nonce: Date.now() }); }
    else { setMode('buttons'); setIncomingCta({ design: shared.d, nonce: Date.now() }); }
    setShared(null); clearShareFromLocation();
  };

  const steps: TourStep[] = [
    { anchor: 'modes', title: 'One switch for everything', body: 'The project at the top of the sidebar keeps one product’s work together. Start a design analysis below it: a live website or a Figma design. Audit and Flows check live pages, Figma frames and journeys. Paywall & Checkout has its own Design, Strategy, Compare and Test views. CTA Studio is for single buttons, Decisions ranks every finding and tracks what you decided and tested, Design System and Reports gather results across pages, and Learn explains the principles. On a phone the workspaces sit at the bottom and the two analysis buttons in the top bar.', before: () => setMode('design') },
    { anchor: 'sections', title: 'Edit one thing at a time', body: 'Pick a section: plans, pricing, copy, trust, checkout, style or audience. A number shows how many issues each section has.' },
    { anchor: 'canvas', title: 'A working prototype', body: 'Click plans, switch billing, go through checkout. Dashed amber tags mark things to fix or fill in, such as placeholder reviews or fake timers.' },
    { anchor: 'device', title: 'Check every screen size', body: 'Switch between desktop, tablet and mobile right above the prototype. Mobile checks are part of the score.' },
    { anchor: 'insights', title: 'Every decision explained', body: 'The score shows your weakest areas first. Open any decision to see why it matters, what to change, the trade-offs, the evidence and its sources. Apply fixes in one click.', before: () => studio.current?.setInsight('score') },
    { anchor: 'insights', title: 'Ethics and psychology', body: 'The Ethics tab checks for deceptive patterns. Psychology lets you explore what-ifs (fewer plans, a trial, a guarantee) with transparent heuristic formulas.', before: () => studio.current?.setInsight('ethics') },
    { anchor: 'export', title: 'Share and ship', body: 'Share sends a link that opens a copy of your design. Export gives you an HTML prototype, React components, design tokens, a Figma plugin file, a developer spec or a PDF report. Version history is in the design menu.', before: () => studio.current?.setInsight('score') },
  ];

  // The first question's answer opens the shortest path; the checklist follows progress from there.
  const onWelcome = (path: Path) => {
    write(ONBOARD_KEY, path); setWelcome(false);
    writeOnboarding({ path, started: true, dismissed: false });
    if (path === 'sample') { window.location.hash = '#/sample'; return; }
    analyze(path === 'figma' ? 'figma' : 'live');
  };
  const onWelcomeClose = () => { if (!read(ONBOARD_KEY)) write(ONBOARD_KEY, 'browse'); writeOnboarding({ started: true, dismissed: false }); setWelcome(false); setMode('home'); };

  const pm = toPaywallMode(mode);
  // Leaving the Audit clears which analysis entry point is highlighted.
  const prevMode = useRef(mode);
  useEffect(() => { if (prevMode.current === 'audit' && mode !== 'audit') setAnalysis(null); prevMode.current = mode; }, [mode]);
  const label = pm ? 'Paywall & Checkout' : MODES.find((m) => m.id === mode)!.label;

  return (
    <div className="flex h-[100dvh] flex-col bg-background font-sans text-foreground">
      <a href="#main" onClick={(e) => { e.preventDefault(); skipTo('main'); }} className="skip-link">Skip to content</a>

      <div className="flex min-h-0 flex-1">
      <Sidebar checklist={(docked) => !welcome && !shared ? <Checklist docked={docked} onMode={setMode} onAnalyze={analyze} /> : null} mode={mode} onMode={setMode} analysis={analysis?.kind ?? null} onAnalyze={analyze} flash={flash} onHelp={() => setHelp(true)} onSettings={() => setSettings(true)} />
      <NavDrawer open={drawer} onClose={() => setDrawer(false)} mode={mode} onMode={setMode} analysis={analysis?.kind ?? null} onAnalyze={analyze} flash={flash} onHelp={() => setHelp(true)} onSettings={() => setSettings(true)} />
      <div className="flex min-w-0 flex-1 flex-col">
      {/* Top bar: (phones: menu) · where you are · the workspace's own controls · Ask. Navigation is the sidebar or the drawer. */}
      <header className="flex h-14 flex-none items-center gap-2 border-b border-border bg-card px-2 sm:px-4 lg:px-6">
        <IconBtn label="Open menu" d="M4 7h16M4 12h16M4 17h16" onClick={() => setDrawer(true)} className="lg:hidden" />
        <span className="lg:hidden">{LOGO}</span>
        <h1 className="flex min-w-0 shrink items-center gap-1.5 text-base font-semibold tracking-tight text-foreground max-sm:max-w-[38vw]">
          <span className="hidden truncate font-medium text-muted-foreground xl:inline" aria-hidden>{projectName}</span>
          <span className="hidden text-ink-300 xl:inline" aria-hidden>/</span>
          <span className="truncate">{label}</span>
        </h1>
        {/* The workspace’s own controls: they give way (clip) before anything overlaps on narrow screens. */}
        <div ref={setSlotL} data-slot="left" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden pl-1" />
        <div ref={setSlotR} className="flex flex-none items-center gap-2" />
        {/* Share is one click from every workspace: team sharing, device sync and report links, compared in one place. */}
        <button type="button" onClick={() => setCloud('team')} className={buttonCls('outline', 'md', 'flex-none')} title={sharedNow ? 'Shared with your team: people, sync, report links' : 'Share this project, sync your devices or publish a report link'}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" /></svg>
          <span className="max-sm:sr-only">{sharedNow ? 'Shared' : 'Share'}</span>
        </button>
        <button type="button" onClick={() => setAsk(true)} className={buttonCls('outline', 'md', 'flex-none')} title="Ask a question about this project, answered from its own evidence">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /><path d="M9 10h6M9 13.5h4" /></svg>
          <span className="hidden sm:inline">Ask</span><span className="sr-only sm:hidden">Ask the project</span>
        </button>
      </header>
      <main id="main" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col focus:outline-none">
        <PaywallSwitch mode={mode} onMode={setMode} />
        {pm && <PaywallStudio flash={flash} incoming={incomingPaywall} incomingFacts={incomingFacts} incomingTab={incomingTab} register={(h) => { studio.current = h; }} mode={pm} onMode={(m) => setMode(fromPaywallMode(m))} slots={slots} />}
        <Suspense fallback={<div role="status" className="grid flex-1 place-items-center text-sm text-muted-foreground">Loading…</div>}>
          {mode === 'home' && <Overview key={projectId} onMode={setMode} onAnalyze={analyze} />}
          {mode === 'audit' && <AuditWorkspace flash={flash} slots={slots} intent={analysis} />}
          {mode === 'library' && <LibraryWorkspace key={projectId} onAnalyze={analyze} />}
          {mode === 'benchmark' && <CompareWorkspace key={projectId} onAnalyze={analyze} />}
          {mode === 'prove' && <ProveWorkspace key={projectId} flash={flash} />}
          {mode === 'flows' && <FlowsWorkspace flash={flash} slots={slots} />}
          {mode === 'decisions' && <DecisionsWorkspace flash={flash} slots={slots} />}
          {mode === 'intel' && <IntelWorkspace key={projectId} flash={flash} slots={slots} />}
          {mode === 'system' && <SystemWorkspace key={projectId} flash={flash} slots={slots} />}
          {mode === 'reports' && <ReportsWorkspace key={projectId} flash={flash} slots={slots} />}
          {mode === 'buttons' && <CtaStudio flash={flash} incoming={incomingCta} slots={slots} />}
          {mode === 'learn' && <LearnHub tab={learnTab} onTab={setLearnTab} onOpenStudio={() => { setMode('design'); window.setTimeout(() => studio.current?.setInsight('psychology'), 50); }} />}
        </Suspense>
      </main>
      </div>
      </div>


      <Notices />

      <SaveFailedBanner flash={flash} onHelp={() => setSettings(true)} />
      {ask && <Suspense fallback={null}><AssistantPanel onClose={() => setAsk(false)} /></Suspense>}
      {syncOn && <Suspense fallback={null}><AutoSync flash={flash} /></Suspense>}
      {welcome && <Welcome onDone={onWelcome} onClose={onWelcomeClose} />}
      {!welcome && !shared && <div className="lg:hidden"><Checklist onMode={setMode} onAnalyze={analyze} /></div>}
      {shared && (
        <Modal title="Open a shared design?" onClose={() => { setShared(null); clearShareFromLocation(); }} footer={<><button type="button" className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-hover" onClick={() => { setShared(null); clearShareFromLocation(); }}>Not now</button><button type="button" autoFocus className="h-8 rounded-md bg-primary px-3 text-xs font-semibold text-white hover:bg-primary/90" onClick={openShared}>Open a copy</button></>}>
          <p className="text-sm leading-relaxed">Someone shared {shared.k === 'paywall' ? 'a paywall design' : 'a button (CTA) project'} with you: <strong>{String((shared.d as { name?: unknown })?.name ?? 'Untitled')}</strong>. A copy will be added to the designs saved in this browser. Nothing of yours is changed or sent anywhere.</p>
        </Modal>
      )}
      {tour && <Tour steps={steps} onClose={() => setTour(false)} />}
      {help && (
        <Modal title="Help" onClose={() => setHelp(false)}>
          <div className="space-y-3 text-sm leading-relaxed">
            <p>The sidebar follows the work: <strong>Audit</strong> what exists (pages, Figma designs, the design system, user flows), <strong>Build</strong> new paywalls, checkouts and buttons, then <strong>Decide</strong> what to change (ranked findings, decisions, experiments, reports).</p>
            <p><strong>Analyze a page</strong> and <strong>Figma</strong> sit at the top of the sidebar (on a phone, the globe and grid icons in the top bar). One click opens the Audit ready to start: the address field for a live page, or the Figma import for frames sent from the plugin.</p>
            <p><strong>Design · Strategy · Compare · Test</strong> work on your paywall and checkout designs: <em>Design</em> to edit and score, <em>Strategy</em> for personas, copy, pricing economics, funnel, upsells and competitor benchmarks, <em>Compare</em> to see two versions side by side, <em>Test</em> to run sessions with real people on 2–4 versions (with hypotheses, click maps and drop-off) and add live results.</p>
            <p><strong>CTA Studio</strong>: design and test individual buttons (calls to action), step by step or in the full workspace.</p>
            <p><strong>Learn</strong> (next to Help): the principles behind buying decisions, their limits, hands-on exercises, and how well the app’s predictions held up.</p>
            <p className="rounded-md bg-muted p-2 text-xs">Scores are design assessments based on WCAG 2.2, platform guidelines and published research. They are not measured conversion rates. Only tests with real people show real impact.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="h-8 rounded-md bg-primary px-3 text-xs font-semibold text-white hover:bg-primary/90" onClick={() => { setHelp(false); writeOnboarding({ started: true, dismissed: false }); }}>Show the getting-started checklist</button>
              <button type="button" className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-hover" onClick={() => { setHelp(false); setWelcome(true); }}>What do you want to check first?</button>
              <button type="button" className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-hover" onClick={() => { setHelp(false); setMode('design'); window.setTimeout(() => setTour(true), 60); }}>Tour of the Paywall studio</button>
            </div>
            <p className="text-xs text-muted-foreground">Shortcuts in Design and Strategy: Ctrl/⌘ Z undo · Ctrl/⌘ Shift Z redo. Backups, sync and theme are under Settings.</p>
            <p className="text-xs text-muted-foreground"><a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}?about`} target="_blank" rel="noreferrer">What is Conversion Studio?</a> The page to share with a colleague who hasn’t seen it: what it does, pictures, a sample report and the privacy promise.</p>
            <p className="text-xs text-muted-foreground">Source code and the Figma plugin: <a className="font-medium text-primary-text underline" href="https://github.com/goranlevacic-app/conversion-studio" target="_blank" rel="noreferrer">github.com/goranlevacic-app/conversion-studio</a> (plugin in <a className="font-medium text-primary-text underline" href="https://github.com/goranlevacic-app/conversion-studio/tree/main/figma-plugin" target="_blank" rel="noreferrer">figma-plugin/</a>).</p>
          </div>
        </Modal>
      )}
      {cloud && <Modal size="xl" title={`Share and sync · ${projectName}`} onClose={() => setCloud(null)}><Suspense fallback={<p role="status" className="text-xs text-muted-foreground">Loading…</p>}><CloudPanel flash={flash} initial={cloud} /></Suspense></Modal>}
      {settings && (
        <Modal title="Settings" onClose={() => setSettings(false)}>
          <div className="space-y-4 text-sm">
            <section aria-label="Appearance">
              <h3 className="mb-1.5 text-sm font-semibold">Appearance</h3>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <Segmented label="Theme" value={theme} onChange={(v: ThemePref) => setTheme(v)} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Match system' }]} />
                <Segmented label="Density" value={density} onChange={(v: Density) => setDensity(v)} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Compact makes text and controls about 6% smaller, for long tables and smaller screens.</p>
            </section>
            <DataBackup flash={flash} />
            <UsageSettings />
            <section aria-label="Sharing and sync" className="space-y-1.5">
              <h3 className="text-sm font-semibold">Sharing and sync</h3>
              <p className="text-subtle-foreground">Team sharing, syncing your own devices and report links are compared and set up in one place, also reachable from Share at the top of every screen.</p>
              <Btn size="sm" onClick={() => { setSettings(false); setCloud('devices'); }}>Open sharing and sync</Btn>
            </section>
          </div>
        </Modal>
      )}
    </div>
  );
}
