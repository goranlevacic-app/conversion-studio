import { ScreenshotReview, useScreens, removeScreen } from './ScreenshotReview';
import type { ScreenReview } from '../../audit/screenshot';
import { CommentThread, CommentCount } from '../cloud/Comments';
import { syncOf } from '../../cloud/sync';
import { openShare } from '../cloud/CloudPanel';
// Design & UX Audit workspace.
//  Left: audited pages (captures) and adding new ones. Centre: the captured production page at each
//  device size, with zoom, pan, numbered markers, highlighted areas and element inspection.
//  Right: scores per category, issues with filters, issue details and the element inspector.
//  Top: device switching, view options, side by side, export.
import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { auditPage, ruleId, CATEGORIES, NOT_ASSESSED, PAGE_TYPE_LABEL, type AuditCategory, type Issue, type PageAudit, type Severity, type Level, type ViewportScore } from '../../audit/engine';
import { auditReportMarkdown, auditIssuesCsv, auditJson } from '../../audit/report';
import { capturePage, listOpenTabs, loadCapture, saveCapture, openLive, DEVICE_SIZES, QUICK_SIZES, sizeLabel, type Capture, type Shot, type DeviceSize } from '../../live/capture';
import { SizePicker } from './SizePicker';
import { SizeSwitch } from './SizeSwitch';
import { studioFor, ctaProjectFrom, OPEN_CTA_EVENT } from '../../audit/studioLink';
import { testBriefMarkdown } from '../../audit/testBrief';
import { extensionVersion, extensionMajor, normaliseUrl, EXTENSION_ZIP } from '../../live/extension';
import { defaultDevice } from '../paywall/CaptureStudio';
import type { PageElement } from '../../live/visual';
import type { Box } from '../../live/facts';
import { PUBLIC_URL } from '../../lib/share';
import { navigate, type Slots } from '../shell/Nav';
import { CaptureStudio } from '../paywall/CaptureStudio';
import { CREATE_EVENT } from '../paywall/LiveChecks';
import { Btn, Menu, PageTabs, Segmented, cx, useMedia, PHONE, notify, ConfirmDialog, PromptDialog } from '../ui';
import { setReference, requestCompare } from '../../audit/library';
import { renameAnalysis, duplicateAnalysis, setArchived, trashAnalyses, restoreAnalyses, keepStorage, LIBRARY_EVENT, TRASH_DAYS } from '../../audit/library';
import { exportToCaptures, takePendingFigma, FIGMA_IMPORT_EVENT, type FigmaExport } from '../../live/figmaImport';
import { markFindingRead, readOnboarding } from '../../onboarding/checklist';
import { countFindings, severityLine, notCounted, OPEN_DEFINITION } from '../../evidence/counts';
import { useLedger } from '../../decisions/store';
import { recheck, useRecheck, cannotRecheck, findingKey } from '../../audit/recheck';
import { loadDoc, live } from '../../canvas/model';
import { EvidenceTag } from '../onboarding/EvidenceTag';
import { FigmaImport, ConfirmFigma, Layers, layerAt } from './FigmaPanels';
import { notesFor } from '../../live/figmaNotes';
import { OptimiseLive, Compare } from './OptimiseLive';
import { DesignCanvas } from '../canvas/DesignCanvas';
import { issueCard } from '../../scoring/issueCard';
import { DimensionsPanel, presetLabel, useWeightedOverall } from '../scoring/Dimensions';
import { refOverall, useWeights } from '../../scoring/weights';
import { precisionOf, useAccuracy } from '../../accuracy/labels';
import { fixFirst } from '../../decisions/fixFirst';
import { FixFirstList } from '../decisions/FixFirst';
import { TrustChip } from '../accuracy/TrustChip';
import { TicketMenu } from '../decisions/TicketMenu';
import { ReviewSwitch } from './ReviewSwitch';
import { track } from '../../lib/usage';
import { isSampleCapture } from '../../sample/isSample';
import { Modal } from '../ui';
import { useCloud, hostedAvailable, startGuest, cloudState } from '../../cloud/session';
import { SharePanel, SignInNote } from '../cloud/SharePanel';
import { captureHosted, HOSTED_LIMITS, GUEST_LIMITS, GUEST_SIZES } from '../../live/hosted';
import type { LayerNode } from '../../live/capture';

import { readRoute, writeRoute, onRouteChange, routeUrl } from '../../lib/route';
import { readIndex, writeIndex, refOf, sessionCaptures, takeAuditOpen, keepMeta, isActive, type PageRef } from '../../audit/pages';
import { inProject, projectOf, setActiveProject, activeProjectId, useActiveProject } from '../../project/store';
import { useOnSynced } from '../../cloud/onSynced';
import { snapshotOf } from '../../cloud/kinds';
import { PageSummary } from '../cloud/PageSummary';
import { Monitoring, useMonitorAction } from './Monitoring';
import { LabelFinding, ReportMissed } from '../accuracy/LabelFinding';
import { DecideButton } from '../decisions/DecideButton';
import { fromAuditIssue } from '../../evidence/finding';

const SEV: Record<Severity, { label: string; dot: string; chip: string; ring: string }> = {
  critical: { label: 'Critical', dot: 'bg-destructive text-destructive-foreground', chip: 'bg-danger-100 text-destructive-text', ring: 'border-danger-600 bg-destructive/10' },
  major: { label: 'Major', dot: 'bg-serious text-serious-foreground', chip: 'bg-serious-100 text-serious-text', ring: 'border-serious-500 bg-serious-400/10' },
  minor: { label: 'Minor', dot: 'bg-warning text-warning-foreground', chip: 'bg-warning-100 text-warning-text', ring: 'border-warning-500 bg-warning-300/10' },
  info: { label: 'Note', dot: 'bg-info text-info-foreground', chip: 'bg-info-100 text-info-text', ring: 'border-info-500 bg-info-300/10' },
};
const LEVEL: Record<Level, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const labelOf = (s: Shot) => sizeLabel(s);
const phoneNow = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches;
const scoreTone = (v: number) => (v >= 85 ? 'text-success-text' : v >= 65 ? 'text-warning-text' : 'text-destructive-text');

export function AuditWorkspace({ flash, slots: _slots, intent }: { flash: (m: string) => void; slots?: Slots; intent?: { kind: 'live' | 'figma'; nonce: number; tabId?: number } | null }) {
  const [pages, setPages] = useState<PageRef[]>(readIndex);
  useOnSynced('page', () => setPages(readIndex()));
  const [current, setCurrent] = useState<string | null>(() => {
    const r = readRoute(); const want = takeAuditOpen() ?? (r?.mode === 'audit' && r.id && pages.some((p) => p.captureId === r.id) ? r.id : null);
    return want ?? pages.find((p) => inProject(p) && isActive(p))?.captureId ?? null;
  });
  // Only the active project's pages are listed. Switching project opens its first page.
  const project = useActiveProject();
  const weights = useWeights(project.id);
  // Archived analyses live in the library; one opened by a link still shows while it is open.
  const shown = pages.filter((p) => inProject(p, project.id) && (!p.archived || p.captureId === current));
  useEffect(() => { const on = () => setPages(readIndex()); window.addEventListener(LIBRARY_EVENT, on); return () => window.removeEventListener(LIBRARY_EVENT, on); }, []);
  const firstProject = useRef(project.id);
  // A link to a page in another project opens that project.
  useEffect(() => { const ref = pages.find((p) => p.captureId === current); if (ref && !inProject(ref)) setActiveProject(projectOf(ref)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (firstProject.current === project.id) return; firstProject.current = project.id; const cur = readIndex(); setPages(cur); if (!cur.some((p) => p.captureId === current && inProject(p, project.id))) setCurrent(cur.find((p) => inProject(p, project.id))?.captureId ?? null); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The address follows the open page (#/audit/<id>); back/forward and edited addresses open that page.
  useEffect(() => { const r = readRoute(); if (current && r?.id !== current) writeRoute({ mode: 'audit', id: current, params: {} }, !!r?.id); }, [current]);
  useEffect(() => onRouteChange((r) => { if (r?.mode === 'audit' && r.id && r.id !== current && readIndex().some((p) => p.captureId === r.id)) { const ref = readIndex().find((p) => p.captureId === r.id); if (ref && projectOf(ref) !== activeProjectId()) setActiveProject(projectOf(ref)); setCurrent(r.id); setPane('canvas'); } }), [current]);
  const [cap, setCap] = useState<Capture | null>(null);
  const [missing, setMissing] = useState(false);
  // On a phone the findings come first; the page is one tap away.
  const [pane, setPane] = useState<'pages' | 'canvas' | 'results'>(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches ? 'results' : 'canvas'));
  // Started from "Analyze live website" / "Analyze Figma design": show where to begin and put the focus there.
  const [spot, setSpot] = useState<'live' | 'figma' | null>(null);
  useEffect(() => {
    if (!intent) return;
    if (!readIndex().some((p) => inProject(p))) setPane('pages'); setSpot(intent.kind);
    const t = window.setTimeout(() => {
      const el = document.getElementById(intent.kind === 'live' ? 'audit-url' : 'figma-import-heading');
      el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); el?.focus();
    }, 60);
    const off = window.setTimeout(() => setSpot(null), 2400);
    return () => { window.clearTimeout(t); window.clearTimeout(off); };
  }, [intent?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const savePages = (p: PageRef[]) => { setPages(p); writeIndex(p); };
  // Captures made in this session, in case the browser refuses IndexedDB (private windows).
  const memory = useRef(sessionCaptures);

  useEffect(() => {
    let stop = false; setMissing(false);
    if (!current) { setCap(null); return; }
    const mem = memory.current.get(current);
    if (mem) { setCap(mem); return; }
    loadCapture(current).then((c) => { if (!stop) { setCap(c ?? null); setMissing(!c); } }, () => { if (!stop) { setCap(null); setMissing(true); } });
    return () => { stop = true; };
  }, [current]);

  const audit = useMemo(() => (cap ? auditPage(cap) : null), [cap]);
  const addMany = async (list: Capture[], select = true) => {
    if (!list.length) return;
    let failed = false;
    const refs: PageRef[] = [];
    for (const c of list) {
      memory.current.set(c.id, c);
      try { await saveCapture(c); } catch { failed = true; }
      refs.push(refOf(c));
    }
    if (failed) flash('Couldn’t store this in the browser; it will be gone after a reload.');
    const ids = new Set(refs.map((r) => r.captureId)), before = new Map(pages.map((p) => [p.captureId, p]));
    const merged = refs.map((r) => keepMeta(r, before.get(r.captureId)));
    savePages([...merged, ...pages.filter((p) => !ids.has(p.captureId))]);
    if (select) { setCap(list[0]); setCurrent(list[0].id); setPane(phoneNow() ? 'results' : 'canvas'); }
    // Saved the moment it finishes; say so, and offer a name.
    if (!failed) {
      for (const c of list) track('analysis_saved', { kind: c.mode === 'figma' ? 'figma' : 'live', sizes: c.shots.length, sample: false });
      const first = merged[0];
      notify(merged.length === 1 ? <>Analysis saved: <span className="font-medium">{first.title}</span></> : `${merged.length} analyses saved`, { tone: 'success', action: merged.length === 1 ? { label: 'Rename', run: () => setRenaming(first.captureId) } : { label: 'View all', run: () => navigate('library') } });
      void keepStorage();
    }
  };
  const added = (c: Capture) => addMany([c]);
  // Frames from the Figma plugin (postMessage) or its file: always confirmed before anything is added.
  const [incoming, setIncoming] = useState<{ data: FigmaExport; reply?: (m: unknown) => void } | null>(null);
  useEffect(() => {
    const take = () => { const p = takePendingFigma(); if (p) setIncoming(p); };
    take(); window.addEventListener(FIGMA_IMPORT_EVENT, take); return () => window.removeEventListener(FIGMA_IMPORT_EVENT, take);
  }, []);
  const importFigma = async (group: boolean) => {
    const inc = incoming; if (!inc) return; setIncoming(null);
    try { const caps = await exportToCaptures(inc.data, { group }); await addMany(caps); inc.reply?.({ type: 'cs-figma-received', count: caps.length }); }
    catch (e) { inc.reply?.({ type: 'cs-figma-declined', error: (e as Error).message }); flash(`Couldn’t import: ${(e as Error).message}`); }
  };
  // Delete moves the analysis to Recently deleted (restorable for 30 days); archive keeps it out of the way.
  const [renaming, setRenaming] = useState<string | null>(null), [deleting, setDeleting] = useState<string | null>(null);
  const leave = (id: string) => { const rest = readIndex(); setPages(rest); if (current === id) setCurrent(rest.find((p) => inProject(p, project.id) && isActive(p))?.captureId ?? null); };
  const titleOf = (id: string) => pages.find((p) => p.captureId === id)?.title ?? 'this analysis';
  const remove = (id: string) => {
    const name = titleOf(id); if (!trashAnalyses([id])) return; leave(id);
    notify(<>Deleted <span className="font-medium">{name}</span></>, { action: { label: 'Undo', run: () => { restoreAnalyses([id]); setPages(readIndex()); setCurrent(id); notify(`Restored “${name}”`, { tone: 'success' }); } } });
  };
  const archive = (id: string) => {
    const name = titleOf(id); if (!setArchived([id], true)) return; leave(id);
    notify(<>Archived <span className="font-medium">{name}</span></>, { action: { label: 'Undo', run: () => { setArchived([id], false); setPages(readIndex()); setCurrent(id); } } });
  };
  const duplicate = async (id: string) => {
    try { const nid = await duplicateAnalysis(id); setPages(readIndex()); setCurrent(nid); notify(`Duplicated as “${readIndex().find((p) => p.captureId === nid)?.title}”`, { tone: 'success' }); }
    catch (e) { notify((e as Error).message, { tone: 'error' }); }
  };

  // Once a project has pages, the page gets the width: switching pages is a menu and adding one is a dialog.
  const compact = shown.length > 0;
  const [adding, setAdding] = useState(false), [managing, setManaging] = useState(false);
  const [screen, setScreen] = useState<'new' | ScreenReview | null>(null);
  const screens = useScreens();
  const screenList = screens.length > 0 && (
    <section aria-labelledby="scr-h" className="mt-4 space-y-1.5">
      <h3 id="scr-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Screenshot reviews ({screens.length})</h3>
      <ul className="space-y-1">{screens.map((x) => <li key={x.id} className="flex items-center gap-2 text-sm"><img src={x.thumb} alt="" className="h-8 w-12 rounded border border-border object-cover object-top" /><button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:underline" onClick={() => { setManaging(false); setScreen(x); }}>{x.name}</button><span className="text-xs text-muted-foreground">{Object.keys(x.answers).length}/8 judged</span><button type="button" className="text-xs text-muted-foreground underline" onClick={() => removeScreen(x.id)}>Remove<span className="sr-only"> {x.name}</span></button></li>)}</ul>
    </section>
  );
  useEffect(() => { if (intent && compact) setAdding(true); }, [intent?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (id: string) => { setCurrent(id); setPane(phoneNow() ? 'results' : 'canvas'); setManaging(false); };
  const captureForm = (
    <>
            <div className={cx('-m-1 rounded-lg p-1 transition-shadow duration-300', spot === 'live' && 'ring-2 ring-ring')}><AddPage onAdded={(c) => { setAdding(false); void added(c); }} flash={flash} offerTab={intent?.tabId != null ? { id: intent.tabId, nonce: intent.nonce } : null} /></div>
            <div className={cx('-mx-1 rounded-lg px-1 pb-1 transition-shadow duration-300', spot === 'figma' && 'ring-2 ring-ring')}><FigmaImport open={spot === 'figma'} onExport={(data) => { setAdding(false); setIncoming({ data }); }} /></div>
      <p className="mt-2 text-xs text-muted-foreground">Can’t capture it (an app, a page behind a sign-in)? <button type="button" className="font-medium text-primary-text underline" onClick={() => { setAdding(false); setScreen('new'); }}>Review a screenshot</button>: its colours are measured, the rest is a judged checklist.</p>
    </>
  );
  const pageList = (
            <ul className="-mx-1 space-y-px">{shown.map((p) => (
              <li key={p.captureId} className={cx('group relative rounded-md', current === p.captureId ? 'bg-primary-soft ring-1 ring-inset ring-accent-200' : 'hover:bg-hover')}>
                <button type="button" onClick={() => open(p.captureId)} aria-current={current === p.captureId ? 'page' : undefined} className="block w-full rounded-md px-2 py-1.5 pr-8 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{p.title}</span>{refOverall(p, weights.weights) !== null && <span className={cx('text-xs font-semibold tabular-nums', scoreTone(refOverall(p, weights.weights)!))}>{refOverall(p, weights.weights)}</span>}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.source === 'figma' ? `Figma · ${p.devices} width${p.devices === 1 ? '' : 's'}` : p.pageType} · {p.source === 'figma' ? p.pageType : p.url.replace(/^https?:\/\//, '')}</span>
                </button>
                <button type="button" onClick={() => setDeleting(p.captureId)} aria-label={`Delete ${p.title}`} title="Delete" className="absolute right-1 top-1.5 grid h-6 w-6 place-items-center rounded text-muted-foreground opacity-0 hover:bg-hover hover:text-destructive-text focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
              </li>
            ))}</ul>
  );
  const body = (
          missing ? (current && snapshotOf(current) ? <PageSummary captureId={current} flash={flash} /> : <Empty title="This capture isn’t stored in this browser" body="Captures stay in the browser that made them. Capture the page again with Add page." />)
            : !cap || !audit ? <Empty title="Audit a live page" body="Enter an address, or send frames from Figma. The Reader extension (or, when you’re signed in, a hosted browser) loads a live page at phone, tablet and desktop sizes, takes full-page screenshots and measures layout, styles, accessibility, keyboard focus and loading. Figma frames are rendered by Figma and read from their layers. Every finding says whether it was measured or is a judgement." />
            : <AuditView key={cap.id} cap={cap} audit={audit} pane={pane} flash={flash} onAdded={(c) => void addMany([c], false)} />
  );
  const curRef = shown.find((p) => p.captureId === current);
  const scoreOf = (p: PageRef) => refOverall(p, weights.weights);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {compact ? (
        <div className="flex flex-none flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1">
          <ReviewSwitch value="issues" captureId={current} />
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          <span aria-hidden className="text-xs text-muted-foreground">Page</span>
          <Menu label={<span className="flex max-w-[16rem] items-center gap-1.5 sm:max-w-[28rem]"><span className="sr-only">Page: </span><span className="truncate">{curRef?.title ?? 'Choose a page'}</span>{curRef && scoreOf(curRef) !== null && <>{' '}<span className={cx('tabular-nums', scoreTone(scoreOf(curRef)!))}>{scoreOf(curRef)}</span></>}</span>}
            buttonClass="inline-flex h-7 items-center rounded-md border border-border bg-card px-2 text-sm font-medium text-foreground shadow-xs hover:border-border-strong hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            items={[...shown.map((p) => ({ label: `${p.captureId === current ? '✓ ' : ''}${p.title}`, hint: `${scoreOf(p) !== null ? `Score ${scoreOf(p)} · ` : ''}${p.source === 'figma' ? `Figma · ${p.pageType}` : p.url.replace(/^https?:\/\//, '')}`, onSelect: () => open(p.captureId) })), 'sep' as const, { label: `Manage pages and monitors (${shown.length})…`, onSelect: () => setManaging(true) }]} />
          <Btn size="xs" onClick={() => setAdding(true)}>Add page</Btn>
          {curRef && <Menu ariaLabel="Analysis actions" label="Analysis" buttonClass="inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm font-medium text-subtle-foreground hover:bg-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            items={[
              { label: 'Rename…', onSelect: () => setRenaming(curRef.captureId) },
              { label: 'Duplicate', hint: 'Copies the capture and your Design analysis edits', onSelect: () => void duplicate(curRef.captureId) },
              curRef.archived ? { label: 'Move back to Saved', onSelect: () => { setArchived([curRef.captureId], false); setPages(readIndex()); notify('Moved back to Saved', { tone: 'success' }); } } : { label: 'Archive', hint: 'Kept in Analyses, out of the Overview and backlog', onSelect: () => archive(curRef.captureId) },
              curRef.reference
                ? { label: 'Count as my page', hint: 'Back into totals, the backlog and reports', onSelect: () => { setReference([curRef.captureId], false); setPages(readIndex()); notify('Counted as your page again', { tone: 'success' }); } }
                : { label: 'Mark as a reference page', hint: 'A competitor’s page: compared against, never counted as yours', onSelect: () => { setReference([curRef.captureId], true); setPages(readIndex()); notify(<>Marked as a reference page. <span className="font-medium">Compare</span> sets yours against it.</>, { tone: 'success', action: { label: 'Compare', run: () => navigate('benchmark') } }); } },
              { label: 'Compare…', hint: 'Against an earlier capture or a reference page', onSelect: () => { requestCompare(curRef.captureId); navigate('benchmark'); } },
              { label: 'Delete…', danger: true, onSelect: () => setDeleting(curRef.captureId) },
              'sep',
              { label: 'All analyses…', hint: 'Search, organise and restore', onSelect: () => navigate('library') },
            ]} />}
          {curRef?.archived && <span className="rounded-sm bg-muted px-2 py-0.5 text-2xs font-medium text-subtle-foreground">Archived</span>}{curRef?.reference && <span className="rounded-sm bg-info-50 px-2 py-0.5 text-2xs font-medium text-info-text">Reference page</span>}
          <div className="ml-auto xl:hidden"><Segmented label="Panel" value={pane === 'results' ? 'results' : 'canvas'} onChange={(v: typeof pane) => setPane(v)} options={[{ value: 'canvas', label: 'Design' }, { value: 'results', label: 'Results' }]} /></div>
        </div>
      ) : (
        <div className="flex flex-none border-b border-border bg-card px-2 py-1 xl:hidden">
          <Segmented label="Panel" value={pane} onChange={(v: typeof pane) => setPane(v)} options={[{ value: 'pages', label: 'Capture' }, { value: 'canvas', label: 'Design' }, { value: 'results', label: 'Results' }]} />
        </div>
      )}
      {compact ? <div className="min-h-0 min-w-0 flex-1">{body}</div> : (
        <div className="grid min-h-0 flex-1 xl:grid-cols-[272px_minmax(0,1fr)]">
          <aside aria-label="Capture a page" className={cx('min-h-0 overflow-y-auto border-r border-border bg-card', pane !== 'pages' && 'max-xl:hidden')}>
            <div className="p-3">
              <h2 className="mb-2 text-sm font-semibold text-foreground">Capture a page</h2>
              {captureForm}
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">No pages in “{project.name}” yet. Once you add one, it gets the full width and this column turns into a page menu.</p>
              <Monitoring flash={flash} />
              {screenList}
            </div>
          </aside>
          <div className={cx('min-h-0 min-w-0', pane === 'pages' && 'max-xl:hidden')}>{body}</div>
        </div>
      )}
      {adding && <Modal title="Add a page" onClose={() => setAdding(false)}>{captureForm}</Modal>}
      {managing && <Modal title={`Pages in “${project.name}”`} onClose={() => setManaging(false)}>{pageList}<p className="mt-2 text-xs text-muted-foreground"><button type="button" className="font-medium text-primary-text underline" onClick={() => { setManaging(false); navigate('library'); }}>All analyses</button>: search, rename, duplicate, archive, and restore deleted ones.</p><Monitoring flash={flash} />{screenList}</Modal>}
      {renaming && <PromptDialog title="Rename analysis" label="Name" initial={titleOf(renaming)} save="Rename" allowEmpty
        hint={(() => { const p = pages.find((x) => x.captureId === renaming); return p?.pageTitle ? `The page’s own title is “${p.pageTitle}”. Leave empty to use it again.` : 'Leave empty to keep the page’s own title.'; })()}
        onClose={() => setRenaming(null)} onSave={(v) => { const id = renaming; if (renameAnalysis(id, v)) { const l = readIndex(); setPages(l); notify(`Renamed to “${l.find((p) => p.captureId === id)?.title}”`, { tone: 'success' }); } }} />}
      {deleting && <ConfirmDialog title={`Delete “${titleOf(deleting)}”?`} confirm="Delete" onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)}>
        <p>It moves to Recently deleted in Analyses, where you can restore it for {TRASH_DAYS} days. Its findings stop counting in the Overview, backlog and reports.</p>
      </ConfirmDialog>}
      {screen && <ScreenshotReview initial={screen === 'new' ? undefined : screen} onClose={() => setScreen(null)} flash={flash} />}
      {incoming && <ConfirmFigma data={incoming.data} onImport={(g) => void importFigma(g)} onCancel={() => { incoming.reply?.({ type: 'cs-figma-declined' }); setIncoming(null); }} />}
    </div>
  );
}

const STATE_LABEL = { hover: 'Hover', focus: 'Focus', active: 'Pressed' } as const;
const KIND_LABEL = { button: 'Button', 'link-button': 'Button link', 'nav-link': 'Navigation link', link: 'Text link', field: 'Field' } as const;
/** Forced :hover, :focus-visible and :active on the main controls, and menus opened during the capture (Reader 2.9+). */
function StatesPanel({ shot, onShow }: { shot: Shot; onShow: (b: Box) => void }) {
  const st = shot.states!;
  const Thumb = ({ src, label, note }: { src: string | null; label: string; note?: string }) => (
    <figure className="min-w-0">
      <div className="grid h-14 place-items-center overflow-hidden rounded border border-border bg-card-2">{src ? <img src={src} alt={`${label} state`} className="max-h-full max-w-full object-contain" /> : <span className="px-1 text-center text-2xs text-muted-foreground">{note ?? 'Same as default'}</span>}</div>
      <figcaption className="mt-0.5 text-2xs text-subtle-foreground">{label}</figcaption>
    </figure>
  );
  return (
    <div className="space-y-3 text-xs">
      <p className="text-subtle-foreground">Measured at {shot.width}px by forcing each state in the browser, as the browser’s developer tools do. A state is shown when at least one colour, border, shadow, outline, underline, transform or opacity changed.</p>
      {st.elements.length > 0 && (
        <section aria-label="Control states">
          <h3 className="mb-1 text-sm font-semibold text-foreground">Controls ({st.elements.length})</h3>
          <ul className="space-y-2">{st.elements.map((e, i) => (
            <li key={i} className="rounded-md border border-border p-2">
              <div className="flex items-baseline gap-2"><span className="truncate font-medium text-foreground">{e.name || `(${e.tag})`}</span><span className="text-2xs text-muted-foreground">{KIND_LABEL[e.kind]}</span><button type="button" className="ml-auto text-2xs font-medium text-primary-text hover:underline" onClick={() => onShow(e.box)}>Show on page</button></div>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                <Thumb src={e.image} label="Default" />
                {(['hover', 'focus', 'active'] as const).map((k) => { const x = e.states[k]; return x ? <Thumb key={k} src={x.image} label={STATE_LABEL[k]} note={x.changed.length ? undefined : 'No visible change'} /> : <Thumb key={k} src={null} label={STATE_LABEL[k]} note="Not checked" />; })}
              </div>
              {(['hover', 'focus', 'active'] as const).some((k) => e.states[k]?.changed.length) && <p className="mt-1 text-2xs text-muted-foreground">{(['hover', 'focus', 'active'] as const).filter((k) => e.states[k]?.changed.length).map((k) => `${STATE_LABEL[k]}: ${e.states[k]!.changed.join(', ')}`).join(' · ')}</p>}
            </li>
          ))}</ul>
        </section>
      )}
      {st.open.length > 0 && (
        <section aria-label="Opened menus and panels">
          <h3 className="mb-1 text-sm font-semibold text-foreground">Menus and panels ({st.open.length})</h3>
          <ul className="space-y-2">{st.open.map((o, i) => (
            <li key={i} className="rounded-md border border-border p-2">
              <div className="flex items-baseline gap-2"><span className="truncate font-medium text-foreground">{o.name || `(${o.tag})`}</span><span className="text-2xs text-muted-foreground">{o.kind === 'menu' ? 'Menu' : o.kind === 'details' ? 'Details' : 'Expandable'}</span></div>
              {o.navigated ? <p className="mt-1 text-2xs text-muted-foreground">Clicking it opened another page, so it wasn’t kept open.</p>
                : o.image ? <img src={o.image} alt={`${o.name || o.tag}, opened`} className="mt-1.5 max-h-72 max-w-full rounded border border-border object-contain" />
                : <p className="mt-1 text-2xs text-warning-text">Marked as collapsed, but clicking it showed nothing new.</p>}
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

const Empty = ({ title, body }: { title: string; body: string }) => <div className="grid h-full place-items-center p-6"><div className="max-w-md text-center"><h2 className="text-lg font-semibold text-foreground">{title}</h2><p className="mt-1 text-sm text-subtle-foreground">{body}</p></div></div>;

/** Shown with every hosted capture: what differs from capturing in your own browser. */
export const HOSTED_NOTE = 'Captured on a hosted browser (Chromium on a GitHub server), not in your own browser: no cookies or sign-ins, and speed is measured from a data centre, not your visitors’ devices.';

function AddPage({ onAdded, offerTab, flash }: { onAdded: (c: Capture) => void; offerTab?: { id: number; nonce: number } | null; flash?: (m: string) => void }) {
  const [url, setUrl] = useState('');
  // Someone new, capturing for the first time, starts with the quick set (phone, tablet, desktop): the fastest way to a first finding.
  const [sizes, setSizes] = useState<Set<string>>(() => new Set(readOnboarding().started && !readIndex().length ? QUICK_SIZES : DEVICE_SIZES.filter((d) => d.id !== 'm320').map((d) => d.id)));
  const [custom, setCustom] = useState<DeviceSize[]>([]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [progress, setProgress] = useState('');
  const [tabs, setTabs] = useState<{ id: number; title: string; url: string }[] | null>(null);
  const [ext, setExt] = useState(extensionVersion);
  useEffect(() => { if (ext) return; const t = setInterval(() => { const v = extensionVersion(); if (v) { setExt(v); clearInterval(t); } }, 700); return () => clearInterval(t); }, [ext]);
  const [maj, min] = (ext ?? '0.0').split('.').map(Number);
  const ready = !!ext && extensionMajor() >= 2;
  const outdated = !!ext && (maj < 2 || (maj === 2 && min < 2));
  const oldCapture = !!ext && !outdated && maj === 2 && min < 8;
  // Without the extension, a signed-in user can capture on a hosted browser instead.
  const cloud = useCloud();
  const svc = hostedAvailable(cloud) ? cloud.remote?.hosted : undefined;
  // No extension, no account: a guest session gives one instant review on a hosted browser (two sizes).
  const guestOK = !svc && cloud.status === 'signed-out' && !!cloud.remote?.hosted;
  const guestLimit = cloud.guest || guestOK;
  const [pick, setPick] = useState<'extension' | 'hosted'>('extension');
  const where: 'extension' | 'hosted' = ready && (pick === 'extension' || cloud.status === 'off') ? 'extension' : 'hosted';
  const [signIn, setSignIn] = useState(false);
  const chosen = [...DEVICE_SIZES, ...custom].filter((d) => sizes.has(d.id));
  const hostedMax = guestLimit ? GUEST_LIMITS.sizes : HOSTED_LIMITS.sizes;
  const tooMany = where === 'hosted' && chosen.length > hostedMax;
  // Hosted captures take up to six sizes: start from the quick set rather than all of them.
  useEffect(() => { if (where === 'hosted' && sizes.size > hostedMax) setSizes(new Set(guestLimit ? GUEST_SIZES : QUICK_SIZES)); }, [where, guestLimit]); // eslint-disable-line react-hooks/exhaustive-deps
  const canRun = where === 'extension' ? ready : !!svc || guestOK;
  // From the extension's toolbar button: the tab to audit, confirmed here before anything is captured.
  const [offer, setOffer] = useState<{ id: number; title: string; url: string } | null>(null);
  useEffect(() => {
    if (!offerTab) return;
    let stop = false;
    void listOpenTabs().then((all) => { if (stop) return; const t = all.find((x) => x.id === offerTab.id); if (t) setOffer(t); else setErr('That tab is no longer open.'); }, (e) => { if (!stop) setErr((e as Error).message); });
    return () => { stop = true; };
  }, [offerTab?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (target: { url: string } | { tabId: number }) => {
    setBusy(true); setErr('');
    try {
      let hosted = svc;
      if (where === 'hosted' && !hosted && guestOK) { setProgress('Starting a review without an account…'); await startGuest(); hosted = cloudState().remote?.hosted; }
      const cap = where === 'hosted' && 'url' in target && hosted
        ? await captureHosted(hosted, normaliseUrl(target.url), chosen, setProgress)
        : await capturePage(target, chosen, setProgress, { snapshot: true });
      onAdded(cap); setUrl(''); setTabs(null);
    }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  return (
    <section aria-label="Add a page">
      {ready && cloud.status !== 'off' && (
        <div className="mb-2"><Segmented label="Capture in" value={pick} onChange={setPick} options={[{ value: 'extension', label: 'This browser' }, { value: 'hosted', label: 'Hosted browser' }] as const} /></div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (url.trim() && canRun && !busy && sizes.size && !tooMany) void run({ url }); }}>
        <label htmlFor="audit-url" className="text-xs font-medium text-subtle-foreground">Page address</label>
        <input id="audit-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" className="mt-1 h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm" />
        <div className="mt-1.5"><SizePicker value={sizes} onChange={setSizes} custom={custom} onCustom={setCustom} compact {...(where === 'hosted' ? { duration: 'about 1–3 min' } : {})} /></div>
        {tooMany && <p role="alert" className="mt-1 text-xs text-warning-text">A hosted capture takes up to {hostedMax} sizes{guestLimit ? " without an account" : ""}. Untick {chosen.length - hostedMax}.</p>}
        <Btn type="submit" variant="primary" size="md" disabled={!canRun || busy || !url.trim() || !sizes.size || tooMany} className="mt-2 w-full">{busy ? 'Capturing…' : where === 'hosted' ? (guestOK || cloud.guest ? 'Review it now, no account needed' : 'Capture on a hosted browser') : 'Capture and audit'}</Btn>
      </form>
      {where === 'extension' && ready && <button type="button" disabled={busy} onClick={() => void listOpenTabs().then(setTabs, (e) => setErr((e as Error).message))} className="mt-1.5 text-xs font-medium text-primary-text hover:underline">Audit a tab that’s already open…</button>}
      {tabs && <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">{tabs.length ? tabs.map((t) => <li key={t.id}><button type="button" disabled={busy} onClick={() => void run({ tabId: t.id })} className="w-full truncate rounded border border-border px-2 py-1 text-left text-xs hover:border-border-strong">{t.title || t.url}</button></li>) : <li className="text-xs text-muted-foreground">No other web pages are open.</li>}</ul>}
      {offer && !busy && (
        <div role="group" aria-label="Audit the open tab" className="mt-2 rounded-md border border-primary/40 bg-primary-soft/60 p-2 text-xs">
          <p>Audit the tab you came from?</p>
          <p className="truncate font-medium">{offer.title || offer.url}</p>
          <p className="truncate text-muted-foreground">{offer.url}</p>
          <p className="mt-0.5 text-subtle-foreground">It is captured at the sizes ticked above, without reloading, so speed isn’t measured.</p>
          <div className="mt-1.5 flex gap-1.5"><Btn size="xs" variant="primary" disabled={!sizes.size} onClick={() => { const t = offer; setOffer(null); setPick('extension'); void run({ tabId: t.id }); }}>Capture and audit</Btn><Btn size="xs" onClick={() => setOffer(null)}>Not now</Btn></div>
        </div>
      )}
      {busy && <p role="status" className="mt-1.5 text-xs text-subtle-foreground">{progress || 'Starting…'}</p>}
      {err && <p role="alert" className="mt-1.5 text-xs text-destructive-text">{err}</p>}
      {err && where === 'extension' && /Capture stopped|crashed|stopped responding|interrupted/i.test(err) && <p className="mt-1 text-xs text-subtle-foreground">If it keeps happening on this site: open the page in a normal tab yourself, then use <strong>Audit a tab that’s already open</strong>. Fewer sizes at once also helps on heavy pages.</p>}
      {where === 'hosted' ? (
        svc ? (
          <p className="mt-2 rounded-md border border-border bg-card-2 p-2 text-xs text-subtle-foreground">The page is opened by the Reader extension in Chromium on a GitHub server, then sent back to you only. It takes 1–3 minutes. It can’t see pages behind a sign-in, and sites that block automated browsers may refuse it. Up to {HOSTED_LIMITS.sizes} sizes, {HOSTED_LIMITS.perDay} captures a day.{!ext && <> With the <a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Reader extension</a> in Chrome, captures run in your own browser, with no limit.</>}</p>
        ) : cloud.status === 'off' ? (
          <p className="mt-2 rounded-md bg-primary-soft/60 p-2 text-xs text-subtle-foreground">Live pages are captured by the Reader extension in your own browser. <a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download it</a>, unzip, open <code>chrome://extensions</code>, turn on Developer mode, choose Load unpacked, then reload this page.</p>
        ) : (
          <div className="mt-2 space-y-1.5 rounded-md bg-primary-soft/60 p-2 text-xs text-subtle-foreground">
            <p>{cloud.status === 'loading' ? 'Connecting to the cloud…' : guestOK
              ? <>No install and no account: a hosted browser captures the page at a desktop and a phone size in about 1–3 minutes ({GUEST_LIMITS.perDay} reviews a day). It can’t see pages behind a sign-in.</>
              : 'Sign in to capture pages on a hosted browser, without installing anything.'}</p>
            {cloud.status !== 'loading' && <><p>{guestOK ? 'For up to 6 sizes and 20 a day, ' : ''}<button type="button" className="font-medium text-primary-text underline" onClick={() => setSignIn(true)}>{guestOK ? 'sign in' : 'Sign in'}</button>{guestOK ? '.' : ''}</p><SignInNote className="text-2xs text-muted-foreground" /></>}
            <p>Or capture in your own Chrome with the <a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Reader extension</a>: unzip it, open <code>chrome://extensions</code>, turn on Developer mode, choose Load unpacked, then reload this page.</p>
          </div>
        )
      ) : outdated ? (
        <p className="mt-2 rounded-md border border-warning-200 bg-warning-50 p-2 text-xs text-warning-text">Reader extension {ext} is installed. Version 2.2 adds performance and keyboard measurements. <a className="font-medium underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the update</a>, unzip it over the old folder and press reload in <code>chrome://extensions</code>.</p>
      ) : oldCapture ? (
        <p className="mt-2 rounded-md border border-warning-200 bg-warning-50 p-2 text-xs text-warning-text">Reader extension {ext} is installed. Version 2.8 keeps an editable copy of each page at every captured size for the design canvas. <a className="font-medium underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the update</a>, unzip it over the old folder and press reload in <code>chrome://extensions</code>.</p>
      ) : null}
      {signIn && <Modal title="Sign in" onClose={() => setSignIn(false)}><SharePanel flash={(m) => { flash?.(m); if (/Signed in/.test(m)) setSignIn(false); }} /></Modal>}
    </section>
  );
}

// ---------------------------------------------------------------- the audit of one page

type Filters = { cat: AuditCategory | 'all'; sev: Set<Severity>; effort: Level | 'all'; impact: Level | 'all'; kind: 'all' | 'measured' | 'heuristic'; here: boolean };
function AuditView({ cap, audit, pane, flash, onAdded }: { cap: Capture; audit: PageAudit; pane: string; flash: (m: string) => void; onAdded: (c: Capture) => void }) {
  // This page's findings, counted the way the Overview and Decisions count them (evidence/counts).
  const { decisions: ledger } = useLedger();
  const pageCounts = useMemo(() => {
    const decidedKeys = new Set(ledger.flatMap((d) => d.findings.map((f) => f.key)));
    return countFindings(audit.issues.map((i) => ({ key: `audit:${cap.id}:${i.id}`, severity: i.severity })), decidedKeys);
  }, [cap, audit, ledger]);
  // Benchmark hook: with conversion-studio/bench set (bench/corpus.mjs), the shown audit is readable by the runner.
  useEffect(() => { try { if (localStorage.getItem('conversion-studio/bench') === '1') (window as unknown as { __csAudit?: unknown }).__csAudit = { cap, audit, rules: audit.issues.map((i) => ruleId(i.id)) }; } catch { /* storage blocked */ } }, [cap, audit]);
  const [opt, setOpt] = useState(false), [base, setBase] = useState<Capture | null>(null), [canvas, setCanvas] = useState(false);
  // A finding's "Fix on the page" opens the canvas on that finding's element.
  const [focusIssue, setFocusIssue] = useState<string | null>(null);
  useEffect(() => { let stop = false; if (cap.variant) void loadCapture(cap.variant.of).then((c) => { if (!stop) setBase(c ?? sessionCaptures.get(cap.variant!.of) ?? null); }, () => setBase(sessionCaptures.get(cap.variant!.of) ?? null)); return () => { stop = true; }; }, [cap]);
  const initial = (() => { const r = readRoute(); return r?.mode === 'audit' && r.id === cap.id ? r.params : {}; })();
  const [device, setDevice] = useState(cap.shots.some((s) => s.device === initial.size) ? initial.size : defaultDevice(cap.shots));
  const [side, setSide] = useState(false);
  const [marks, setMarks] = useState(true), [inspect, setInspect] = useState(false);
  const [tab, setTab] = useState<'scores' | 'issues' | 'viewports' | 'layers' | 'states'>('issues');
  const [stateBox, setStateBox] = useState<Box | null>(null);
  const stShot = cap.shots.find((s) => s.states && (s.states.elements.length || s.states.open.length));
  const [layer, setLayer] = useState<LayerNode | null>(null);
  const [scoreScope, setScoreScope] = useState<'page' | 'size'>('page');
  const [scoreView, setScoreView] = useState<'dims' | 'areas'>('dims');
  const weighted = useWeightedOverall(audit.dimensions);
  const [sideSet, setSideSet] = useState<Set<string>>(() => new Set(cap.shots.map((s) => s.device)));
  const [sideScale, setSideScale] = useState<number | null>(null);
  const [liveMsg, setLiveMsg] = useState('');
  const [sel, setSel] = useState<string | null>(audit.issues.some((i) => i.id === initial.issue) ? initial.issue : null), [selEl, setSelEl] = useState<string | null>(null);
  // A link to this page at this size, with the open finding: #/audit/<id>?size=…&issue=…
  useEffect(() => { writeRoute({ mode: 'audit', id: cap.id, params: { size: device, ...(sel ? { issue: sel } : {}) } }); }, [device, sel, cap.id]);
  const copyLink = () => { const url = routeUrl({ mode: 'audit', id: cap.id, params: { size: device, ...(sel ? { issue: sel } : {}) } }); void navigator.clipboard?.writeText(url).then(() => flash('Link copied. It opens this page and finding in this browser; use Reports to share with others.'), () => flash(url)); };
  const [studio, setStudio] = useState(false);
  const [f, setF] = useState<Filters>({ cat: 'all', sev: new Set(['critical', 'major', 'minor', 'info']), effort: 'all', impact: 'all', kind: 'all', here: false });
  const shot = cap.shots.find((s) => s.device === device) ?? cap.shots[0];
  const figma = cap.mode === 'figma';
  const lb = layer && tab === 'layers' && shot.layers ? { x: layer.absoluteBoundingBox.x, y: layer.absoluteBoundingBox.y, w: layer.absoluteBoundingBox.width, h: layer.absoluteBoundingBox.height } : null;
  const dAudit = audit.devices.find((d) => d.id === shot.device)!.audit;
  const number = (i: Issue) => audit.issues.indexOf(i) + 1;
  const shown = audit.issues.filter((i) => (f.cat === 'all' || i.category === f.cat) && f.sev.has(i.severity) && (f.effort === 'all' || i.effort === f.effort) && (f.impact === 'all' || i.impact === f.impact) && (f.kind === 'all' || (f.kind === 'measured') === i.measured) && (!f.here || i.devices.includes(shot.device)));
  const vp = audit.viewports.find((v) => v.device === shot.device)!;
  const testLive = async () => { setLiveMsg('Opening…'); try { const r = await openLive(cap.url, shot); setLiveMsg(r.scale < 1 ? `Opened at ${shot.width}×${shot.height}, shown at ${Math.round(r.scale * 100)}% to fit your screen. Close the window to stop.` : `Opened at ${shot.width}×${shot.height}. Close the window to stop.`); } catch (e) { setLiveMsg((e as Error).message); } };
  const liveOk = extensionMajor() > 2 || (extensionMajor() === 2 && Number((extensionVersion() ?? '0.0').split('.')[1]) >= 3);
  const selIssue = audit.issues.find((i) => i.id === sel) ?? null;
  const selElement = dAudit.elements.find((e) => e.id === selEl) ?? null;
  const pick = (id: string | null) => { setSel(id); setSelEl(null); const i = audit.issues.find((x) => x.id === id); if (i && !i.boxes[shot.device]?.length) { const d = i.devices.find((x) => i.boxes[x]?.length); if (d) setDevice(d); } };
  const download = (name: string, body: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const slug = (audit.title || 'page').replace(/[^\w]+/g, '-').toLowerCase().slice(0, 40);
  const monitor = useMonitorAction(cap, flash);
  // Phones: one marker at a time once a finding is chosen, so markers don't cover each other.
  const phone = useMedia(PHONE);

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label="Captured design" className={cx('flex min-h-0 min-w-0 flex-col', pane === 'results' && 'max-xl:hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1.5">
          <SizeSwitch shots={cap.shots} scores={audit.viewports} sideBySide value={side ? '__all' : shot.device} onChange={(v) => { if (v === '__all') setSide(true); else { setSide(false); setDevice(v); setSelEl(null); } }} />
          <label className="flex min-h-[28px] items-center gap-1.5 text-xs"><input type="checkbox" className="h-4 w-4 accent-primary" checked={marks} onChange={(e) => setMarks(e.target.checked)} />Annotations</label>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {(cap.snapshot || figma || cap.mode === 'url') && <Btn size="xs" variant="outline" title="Edit an editable copy of the page and measure the result" onClick={() => setCanvas(true)}>Edit on canvas</Btn>}
            {cap.variant && base && <Btn size="xs" onClick={() => setOpt(true)}>Compare with original</Btn>}
            {/* Everything else, one click away: the toolbar keeps only what is used on every visit. */}
            <Menu label="More" align="right" buttonClass="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground shadow-xs hover:border-border-strong hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" items={[
              ...(!side ? [{ label: inspect ? 'Stop inspecting elements' : 'Inspect elements', hint: 'Click an element on the page to see its measurements', onSelect: () => { setInspect(!inspect); setSelEl(null); } }] : []),
              ...(cap.mode === 'url' && !cap.variant ? [{ label: 'Optimised version…', hint: 'Preview automatic fixes on the live page and audit them', onSelect: () => setOpt(true) }] : []),
              ...(monitor ? [{ label: 'Monitor this page', hint: 'Re-audit daily and flag regressions', onSelect: monitor }] : []),
              ...(cap.mode === 'url' && !side ? [{ label: 'Test live at this size', hint: liveOk ? `Open the real page at ${shot.width}×${shot.height}` : 'Needs Reader extension 2.3', onSelect: () => { if (liveOk) void testLive(); else flash('Live testing needs Reader extension 2.3.'); } }] : []),
              { label: 'Copy link to this finding', hint: 'Opens this page, size and finding in this browser', onSelect: copyLink },
              'sep',
              { label: 'Report (Markdown)', hint: 'Scores, every finding with its basis, what passed', onSelect: () => { download(`audit-${slug}.md`, auditReportMarkdown(audit, cap), 'text/markdown'); flash('Report downloaded'); } },
              { label: 'Issues (CSV)', hint: 'One row per finding, for a spreadsheet or tracker', onSelect: () => download(`audit-${slug}-issues.csv`, auditIssuesCsv(audit), 'text/csv') },
              { label: 'Structured data (JSON)', hint: 'Dimensions with their checks, every issue in the nine fields', onSelect: () => download(`audit-${slug}.json`, auditJson(audit, cap), 'application/json') },
              { label: 'Test brief for Maze or Lyssna', hint: 'The judged findings as test blocks (five-second, first-click, preference), with the screen to upload', onSelect: () => { const wide = [...cap.shots].sort((x, y) => y.width - x.width)[0]; const img = wide?.image ? `${slug}-${wide.width}.${wide.image.type === 'image/png' ? 'png' : 'jpg'}` : undefined; download(`${slug}-test-brief.md`, testBriefMarkdown(cap, audit, img), 'text/markdown'); if (wide?.image && img) { const a2 = document.createElement('a'); a2.href = URL.createObjectURL(wide.image); a2.download = img; setTimeout(() => { a2.click(); setTimeout(() => URL.revokeObjectURL(a2.href), 2000); }, 300); } flash('Test brief downloaded, with the screen to upload'); } },
              ...(figma ? [{ label: 'Export to Figma', hint: 'Notes and an optimised copy of each frame, applied by the plugin', onSelect: () => { const n = notesFor([{ cap, audit }]); download(`${slug}.csnotes.json`, JSON.stringify(n), 'application/json'); flash(`Saved: ${n.frames.length} frame(s), ${n.frames.reduce((x, f) => x + f.fixes.length, 0)} fixes. In Figma: plugin → Send to audit → Bring the audit back.`); } }] : []),
            ]} />
          </div>
        </div>
        <PageHeader cap={cap} audit={audit} onStudio={() => setStudio(true)} />
        {!side && (
          <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-card px-3 py-1 text-xs">
            {figma ? <span><strong>{shot.frameName ?? labelOf(shot)}</strong> · Figma frame {shot.page.w}×{shot.page.h} · first screen taken as {shot.width}×{shot.height}</span>
              : <span><strong>{labelOf(shot)}</strong> · rendered at {shot.width}×{shot.height}{shot.mobile ? ', touch, phone/tablet browser' : ''} · page {shot.page.w}×{shot.page.h}px</span>}
            {liveMsg && <span role="status" className="text-subtle-foreground">{liveMsg}</span>}
          </div>
        )}
        {side ? (
          <SideBySide shots={cap.shots.filter((s) => sideSet.has(s.device))} all={cap.shots} chosen={sideSet} onChosen={setSideSet} scale={sideScale} onScale={setSideScale} viewports={audit.viewports}
            render={(s, sc) => <Canvas shot={s} issues={audit.issues} number={number} fold={audit.devices.find((d) => d.id === s.device)!.audit.fold} marks={marks} sel={sel} onSel={(id) => { setSide(false); setDevice(s.device); pick(id); }} fitOnly fixedScale={sc} />} />
        ) : <Canvas key={shot.device} shot={shot} issues={phone && sel ? audit.issues.filter((i) => i.id === sel) : audit.issues} number={number} fold={dAudit.fold} marks={marks} sel={sel} onSel={pick} inspect={inspect} elements={dAudit.elements} selEl={selEl} onSelEl={(id) => { setSelEl(id); setSel(null); setTab('issues'); }} hl={lb ?? (tab === 'states' ? stateBox : null)} onPoint={shot.layers && tab === 'layers' ? (x, y) => setLayer(layerAt(shot.layers!, x, y)) : undefined} />}
      </section>
      <aside aria-label="Audit results" className={cx('flex min-h-0 flex-col border-l border-border bg-card', pane === 'canvas' && 'max-xl:hidden')}>
        <div className="flex-none border-b border-border px-3 py-2">
          <div className="flex items-baseline justify-between"><span className="text-xs text-subtle-foreground">Overall design quality</span>{weighted.score !== null && <span className={cx('text-2xl font-bold tabular-nums', scoreTone(weighted.score))}>{weighted.score}</span>}</div>
          <p className="text-2xs text-muted-foreground">{weighted.evaluated} of 12 dimensions evaluated · weights: {presetLabel(weighted.preset)} · {audit.counts.measured} measured and {audit.counts.heuristic} judged findings</p>
          {pageCounts && <p className="text-2xs text-muted-foreground" title={OPEN_DEFINITION} data-testid="page-open-count">This page: <strong className="font-semibold text-foreground">{pageCounts.open} open</strong> ({severityLine(pageCounts)}){notCounted(pageCounts) ? ` · ${notCounted(pageCounts)}` : ''}</p>}
          <div className="mt-1.5 -mb-2"><PageTabs size="panel" label="Results" value={tab} onChange={(v: typeof tab) => setTab(v)} options={[{ value: 'issues', label: `Issues (${audit.issues.length})` }, { value: 'scores', label: 'Dimensions' }, { value: 'viewports', label: `Sizes (${cap.shots.length})` }, ...(shot.layers ? [{ value: 'layers' as const, label: 'Layers' }] : []), ...(stShot ? [{ value: 'states' as const, label: 'States' }] : [])]} /></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
          {selElement ? <Inspector el={selElement} issues={audit.issues.filter((i) => (i.boxes[shot.device] ?? []).some((b) => overlaps(b, selElement.box)))} number={number} onPick={pick} onClose={() => setSelEl(null)} />
            : selIssue ? <IssueDetail i={selIssue} n={number(selIssue)} page={{ captureId: cap.id, title: cap.title, url: cap.url }} flash={flash} onClose={() => setSel(null)} onStudio={() => setStudio(true)} cap={cap} audit={audit} onFix={cap.snapshot || figma || cap.mode === 'url' ? () => { setFocusIssue(selIssue.id); setCanvas(true); } : null} labelFor={(d) => labelOf(cap.shots.find((s) => s.device === d) ?? shot)} />
            : tab === 'layers' && shot.layers ? <Layers key={shot.device} root={shot.layers} cap={cap} sel={layer?.id ?? null} onSel={setLayer} />
            : tab === 'states' && stShot ? <StatesPanel shot={stShot} onShow={(b) => { setSide(false); setDevice(stShot.device); setSelEl(null); setSel(null); setStateBox(b); }} />
            : tab === 'viewports' ? <Viewports audit={audit} current={shot.device} onPick={(d) => { setSide(false); setDevice(d); setF({ ...f, here: true }); setTab('issues'); }} />
            : tab === 'scores' ? <><Segmented label="Score view" value={scoreView} onChange={(v: 'dims' | 'areas') => setScoreView(v)} options={[{ value: 'dims', label: 'Dimensions' }, { value: 'areas', label: 'By check area' }]} /><div className="mt-2">{scoreView === 'dims' ? <DimensionsPanel dims={audit.dimensions} onRule={(r) => { const hit = audit.issues.find((i) => ruleId(i.id) === r); if (hit) pick(hit.id); }} /> : <><Segmented label="Score for" value={scoreScope} onChange={(v: 'page' | 'size') => setScoreScope(v)} options={[{ value: 'page', label: 'All sizes' }, { value: 'size', label: labelOf(shot) }]} /><div className="mt-2"><Scores audit={scoreScope === 'page' ? audit : { ...audit, scores: vp.scores }} onCat={(c) => { setF({ ...f, cat: c, here: scoreScope === 'size' }); setTab('issues'); }} /></div></>}</div></>
            : <IssueList issues={shown} all={audit.issues.length} f={f} setF={setF} number={number} onPick={pick} device={shot.device} missed={{ captureId: cap.id, url: cap.url, flash }} page={{ captureId: cap.id, title: cap.title, url: cap.url, issues: audit.issues }} />}
        </div>
      </aside>
      {canvas && <DesignCanvas cap={cap} audit={audit} initialDevice={shot.device} focusIssue={focusIssue ?? undefined} flash={flash} onClose={() => { setCanvas(false); setFocusIssue(null); }} onAdded={onAdded} />}
      {opt && !cap.variant && <OptimiseLive cap={cap} audit={audit} onClose={() => setOpt(false)} onAdded={(c) => { onAdded(c); }} />}
      {opt && cap.variant && base && <Modal title="Original vs optimised (live, measured)" size="full" onClose={() => setOpt(false)}><Compare before={base} beforeAudit={auditPage(base)} after={cap} /></Modal>}
      {studio && <CaptureStudio capture={cap} onClose={() => setStudio(false)} onCreate={(p) => { setStudio(false); navigate('design'); setTimeout(() => window.dispatchEvent(new CustomEvent(CREATE_EVENT, { detail: p })), 120); flash('Design created in Paywall Studio'); }} />}
    </div>
  );
}

function PageHeader({ cap, audit, onStudio }: { cap: Capture; audit: PageAudit; onStudio: () => void }) {
  // Warnings stand out; the full list of what this audit can't see is one click away.
  const notes = audit.limits.filter((l) => /open tab|were captured|keyboard pass|couldn’t be captured|missing|Not imported|left out/i.test(l));
  return (
    <div className="flex-none border-b border-border bg-card-2 px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><strong className="text-foreground">{audit.title}</strong>{cap.mode === 'figma' ? <span className="text-muted-foreground">Figma · {cap.figma?.fileName}{cap.figma?.page ? ` / ${cap.figma.page}` : ''}{cap.figma?.fileKey && <> · <a className="text-primary-text underline" href={audit.url} target="_blank" rel="noreferrer">open in Figma</a></>}</span> : <span className="text-muted-foreground">{audit.url.replace(/^https?:\/\//, '')}</span>}<span className="rounded bg-ink-200/70 px-1.5 text-2xs">{PAGE_TYPE_LABEL[audit.pageType]}</span><span className="text-2xs text-muted-foreground">({audit.pageTypeReason}) · {cap.mode === 'figma' ? 'exported' : 'captured'} {new Date(cap.capturedAt).toLocaleString()}{cap.hosted ? ' on a hosted browser' : ''}</span></div>
      {audit.specialised && <p className="mt-0.5 text-subtle-foreground">{audit.specialised.kind === 'checkout' ? 'Checkout' : 'Pricing or paywall'} detected: the specialised module ran ({audit.specialised.summary}). <button type="button" onClick={onStudio} className="font-medium text-primary-text underline">Original vs optimised, or open in Paywall Studio</button></p>}
      {notes.length > 0 && <ul className="mt-0.5 text-xs text-warning-text">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <details className="mt-0.5 text-xs text-subtle-foreground"><summary className="cursor-pointer">What this audit can’t see ({audit.limits.length + (cap.hosted ? 1 : 0)})</summary><ul className="list-disc pl-4">{[...(cap.hosted ? [HOSTED_NOTE] : []), ...audit.limits].map((l) => <li key={l}>{l}</li>)}</ul></details>
    </div>
  );
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function Canvas({ shot, issues, number, fold, marks, sel, onSel, inspect, elements, selEl, onSelEl, fitOnly, fixedScale, hl, onPoint }: { shot: Shot; issues: Issue[]; number: (i: Issue) => number; fold: number; marks: boolean; sel: string | null; onSel: (id: string) => void; inspect?: boolean; elements?: PageElement[]; selEl?: string | null; onSelEl?: (id: string) => void; fitOnly?: boolean; fixedScale?: number; hl?: Box | null; onPoint?: (x: number, y: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.5);
  const [zoom, setZoom] = useState<number | null>(null); // null = fit to width
  const url = useMemo(() => URL.createObjectURL(shot.image), [shot.image]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => { const w = el.clientWidth - 32; if (w > 0) setFit(Math.min(1, w / shot.imageW)); };
    measure(); if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect();
  }, [shot.imageW]);
  const scale = fixedScale ?? zoom ?? fit;
  const S = (v: number) => v * scale;
  const here = issues.filter((i) => (i.boxes[shot.device] ?? []).length);
  const selIssue = issues.find((i) => i.id === sel);
  useEffect(() => { const b = selIssue?.boxes[shot.device]?.[0]; if (b && wrap.current) wrap.current.scrollTo?.({ top: Math.max(0, S(b.y) - 100), left: Math.max(0, S(b.x) - 60), behavior: 'smooth' }); }, [sel, shot.device]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (hl && wrap.current) wrap.current.scrollTo?.({ top: Math.max(0, S(hl.y) - 100), left: Math.max(0, S(hl.x) - 60), behavior: 'smooth' }); }, [hl?.x, hl?.y, shot.device]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pan by dragging the background.
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const down = (e: RPointerEvent) => { if ((e.target as HTMLElement).closest('button') || !wrap.current) return; drag.current = { x: e.clientX, y: e.clientY, l: wrap.current.scrollLeft, t: wrap.current.scrollTop }; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); };
  const move = (e: RPointerEvent) => { const d = drag.current; if (!d || !wrap.current) return; wrap.current.scrollLeft = d.l - (e.clientX - d.x); wrap.current.scrollTop = d.t - (e.clientY - d.y); };
  // A click without a drag picks the layer under the pointer (Figma frames).
  const up = (e: RPointerEvent) => { const d = drag.current; drag.current = null; if (!d || !onPoint || !page.current || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) return; const r = page.current.getBoundingClientRect(); const x = (e.clientX - r.left) / scale, y = (e.clientY - r.top) / scale; if (x >= 0 && y >= 0 && x <= shot.imageW && y <= shot.imageH) onPoint(x, y); };
  const box = (b: Box) => ({ left: S(b.x), top: S(b.y), width: Math.max(6, S(b.w)), height: Math.max(6, S(b.h)) });
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {!fitOnly && (
        <div className="absolute bottom-3 right-5 z-20 flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5 text-xs shadow">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.1, +(scale / 1.25).toFixed(3)))} className="h-7 w-7 rounded hover:bg-hover">−</button>
          <span className="w-12 text-center tabular-nums" aria-live="polite">{Math.round(scale * 100)}%</span>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(Math.min(3, +(scale * 1.25).toFixed(3)))} className="h-7 w-7 rounded hover:bg-hover">+</button>
          <button type="button" onClick={() => setZoom(null)} className={cx('h-7 rounded px-1.5 hover:bg-hover', zoom === null && 'font-semibold')}>Fit</button>
          <button type="button" onClick={() => setZoom(1)} className="h-7 rounded px-1.5 hover:bg-hover">100%</button>
        </div>
      )}
      <div ref={wrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }} className={cx(fixedScale ? 'p-0' : 'min-h-0 flex-1 overflow-auto bg-muted/50 p-4', !fitOnly && 'cursor-grab active:cursor-grabbing')}>
        <div ref={page} className={cx('relative shadow-frame', !fixedScale && 'mx-auto', onPoint && 'cursor-crosshair')} style={{ width: S(shot.imageW), height: S(shot.imageH) }}>
          <img src={url} alt={shot.frameName ? `Figma frame “${shot.frameName}”, ${shot.page.w}×${shot.page.h}` : `The page as captured at ${shot.width}×${shot.height}`} width={S(shot.imageW)} height={S(shot.imageH)} draggable={false} className="block select-none" />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-primary" style={{ top: S(fold) }}>{S(shot.imageW) >= 180 && <span className="absolute right-1 top-0.5 whitespace-nowrap rounded bg-primary px-1 text-2xs font-medium text-white">End of first screen</span>}</div>
          {hl && <div aria-hidden className="pointer-events-none absolute z-10 border-2 border-primary bg-accent-500/10" style={box(hl)}><span className="absolute -top-4 left-0 whitespace-nowrap rounded bg-primary px-1 text-2xs font-medium text-white">{Math.round(hl.w)}×{Math.round(hl.h)}</span></div>}
          {selIssue && (selIssue.boxes[shot.device] ?? []).map((b, k) => <div key={k} aria-hidden className={cx('pointer-events-none absolute rounded border-2', SEV[selIssue.severity].ring)} style={box(b)} />)}
          {inspect && onSelEl && [...(elements ?? [])].slice(0, 80).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).map((e) => <button key={e.id} type="button" aria-label={`Inspect ${e.kind}: ${e.label.slice(0, 40)}`} onClick={() => onSelEl(e.id)} className={cx('absolute rounded-sm border outline-none focus-visible:ring-2 focus-visible:ring-ring', selEl === e.id ? 'border-2 border-primary bg-accent-500/15' : 'border-dashed border-accent-400/70 hover:bg-primary/90/10')} style={box(e.box)} />)}
          {marks && (() => { const placed: { x: number; y: number }[] = []; return here.map((i) => { const b = i.boxes[shot.device][0]; const n = number(i);
            // Markers that would overlap step down, so each stays a separate 24px target (WCAG 2.5.8).
            const x = Math.max(0, Math.min(S(shot.imageW) - 24, S(b.x + b.w) - 12)); let y = Math.max(0, S(b.y) - 12);
            while (placed.some((p) => Math.abs(p.x - x) < 26 && Math.abs(p.y - y) < 26)) y += 26;
            placed.push({ x, y }); return <button key={i.id} type="button" aria-label={`${SEV[i.severity].label} ${n}: ${i.title}`} title={i.title} onClick={() => onSel(i.id)} className={cx('absolute z-10 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-2xs font-bold shadow ring-2 ring-white focus-visible:outline-none focus-visible:ring-ring', SEV[i.severity].dot, sel === i.id && 'scale-125')} style={{ left: x, top: y }}>{n}</button>; }); })()}
        </div>
      </div>
    </div>
  );
}

function Scores({ audit, onCat }: { audit: PageAudit; onCat: (c: AuditCategory) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Each category starts at 100 and loses points per issue (critical 30, major 15, minor 6). Categories with nothing to check are not scored. These are design-quality heuristics, not predictions of conversion.</p>
      <ul className="space-y-1.5">{audit.scores.map((s) => (
        <li key={s.id}><button type="button" onClick={() => onCat(s.id)} className="w-full rounded-md px-1 py-1 text-left hover:bg-hover">
          <span className="flex items-baseline justify-between"><span className="font-medium text-foreground">{s.label}</span>{s.score === null ? <span className="text-xs text-muted-foreground">Not assessed</span> : <span className={cx('font-semibold tabular-nums', scoreTone(s.score))}>{s.score}</span>}</span>
          {s.score !== null && <span aria-hidden className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-ink-200"><span className={cx('block h-full rounded-full', s.score >= 85 ? 'bg-success' : s.score >= 65 ? 'bg-warning' : 'bg-destructive')} style={{ width: `${s.score}%` }} /></span>}
          <span className="block text-2xs text-muted-foreground">{CATEGORIES.find((c) => c.id === s.id)!.criteria} · {s.issues} issue{s.issues === 1 ? '' : 's'}, {s.passes} passed · {s.measured} measured, {s.heuristic} judged</span>
          {NOT_ASSESSED[s.id] && <span className="block text-2xs italic text-muted-foreground">{NOT_ASSESSED[s.id]}</span>}
        </button></li>
      ))}</ul>
      {audit.passes.length > 0 && <details className="rounded-md border border-border p-2"><summary className="cursor-pointer font-medium">What passed ({audit.passes.length})</summary><ul className="mt-1 space-y-0.5 text-xs">{audit.passes.map((p) => <li key={p.id} className="flex gap-1.5"><span aria-hidden className="text-success-text">✓</span><span>{p.title} <span className="text-muted-foreground">· {CATEGORIES.find((c) => c.id === p.category)!.label}{p.measured ? ', measured' : ''}</span></span></li>)}</ul></details>}
    </div>
  );
}

function IssueList({ issues, all, f, setF, number, onPick, device, missed, page }: { issues: Issue[]; all: number; f: Filters; setF: (f: Filters) => void; number: (i: Issue) => number; onPick: (id: string) => void; device: string; missed?: { captureId: string; url: string; flash: (m: string) => void }; page?: { captureId: string; title: string; url: string; issues: Issue[] } }) {
  const sel = 'h-7 rounded border border-border bg-card px-1 text-xs';
  const project = useActiveProject();
  useAccuracy();
  const ctx = { outcome: project.outcome, device: project.device };
  // Fix these first: only on the unfiltered list, from every finding on the page.
  const unfiltered = f.cat === 'all' && f.kind === 'all' && f.effort === 'all' && f.impact === 'all' && !f.here && f.sev.size === Object.keys(SEV).length;
  const picks = page && unfiltered ? fixFirst(page.issues.filter((i) => !i.experimental).map((i) => fromAuditIssue(i, page)), ctx) : [];
  // Checks measured below the accuracy bar are listed apart, so the main list is the one to trust.
  const main = issues.filter((i) => !i.experimental), low = issues.filter((i) => i.experimental);
  const row = (i: Issue) => (
        <li key={i.id}><button type="button" data-rule={ruleId(i.id)} onClick={() => { track('finding_opened', { from: 'list', basis: i.measured ? 'measured' : 'judged', sample: !!page && isSampleCapture(page.captureId) }); onPick(i.id); }} className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-hover">
          <span className={cx('mt-0.5 flex h-5 min-w-5 flex-none items-center justify-center rounded-full text-2xs font-bold', SEV[i.severity].dot)}>{number(i)}</span>
          <span className="min-w-0 flex-1"><span className="sr-only">{SEV[i.severity].label}: </span><span className="font-medium text-foreground">{i.title}</span>{missed && <> <CommentCount kind="finding" id={findingKey(missed.captureId, i.id)} /></>}
            <span className="block text-2xs text-muted-foreground">{CATEGORIES.find((c) => c.id === i.category)!.label} · {i.measured ? 'Measured' : 'Judged'} · effort {LEVEL[i.effort].toLowerCase()} · impact {LEVEL[i.impact].toLowerCase()} · {i.scope === 'page' ? 'all sizes' : i.devices.length === 1 ? `at ${i.devices.length} size` : `at ${i.devices.length} sizes`}{i.devices.includes(device) && !(i.boxes[device] ?? []).length && i.scope !== 'page' ? ' · not marked on this size' : ''}</span>
          </span>
          <TrustChip rule={ruleId(i.id)} className="mt-0.5 hidden flex-none sm:inline-flex" />
        </button></li>
  );
  return (
    <div className="space-y-2">
      <fieldset className="grid grid-cols-2 gap-1.5 text-xs"><legend className="sr-only">Filter issues</legend>
        <label className="flex flex-col gap-0.5">Category<select className={sel} value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value as Filters['cat'] })}><option value="all">All categories</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="flex flex-col gap-0.5">Finding type<select className={sel} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Filters['kind'] })}><option value="all">Measured and judged</option><option value="measured">Measured only</option><option value="heuristic">Judged only</option></select></label>
        <label className="flex flex-col gap-0.5">Effort<select className={sel} value={f.effort} onChange={(e) => setF({ ...f, effort: e.target.value as Filters['effort'] })}><option value="all">Any effort</option><option value="low">Low effort</option><option value="medium">Medium effort</option><option value="high">High effort</option></select></label>
        <label className="flex flex-col gap-0.5">Impact<select className={sel} value={f.impact} onChange={(e) => setF({ ...f, impact: e.target.value as Filters['impact'] })}><option value="all">Any impact</option><option value="high">High impact</option><option value="medium">Medium impact</option><option value="low">Low impact</option></select></label>
        <label className="col-span-2 flex min-h-[24px] items-center gap-1.5"><input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={f.here} onChange={(e) => setF({ ...f, here: e.target.checked })} />Only issues at this size</label>
        <div className="col-span-2 flex flex-wrap gap-x-2">{(Object.keys(SEV) as Severity[]).map((s) => <label key={s} className="flex min-h-[24px] items-center gap-1"><input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={f.sev.has(s)} onChange={(e) => { const n = new Set(f.sev); if (e.target.checked) n.add(s); else n.delete(s); setF({ ...f, sev: n }); }} />{SEV[s].label}</label>)}</div>
      </fieldset>
      <p className="text-xs text-muted-foreground">{issues.length} of {all} issues · most severe and most impactful first</p>
      {picks.length > 0 && page && <FixFirstList picks={picks} where="page" ctx={ctx} sample={isSampleCapture(page.captureId)} onOpen={(fd) => onPick(fd.rule)} />}
      <ul className="space-y-1">{main.map(row)}</ul>
      {low.length > 0 && (
        <details className="rounded-md border border-border p-2">
          <summary className="cursor-pointer text-xs font-medium text-subtle-foreground">Lower-confidence findings ({low.length})</summary>
          <p className="mt-1 text-2xs text-muted-foreground">These checks were right less than 90% of the time when people labelled them, so they don’t count in scores. Treat them as hints.</p>
          <ul className="mt-1 space-y-1">{low.map(row)}</ul>
        </details>
      )}
      {missed && <ReportMissed captureId={missed.captureId} url={missed.url} flash={missed.flash} />}
    </div>
  );
}

/** Fix and re-check, on the finding itself: the canvas opens on its element; the re-check captures the page
 *  again (with the canvas edits applied) and records whether this rule still fires. */
/** Team review: the same comment thread as in Decisions (one key per finding), or how to start one. */
function FindingComments({ id, flash }: { id: string; flash: (m: string) => void }) {
  const project = useActiveProject();
  useCloud();
  if (syncOf(project.id)) return <CommentThread kind="finding" id={id} flash={flash} />;
  return <p className="text-2xs text-muted-foreground">To discuss this finding with your team, <button type="button" className="font-medium text-primary-text underline" onClick={() => openShare('team')}>share the project</button>; comments then appear here and in Decisions.</p>;
}

function FindingActions({ issue, cap, audit, onFix, flash, onStudio }: { issue: Issue; cap: Capture; audit: PageAudit; onFix: (() => void) | null; flash: (m: string) => void; onStudio: () => void }) {
  // A finding about the main button or the pricing opens the studio that designs it.
  const studio = studioFor(issue, cap, audit);
  const project = useActiveProject();
  const last = useRecheck(findingKey(cap.id, issue.id));
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [err, setErr] = useState('');
  const why = cannotRecheck(cap, !!project.sample);
  const edits = cap.snapshot ? live(loadDoc(cap.id)).length : 0;
  const run = async () => {
    track('finding_action', { action: 'recheck', sample: isSampleCapture(cap.id) });
    setBusy(true); setErr('');
    try { const r = await recheck(cap, audit, issue, setProgress); flash(r.status === 'fixed' ? 'Re-checked: this finding no longer appears' : 'Re-checked: still found'); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  return (
    <section aria-label="Fix and re-check" className="space-y-1.5 rounded-lg border border-border bg-card-2 p-2">
      <div className="flex flex-wrap gap-1.5">
        {onFix && <Btn size="xs" variant="primary" onClick={() => { track('finding_action', { action: 'fix', sample: isSampleCapture(cap.id) }); onFix(); }}>Fix on the page</Btn>}
        {studio?.kind === 'cta' && <Btn size="xs" variant="outline" title={`Opens “${studio.button.label}” in CTA Studio with its label, colours and size as captured at ${studio.device.replace(/^\D/, '')}px`} onClick={() => { window.dispatchEvent(new CustomEvent(OPEN_CTA_EVENT, { detail: ctaProjectFrom(studio.button, cap.title, issue.title) })); }}>Open in CTA Studio</Btn>}
        {studio?.kind === 'paywall' && <Btn size="xs" variant="outline" title="Rebuild the pricing from this capture as an editable design in Paywall & Checkout, or compare original and optimised" onClick={onStudio}>Open in Paywall Studio</Btn>}
        <Btn size="xs" variant="outline" disabled={!!why || busy} onClick={() => void run()} title={why ?? `Captures the page again${edits ? ` with your ${edits} canvas edit${edits === 1 ? '' : 's'} applied` : ''} and checks this rule`}>{busy ? 'Re-checking…' : 'Re-check'}</Btn>
      </div>
      {why ? <p className="text-2xs text-muted-foreground">{why}</p>
        : !last && !busy && <p className="text-2xs text-muted-foreground">{onFix ? 'Fix opens the design canvas on this element. ' : ''}Re-check captures the page again{edits ? ` with your ${edits} canvas edit${edits === 1 ? '' : 's'} applied` : ''} and runs this rule.</p>}
      {busy && <p role="status" className="text-2xs text-subtle-foreground">{progress || 'Starting…'}</p>}
      {err && <p role="alert" className="text-2xs text-destructive-text">{err}</p>}
      {last && !busy && (
        <div role="status" data-testid="recheck-result" className={cx('rounded-md border p-2 text-xs', last.status === 'fixed' ? 'border-success-200 bg-success-50 text-success-text' : 'border-warning-200 bg-warning-50 text-warning-text')}>
          <p className="font-semibold">{last.status === 'fixed' ? 'Fixed: no longer found' : 'Still found'} <span className="font-normal">· re-checked {new Date(last.at).toLocaleString()}</span></p>
          <p className="mt-0.5 text-foreground">Before: {last.before.evidence[0] ?? last.before.devices.join(', ')}{last.status === 'still' && last.after.evidence[0] ? <><br />After: {last.after.evidence[0]}</> : null}</p>
          <p className="mt-0.5 text-subtle-foreground">Overall {last.overall[0] ?? '–'} → {last.overall[1] ?? '–'} · {last.edits ? `${last.edits} canvas edit${last.edits === 1 ? '' : 's'} applied` : 'the live page as it is'} · measured{last.route === 'hosted' ? ' on a hosted browser' : ''}</p>
        </div>
      )}
    </section>
  );
}

function IssueDetail({ i, n, page, flash, onClose, onStudio, labelFor, cap, audit, onFix }: { i: Issue; n: number; page: { captureId: string; title: string; url: string }; flash: (m: string) => void; onClose: () => void; onStudio: () => void; labelFor: (d: string) => string; cap: Capture; audit: PageAudit; onFix: (() => void) | null }) {
  useEffect(() => { markFindingRead(activeProjectId()); }, []);
  return (
    <div className="space-y-2.5">
      <button type="button" onClick={onClose} className="text-xs font-medium text-primary-text underline">← All issues</button>
      <h3 className="flex items-start gap-2 text-base font-semibold"><span className={cx('mt-0.5 flex h-5 min-w-5 flex-none items-center justify-center rounded-full text-2xs font-bold', SEV[i.severity].dot)}>{n}</span>{i.title}</h3>
      <div className="flex flex-wrap gap-1 text-2xs"><span className={cx('rounded px-1.5 py-px font-medium', SEV[i.severity].chip)}>{SEV[i.severity].label}</span><span className="rounded bg-muted px-1.5 py-px">{CATEGORIES.find((c) => c.id === i.category)!.label}</span><EvidenceTag kind={i.measured ? 'measured' : 'judged'} className="text-2xs" /><TrustChip rule={ruleId(i.id)} /></div>
      <FindingActions issue={i} cap={cap} audit={audit} onFix={onFix} flash={flash} onStudio={onStudio} />
      <TicketMenu finding={fromAuditIssue(i, { captureId: cap.id, title: page.title, url: cap.url })} />
      <FindingComments id={findingKey(cap.id, i.id)} flash={flash} />
      {(() => { const c = issueCard(i, { sizeLabel: labelFor, precision: precisionOf(ruleId(i.id)) }); return <>
        <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border p-2 text-xs">
          <div><dt className="text-muted-foreground">Priority</dt><dd className="font-semibold text-foreground">{c.priority}</dd></div>
          <div><dt className="text-muted-foreground">Confidence</dt><dd className="font-semibold text-foreground">{c.confidence.level}</dd></div>
          <div><dt className="text-muted-foreground">Effort</dt><dd className="font-semibold text-foreground">{c.implementation.effort}</dd></div>
        </dl>
        <Block title="Issue">{i.problem}</Block>
        <Block title="Location">{c.location}</Block>
        <Block title="Evidence"><ul className="list-disc pl-4">{c.evidence.map((e) => <li key={e}>{e}</li>)}</ul></Block>
        <Block title="Impact">{c.impact} <span className="text-muted-foreground">{i.estimate}</span>{c.dimensions.length > 0 && <span className="mt-1 block text-xs text-muted-foreground">Counts in: {c.dimensions.join(', ')}</span>}</Block>
        <Block title="Recommendation">{i.recommendation}</Block>
        <Block title="Implementation">{c.implementation.how} <span className="text-muted-foreground">Who: {c.implementation.who}.</span></Block>
        <Block title="Why this confidence">{c.confidence.why}</Block>
        <Block title="Validation">{c.validation}</Block>
      </>; })()}
      {i.module && <Block title="From module">{i.module} <button type="button" onClick={onStudio} className="ml-1 font-medium text-primary-text underline">Open original vs optimised</button></Block>}
      <Block title="Is this finding right?"><LabelFinding rule={i.id} captureId={page.captureId} url={page.url} title={i.title} /></Block>
      <Block title="Decision"><DecideButton finding={fromAuditIssue(i, { ...page, projectId: activeProjectId() })} flash={flash} /></Block>
    </div>
  );
}

function Inspector({ el, issues, number, onPick, onClose }: { el: PageElement; issues: Issue[]; number: (i: Issue) => number; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <div className="space-y-2">
      <button type="button" onClick={onClose} className="text-xs font-medium text-primary-text underline">← All issues</button>
      <h3 className="text-base font-semibold">{({ cta: 'Main button', button: 'Button', headline: 'Headline', price: 'Price', plan: 'Plan card', field: 'Form field', checkbox: 'Checkbox', text: 'Text', overlay: 'Fixed layer' } as const)[el.kind]}: “{el.label.slice(0, 60)}”</h3>
      <table className="w-full text-xs"><tbody>{el.props.map(([k, v]) => <tr key={k} className="border-t border-border"><th scope="row" className="w-28 py-1 pr-2 text-left font-medium text-subtle-foreground">{k}</th><td className="py-1">{v}</td></tr>)}<tr className="border-t border-border"><th scope="row" className="py-1 pr-2 text-left font-medium text-subtle-foreground">Position</th><td>{Math.round(el.box.x)}, {Math.round(el.box.y)} · {Math.round(el.box.w)}×{Math.round(el.box.h)}px</td></tr></tbody></table>
      <Block title={issues.length ? `Issues here (${issues.length})` : 'Assessment'}>{issues.length ? <ul className="space-y-1">{issues.map((i) => <li key={i.id}><button type="button" data-rule={ruleId(i.id)} onClick={() => onPick(i.id)} className="text-left"><span className={cx('mr-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full text-2xs font-bold', SEV[i.severity].dot)}>{number(i)}</span><span className="font-medium underline">{i.title}</span><span className="block text-subtle-foreground">{i.recommendation}</span></button></li>)}</ul> : 'No issues were found on this element by the checks that ran.'}</Block>
    </div>
  );
}
const Block = ({ title, children }: { title: string; children: ReactNode }) => <section><h4 className="text-xs font-semibold text-subtle-foreground">{title}</h4><div className="mt-0.5 text-foreground">{children}</div></section>;

/** Sizes grouped by device type, each with its own score; plus side by side. */

/** Several sizes next to each other at one scale, so their real proportions compare. */
function SideBySide({ shots, all, chosen, onChosen, scale, onScale, viewports, render }: { shots: Shot[]; all: Shot[]; chosen: Set<string>; onChosen: (s: Set<string>) => void; scale: number | null; onScale: (v: number | null) => void; viewports: ViewportScore[]; render: (s: Shot, scale: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.2);
  const total = shots.reduce((n, s) => n + s.imageW, 0) + 24 * Math.max(0, shots.length - 1);
  useEffect(() => { const el = ref.current; if (!el) return; const m = () => { const w = el.clientWidth - 32; if (w > 0 && total > 0) setFit(Math.min(1, Math.max(0.25, w / total))); }; m(); if (typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect(); }, [total]);
  const sc = scale ?? fit;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card px-3 py-1 text-xs">
        <span className="font-medium text-subtle-foreground">Compare</span>
        {[...all].sort((a, b) => a.width - b.width).map((s) => <label key={s.device} className="flex min-h-[24px] items-center gap-1"><input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={chosen.has(s.device)} onChange={(e) => { const n = new Set(chosen); if (e.target.checked) n.add(s.device); else n.delete(s.device); onChosen(n); }} />{sizeLabel(s)}</label>)}
        <span className="ml-auto flex items-center gap-1">Same scale for all (scroll sideways): <strong className="tabular-nums">{Math.round(sc * 100)}%</strong>
          <button type="button" aria-label="Smaller" onClick={() => onScale(Math.max(0.05, +(sc / 1.25).toFixed(3)))} className="h-6 w-6 rounded border border-border">−</button>
          <button type="button" aria-label="Larger" onClick={() => onScale(Math.min(1, +(sc * 1.25).toFixed(3)))} className="h-6 w-6 rounded border border-border">+</button>
          <button type="button" onClick={() => onScale(null)} className="h-6 rounded border border-border px-1.5">Fit</button></span>
      </div>
      <div ref={ref} className="min-h-0 flex-1 overflow-auto bg-muted/50 p-4">
        <div className="flex items-start gap-6">
          {[...shots].sort((a, b) => a.width - b.width).map((s) => { const v = viewports.find((x) => x.device === s.device); return (
            <section key={s.device} aria-label={`${sizeLabel(s)} capture`} className="flex-none">
              <h3 className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold" style={{ width: Math.max(90, s.imageW * sc) }}><span className="truncate">{sizeLabel(s)}</span>{v?.score != null && <span className={scoreTone(v.score)}>{v.score}</span>}</h3>
              {render(s, sc)}
            </section>); })}
        </div>
      </div>
    </div>
  );
}

function Viewports({ audit, current, onPick }: { audit: PageAudit; current: string; onPick: (d: string) => void }) {
  const rows = [...audit.viewports].sort((a, b) => a.width - b.width);
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Each size was loaded and rendered at its own width. Scores count the issues found at that size plus the page-wide ones (page code, loading). Heuristic, like the overall score.</p>
      <table className="w-full text-xs"><thead><tr className="text-left text-2xs text-muted-foreground"><th scope="col" className="font-medium">Size</th><th scope="col" className="font-medium">Score</th><th scope="col" className="font-medium">Main button in first screen</th><th scope="col" className="font-medium">Issues</th></tr></thead>
        <tbody>{rows.map((v) => (
          <tr key={v.device} className={cx('border-t border-border', v.device === current && 'bg-primary-soft/50')}>
            <th scope="row" className="py-1 text-left font-medium"><button type="button" onClick={() => onPick(v.device)} className="text-left underline decoration-ink-300">{v.label}</button><span className="block text-2xs font-normal text-muted-foreground">{v.width}×{v.height}{v.overflow ? ' · scrolls sideways' : ''}{v.usedWidth !== null && v.width >= 1280 ? ` · content uses ${v.usedWidth}% of width` : ''}</span></th>
            <td className={cx('font-semibold tabular-nums', v.score !== null && scoreTone(v.score))}>{v.score ?? '–'}</td>
            <td>{v.ctaInFirstScreen === null ? 'No main button' : v.ctaInFirstScreen ? 'Yes' : <span className="text-destructive-text">No</span>}</td>
            <td className="tabular-nums"><span className="text-destructive-text">{v.counts.critical + v.counts.major}</span> / {v.counts.minor + v.counts.info}</td>
          </tr>))}</tbody></table>
      <p className="text-2xs text-muted-foreground">Issues: critical and major / minor and notes.</p>
    </div>
  );
}
