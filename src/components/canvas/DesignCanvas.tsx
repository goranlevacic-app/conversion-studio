// The design canvas: an editable copy of a captured page (or a Figma frame rebuilt from its layers) at a
// real device size. Select elements on the page or in the layer tree, change their styles, text, size and
// position, and see measured values and the audit's findings for the selected element. Every change is
// listed (element, property, before, after), can be undone, saved as a named version, exported as CSS, and,
// for live pages, measured for real by capturing the live page again with the changes applied.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { capturePage, saveCapture, presetOf, customSize, DEVICE_SIZES, sizeLabel, type Capture, type LayerNode } from '../../live/capture';
import { auditPage, CATEGORIES, type Issue, type PageAudit } from '../../audit/engine';
import { extensionAtLeast, EXTENSION_ZIP } from '../../live/extension';
import { PUBLIC_URL } from '../../lib/share';
import { apply, canRedo, canUndo, canvasCss, changeList, effective, handoffCss, live, loadDoc, redo, restoreVersion, saveDoc, saveVersion, addIteration, combineVersions, type Iteration, toEdits, undo, type CanvasDoc, type Op } from '../../canvas/model';
import { checksFor, findingsOn, layerLabel, measure, ROLE_LABEL, tokensOf, toHex, type Measures, type Tokens } from '../../canvas/measure';
import { EDIT_STYLE_ID, layersToSnapshot, prepareHtml } from '../../canvas/snapshot';
import { renderScene } from '../../figma/render';
import { FidelityPanel, fidelitySummary } from './Fidelity';
import { figmaEdits, figmaPayload } from '../../canvas/figma';
import { Compare } from '../audit/OptimiseLive';
import { LayerOverlay, LayerToggles, AnalysisPanel, type Scan } from './Analysis';
import { scanA11y, scanSpacing, scanHierarchy, predictAttention, type LayerId } from '../../canvas/layers';
import { fixFor } from '../../canvas/fixes';
import { Btn, Modal, Segmented, cx } from '../ui';
import { captureAnywhere, captureRoute, sizesOf } from '../../live/captureAnywhere';
import { analyseAll, diffSnapshots, type Snapshot } from '../../intel/reanalyse';
import { buildProposals, type Proposal } from '../../intel/proposals';
import { SectionsList, IssuesList, SystemSummary, IntelPanel, ImpactPanel, type ProposalState } from './CanvasIntel';

type Tab = 'properties' | 'component' | 'intel' | 'impact' | 'analysis' | 'changes' | 'versions';
type LeftTab = 'layers' | 'sections' | 'issues' | 'system';
const CONTEXT_KEY = (cap: string) => `conversion-studio/intel/context/v1/${cap}`;
const PROPOSALS_KEY = (doc: string) => `conversion-studio/canvas/proposals/v1/${doc}`;
const readJson = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null'); return v ?? d; } catch { return d; } };
type Source = { html: string; map: string[]; width: number; height: number; kind: 'live' | 'figma'; frame?: { id: string; name: string; root: LayerNode } };

export function DesignCanvas({ cap: first, audit: firstAudit, onClose, onAdded, flash, initialDevice, focusIssue }: { cap: Capture; audit: PageAudit; onClose: () => void; onAdded: (c: Capture) => void; flash: (m: string) => void; initialDevice?: string; /** Open on this finding: its size, its element selected, findings shown. */ focusIssue?: string }) {
  // Following links: each linked page is captured, added to Pages and opened here; `trail` leads back.
  const [trail, setTrail] = useState<Capture[]>([]);
  const [cap, setCap] = useState(first);
  const audit = useMemo(() => (cap.id === first.id ? firstAudit : auditPage(cap)), [cap]); // eslint-disable-line react-hooks/exhaustive-deps
  const figma = cap.mode === 'figma';
  const [current, setCurrent] = useState(cap);
  useEffect(() => { setCurrent(cap); }, [cap]);
  const frames = figma ? cap.shots.filter((s) => s.layers) : [];
  const focusDevice = focusIssue ? firstAudit.issues.find((i) => i.id === focusIssue)?.devices.find((d) => (figma ? frames.some((s) => s.device === d) : true)) : undefined;
  const [frameDevice, setFrameDevice] = useState(frames.find((s) => s.device === (focusDevice ?? initialDevice))?.device ?? frames[0]?.device);
  const source: Source | null = useMemo(() => {
    if (figma) { const s = frames.find((x) => x.device === frameDevice); if (!s?.layers) return null; const r = s.scene ? renderScene(s.scene, { pinned: new Set(s.fidelity?.pinned.map((p) => p.id) ?? []) }) : layersToSnapshot(s.layers); return { ...r, kind: 'figma', frame: { id: s.frameId ?? s.layers.id, name: s.frameName ?? cap.title, root: s.layers } }; }
    const sn = current.snapshot; if (!sn) return null;
    return { html: sn.html, map: sn.map, width: sn.width, height: 900, kind: 'live' };
  }, [current.snapshot, frameDevice]); // eslint-disable-line react-hooks/exhaustive-deps
  const docKey = figma ? `${cap.id}:${frameDevice}` : cap.id;
  const [following, setFollowing] = useState<{ url: string; progress: string } | null>(null), [followErr, setFollowErr] = useState('');
  const follow = async (url: string) => {
    setFollowErr(''); setFollowing({ url, progress: 'Starting…' });
    try {
      const next = await captureAnywhere(url, sizesOf(cap.shots), (t) => setFollowing({ url, progress: t }));
      onAdded(next); setTrail((t) => [...t, cap]); setCap(next);
      flash(`Opened ${next.title}. It is also in Pages.`);
    } catch (e) { setFollowErr((e as Error).message); } finally { setFollowing(null); }
  };
  const back = () => { const prev = trail[trail.length - 1]; if (!prev) return; setTrail((t) => t.slice(0, -1)); setCap(prev); };
  const bar = (trail.length > 0 || following || followErr) && (
    <div className="mb-1.5 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card-2 px-2 py-1 text-xs">
      {trail.length > 0 && <Btn size="xs" variant="ghost" onClick={back}>← Back to {trail[trail.length - 1].title}</Btn>}
      {following && <span role="status" className="text-subtle-foreground">Capturing {following.url.replace(/^https?:\/\//, '')}: {following.progress}</span>}
      {followErr && <span role="alert" className="text-destructive-text">{followErr}</span>}
    </div>
  );
  if (!source) return <Modal title="Design canvas" size="xl" onClose={onClose}>{bar}<NoSnapshot cap={current} onTaken={(c) => setCurrent(c)} /></Modal>;
  return (
    <Modal title={`Design canvas · ${cap.title}`} size="full" onClose={onClose}>
      {bar}
      <Editor key={docKey} docKey={docKey} cap={current} audit={audit} source={source} flash={flash} onAdded={onAdded}
        frames={figma ? frames.map((s) => ({ id: s.device, label: s.frameName ?? sizeLabel(s) })) : null} frame={frameDevice} onFrame={setFrameDevice}
        onFollow={figma || following ? undefined : (url) => void follow(url)} focus={cap.id === first.id ? focusIssue : undefined} focusDevice={focusDevice} />
    </Modal>
  );
}

/** The selected element is (inside) a link to another page: offer to capture it and open it here. */
function LinkOut({ el, base, onFollow }: { el: Element | null; base: string; onFollow?: (url: string) => void }) {
  const a = el?.closest('a[href]');
  if (!a) return null;
  let url: URL;
  try { url = new URL(a.getAttribute('href') ?? '', base); } catch { return null; }
  const here = (() => { try { const b = new URL(base); return b.origin === url.origin && b.pathname === url.pathname; } catch { return false; } })();
  if (!/^https?:$/.test(url.protocol) || here) return null;
  const route = captureRoute();
  return (
    <div className="mb-2 rounded-md border border-border bg-card-2 p-2 text-xs">
      <p className="text-subtle-foreground">Links to <span className="break-all font-medium text-foreground">{url.href.replace(/^https?:\/\//, '')}</span></p>
      {onFollow && route ? <Btn size="xs" variant="outline" className="mt-1.5" onClick={() => onFollow(url.href)}>{route === 'hosted' ? 'Capture that page (hosted) and open it' : 'Capture that page and open it'}</Btn>
        : !route ? <p className="mt-1 text-muted-foreground">Install the Reader extension or sign in to follow links from the canvas.</p> : null}
    </div>
  );
}

function NoSnapshot({ cap, onTaken }: { cap: Capture; onTaken: (c: Capture) => void }) {
  const ok = extensionAtLeast(2, 7);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [err, setErr] = useState('');
  const take = async () => {
    setBusy(true); setErr('');
    try {
      const sizes = cap.shots.map((s) => (presetOf(s.device)?.width === s.width ? presetOf(s.device)! : customSize(s.width, s.height)));
      const c = await capturePage({ url: cap.url }, sizes, setProgress, { snapshot: true });
      if (!c.snapshot) throw new Error(c.snapshotError ?? 'The extension didn’t return an editable copy.');
      const next = { ...cap, snapshot: c.snapshot, ...(c.snapshots ? { snapshots: c.snapshots } : {}) };
      await saveCapture(next).catch(() => undefined); onTaken(next);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  return (
    <div className="space-y-2 text-sm">
      <p>This capture has no editable copy of the page. Captures made with Reader extension 2.8 keep one at every captured size (2.7 kept one at the widest size).</p>
      {cap.snapshotError && <p className="text-warning-text">When it was captured: {cap.snapshotError}</p>}
      {cap.mode !== 'url' ? <p>Pages audited from an already-open tab can be made editable by capturing their address again.</p> : null}
      {ok ? <Btn variant="primary" disabled={busy} onClick={() => void take()}>{busy ? 'Taking a copy…' : 'Take an editable copy now'}</Btn>
        : <p className="rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200">Install Reader extension 2.7: <a className="font-medium underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>download it</a>, unzip over the old folder and press reload in <code>chrome://extensions</code>.</p>}
      <p className="text-xs text-muted-foreground">The copy is today’s page, so it can differ from the screenshots if the page changed since.</p>
      {busy && <p role="status" className="text-subtle-foreground">{progress || 'Starting…'}</p>}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- the editor

interface Node { id: string; label: string; depth: number; kids: string[]; parent: string | null }

function Editor({ docKey, cap, audit, source, flash, onAdded, frames, frame, onFrame, onFollow, focus, focusDevice }: { docKey: string; cap: Capture; audit: PageAudit; source: Source; flash: (m: string) => void; onAdded: (c: Capture) => void; frames: { id: string; label: string }[] | null; frame?: string; onFrame: (d: string) => void; onFollow?: (url: string) => void; focus?: string; focusDevice?: string }) {
  const figma = source.kind === 'figma';
  const [doc, setDocState] = useState<CanvasDoc>(() => loadDoc(docKey));
  const setDoc = useCallback((f: (d: CanvasDoc) => CanvasDoc) => setDocState((d) => { const n = f(d); saveDoc(docKey, n); return n; }), [docKey]);
  const [size, setSize] = useState(() => {
    if (figma) return { id: 'frame', width: source.width, height: Math.min(source.height, 1400) };
    // Opened from a finding: start at a size it was found at, when that size was captured.
    const fw = focusDevice ? cap.shots.find((x) => x.device === focusDevice)?.width : undefined;
    const fp = fw ? DEVICE_SIZES.find((d) => d.width === fw) : undefined;
    if (fp) return { id: fp.id, width: fp.width, height: fp.height };
    const p = DEVICE_SIZES.find((d) => d.width === source.width);
    return p ? { id: p.id, width: p.width, height: p.height } : { id: 'custom', width: source.width, height: 900 };
  });
  const [sel, setSel] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('properties');
  const [ready, setReady] = useState(0);
  const [tick, setTick] = useState(0); // re-measure after edits, scrolling and resizing
  const [painted, setPainted] = useState(0); // counts writes of the edits into the copy (not scrolling)
  const [layers, setLayers] = useState<Set<LayerId>>(new Set());
  const [compare, setCompare] = useState(false);
  const [refMode, setRefMode] = useState<'off' | 'overlay' | 'difference'>('off');
  const [reportOpen, setReportOpen] = useState(false);
  const [scan, setScan] = useState<Scan>({});
  const frameRef = useRef<HTMLIFrameElement>(null);
  const origRef = useRef<HTMLIFrameElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.6);
  // Free zoom (null: fit to the space) and panning; a section can be isolated (dimmed around, zoomed to).
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hand, setHand] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isolated, setIsolated] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<LeftTab>(focus ? 'issues' : 'layers');
  // Design Intelligence: the original copy analysed once, the edited copy after each change, and the proposals.
  const [baseline, setBaseline] = useState<Snapshot | null>(null);
  const [current, setCurrentSnap] = useState<Snapshot | null>(null);
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false);
  const [snapAt, setSnapAt] = useState(-1); // the `painted` count the current analysis was taken at
  const [pstate, setPstateRaw] = useState<ProposalState>(() => readJson(PROPOSALS_KEY(docKey), {}));
  const setPstate = (f: (s: ProposalState) => ProposalState) => setPstateRaw((s) => { const n = f(s); try { localStorage.setItem(PROPOSALS_KEY(docKey), JSON.stringify(n)); } catch { /* storage off */ } return n; });
  const appliedOps = useRef(new Map<string, Op[]>());
  const origText = useRef(new Map<string, string>());
  // The copy shown: the one taken at this width when there is one (extension 2.8), else the widest. Edits are
  // kept against the widest copy's elements and translated through the live-page selectors both copies share.
  const view = useMemo(() => {
    if (figma) return source;
    const sn = Object.values(cap.snapshots ?? {}).find((x) => x.width === size.width);
    return sn && sn.width !== source.width ? { ...source, html: sn.html, map: sn.map, width: sn.width } : source;
  }, [size.width]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = useMemo(() => {
    if (view === source) return null;
    const baseBy = new Map(source.map.map((x, i) => [x, String(i)])), viewBy = new Map(view.map.map((x, i) => [x, String(i)]));
    return { toView: (b: string) => viewBy.get(source.map[Number(b)]) ?? null, toBase: (v: string) => baseBy.get(view.map[Number(v)]) ?? null };
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const toView = (b: string): string | null => (ids ? ids.toView(b) : b);
  const toBase = (v: string): string | null => (ids ? ids.toBase(v) : v);
  const srcDoc = useMemo(() => prepareHtml(view.html), [view.html]);
  useEffect(() => { origText.current.clear(); }, [view]);
  const win = () => frameRef.current?.contentWindow ?? null;
  const idoc = () => frameRef.current?.contentDocument ?? null;
  const elOf = (id: string) => { const v = toView(id); return v === null ? null : idoc()?.querySelector(`[data-cs-id="${v}"]:not([data-cs-dup])`) ?? null; };

  // Fit the device into the available space.
  useEffect(() => {
    const el = area.current; if (!el) return;
    const m = () => setFit(Math.min(1, (el.clientWidth - (compare ? 48 : 32)) / (size.width * (compare ? 2 : 1)), (el.clientHeight - 32) / size.height));
    m(); if (typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect();
  }, [size.width, size.height, compare]);

  // Write the current edits into the copy: CSS for styles and hiding, the DOM for text and duplicates.
  const render = useCallback(() => {
    const d = idoc(); if (!d) return;
    const eff = effective(live(doc));
    const st = d.getElementById(EDIT_STYLE_ID);
    if (st) st.textContent = canvasCss(ids ? new Map([...eff].flatMap(([k, v]) => { const t = toView(k); return t === null ? [] : [[t, v] as const]; })) : eff);
    d.querySelectorAll('[data-cs-dup]').forEach((e) => e.remove());
    // Figma text: the live text sits under Figma's glyph outlines; an edit to its words or type shows the live text instead.
    const target = (e: Element) => (e.classList.contains('cs-t') ? e.querySelector('.cs-tx') ?? e : e);
    for (const [id, orig] of origText.current) { const e = elOf(id); if (e && !eff.get(id)?.text) target(e).innerHTML = orig; }
    d.querySelectorAll('[data-cs-reflow]').forEach((e) => e.removeAttribute('data-cs-reflow'));
    for (const [id, s] of eff) {
      const e = elOf(id); if (!e) continue;
      if (e.classList.contains('cs-t') && (s.text !== undefined || Object.keys(s.styles).some((p) => /^(font|letter-spacing|line-height|width|height|text-transform|white-space|word-spacing)/.test(p)))) e.setAttribute('data-cs-reflow', '');
      if (s.text !== undefined && (e.children.length === 0 || e.classList.contains('cs-t'))) { const t = target(e); if (!origText.current.has(id)) origText.current.set(id, t.innerHTML); t.textContent = s.text; }
      if (s.duplicate) { const c = e.cloneNode(true) as Element; c.setAttribute('data-cs-dup', ''); c.removeAttribute('id'); e.after(c); }
    }
    setTick((t) => t + 1); setPainted((n) => n + 1);
  }, [doc, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) render(); }, [ready, render]);

  // Events inside the copy: hover, pick (shift adds), no navigation or form submission.
  useEffect(() => {
    const d = idoc(), w = win(); if (!d || !w || !ready) return;
    // The nearest element that also exists in the widest copy (edits are kept against that one).
    const target = (e: Event) => { for (let el = (e.target as Element | null)?.closest?.('[data-cs-id]') ?? null; el; el = el.parentElement?.closest('[data-cs-id]') ?? null) { if (el.hasAttribute('data-cs-dup')) continue; const b = toBase(el.getAttribute('data-cs-id')!); if (b !== null) return b; } return null; };
    const over = (e: Event) => setHover(target(e));
    const click = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); area.current?.focus({ preventScroll: true }); const id = target(e); if (!id) return; setSel((s) => (e.shiftKey ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id])); };
    const stop = (e: Event) => e.preventDefault();
    const moved = () => { setTick((t) => t + 1); const o = origRef.current?.contentWindow; if (o) o.scrollTo(w.scrollX, w.scrollY); };
    d.addEventListener('mouseover', over); d.addEventListener('click', click, true); d.addEventListener('submit', stop, true); d.addEventListener('auxclick', stop, true);
    w.addEventListener('scroll', moved, { passive: true });
    return () => { d.removeEventListener('mouseover', over); d.removeEventListener('click', click, true); d.removeEventListener('submit', stop, true); d.removeEventListener('auxclick', stop, true); w.removeEventListener('scroll', moved); };
  }, [ready, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTick((t) => t + 1); }, [size.width, size.height]);

  // The layer tree, built once the copy has loaded.
  const tree = useMemo(() => {
    const d = idoc(); const nodes = new Map<string, Node>(); if (!d?.body || !ready) return { nodes, root: null as string | null };
    const w = win()!;
    // Elements that exist only in this width's copy are skipped; their children join the nearest listed ancestor.
    const walk = (el: Element, depth: number, parent: string | null): string[] => {
      if (/^(SCRIPT|STYLE|LINK|META|TITLE|HEAD|BR|TEMPLATE)$/.test(el.tagName) || el.hasAttribute('data-cs-dup')) return [];
      const vid = el.getAttribute('data-cs-id'); if (vid === null) return [];
      const id = toBase(vid);
      if (depth > 0 && w.getComputedStyle(el).display === 'none' && !(id && effective(live(doc)).get(id)?.hide)) return [];
      if (id === null || nodes.has(id)) return Array.from(el.children).flatMap((c) => walk(c, depth, parent));
      const n: Node = { id, label: layerLabel(el), depth, kids: [], parent };
      nodes.set(id, n);
      for (const c of Array.from(el.children)) n.kids.push(...walk(c, depth + 1, id));
      return [id];
    };
    const root = walk(figma ? d.body.firstElementChild ?? d.body : d.body, 0, null)[0] ?? null;
    return { nodes, root };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // The analysis layers, recomputed after each change to the copy (not on scroll).
  const analysing = layers.size > 0 || tab === 'analysis';
  useEffect(() => {
    const d = idoc(), w = win(); if (!d || !w || !ready || !analysing) return;
    const id = requestAnimationFrame(() => {
      const opts = { mobile: size.width < 768, bodySize: tokensOf(d, w, 600).bodySize };
      setScan({
        ...(layers.has('a11y') || tab === 'analysis' ? { a11y: layers.has('a11y') || tab === 'analysis' ? scanA11y(d, w, opts) : undefined } : {}),
        ...(layers.has('spacing') ? { spacing: scanSpacing(d, w) } : {}),
        ...(layers.has('hierarchy') ? { hierarchy: scanHierarchy(d, w) } : {}),
        ...(layers.has('attention') ? { attention: predictAttention(d, w) } : {}),
      });
    });
    return () => cancelAnimationFrame(id);
  }, [painted, layers, analysing, size.width]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = useMemo<Tokens | null>(() => { const d = idoc(), w = win(); return d && w && ready ? tokensOf(d, w) : null; }, [ready, size.width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Measurements of the selection and positions for the outlines (recomputed on every tick).
  const primary = sel[sel.length - 1] ?? null;
  const rectOf = (id: string) => { const e = elOf(id); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const m: Measures | null = useMemo(() => { const e = primary ? elOf(primary) : null, w = win(); return e && w ? measure(e, w) : null; }, [primary, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Findings are marked on the captured sizes; they apply when the canvas is at a captured width.
  const shot = figma ? cap.shots.find((s) => s.device === frame) : cap.shots.find((s) => s.width === size.width);
  const shotFindings = useMemo(() => (shot ? audit.issues.flatMap((issue, k) => (issue.boxes[shot.device] ?? []).slice(0, 3).map((box) => ({ n: k + 1, issue, box }))) : []), [shot?.device]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Selects the element an analysis mark points at (a view id) and shows its checks. */
  const pick = (viewId: string) => { const b = toBase(viewId); if (b === null) { flash('That element exists only in this width’s copy, so it can’t be edited here.'); return; } setSel([b]); setTab('component'); };
  const nameOf = (viewId: string) => { const e = idoc()?.querySelector(`[data-cs-id="${viewId}"]`); return e ? layerLabel(e) : viewId; };
  /** Applies CSS fixes as one undo step (ids from the copy shown are translated to the widest copy's). */
  const fix = (items: { el: string; styles: Record<string, string> }[], label: string, viewIds = true) => {
    const ops: Op[] = [];
    for (const it of items) {
      const b = viewIds ? toBase(it.el) : it.el; if (b === null) continue;
      for (const [prop, value] of Object.entries(it.styles)) ops.push({ el: b, kind: 'style', prop, value, before: effective(live(doc)).get(b)?.styles[prop] ?? valueOf(b, prop) });
    }
    if (ops.length) { setDoc((d) => apply(d, ops)); flash(`${label}. Undo with Ctrl+Z.`); }
  };
  const onIt = useMemo(() => (m && shot ? findingsOn(m.box, audit.issues, shot.device) : []), [m, shot?.device]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from a finding ("Fix on the page"): show findings, scroll to the finding and select the smallest
  // element that covers it, so the fix starts on the right element.
  const focusDone = useRef(false);
  useEffect(() => {
    if (!focus || focusDone.current || !ready) return;
    const issue = audit.issues.find((i) => i.id === focus); if (!issue) return;
    focusDone.current = true;
    setLayers((l) => new Set([...l, 'findings']));
    const box = shot ? (issue.boxes[shot.device] ?? [])[0] : undefined;
    const d = idoc(), w = win();
    if (!box || !d || !w) { flash(issue.scope === 'page' ? 'This finding applies to the whole page: no single element to select.' : 'This finding isn’t tied to one element at this size.'); return; }
    w.scrollTo(0, Math.max(0, box.y - 80));
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    let best: Element | null = null, area = Infinity;
    d.querySelectorAll('[data-cs-id]:not([data-cs-dup])').forEach((e) => {
      const r = e.getBoundingClientRect(), x = r.left + w.scrollX, y = r.top + w.scrollY, a = r.width * r.height;
      if (cx >= x && cx <= x + r.width && cy >= y && cy <= y + r.height && a >= box.w * box.h * 0.5 && a < area) { area = a; best = e; }
    });
    const id = (best as Element | null)?.getAttribute('data-cs-id');
    if (id) pick(id);
    setTick((t) => t + 1);
  }, [ready, focus, shot?.device]); // eslint-disable-line react-hooks/exhaustive-deps

  const valueOf = (id: string, prop: string) => { const e = elOf(id), w = win(); if (!e || !w) return ''; return prop === 'text' ? (e.classList.contains('cs-t') ? e.querySelector('.cs-tx') ?? e : e).textContent ?? '' : w.getComputedStyle(e).getPropertyValue(prop); };
  const set = (prop: string, value: string) => {
    if (!sel.length) return;
    const ops: Op[] = sel.map((id) => (prop === 'text' ? { el: id, kind: 'text', value, before: origText.current.get(id) ?? valueOf(id, 'text') } : { el: id, kind: 'style', prop, value, before: effective(live(doc)).get(id)?.styles[prop] ?? valueOf(id, prop) }));
    setDoc((d) => apply(d, ops));
  };
  const act = (kind: 'hide' | 'duplicate') => { if (sel.length) setDoc((d) => apply(d, sel.map((id) => ({ el: id, kind })))); if (kind === 'hide') setSel([]); };
  const nudge = (dx: number, dy: number) => {
    if (!sel.length) return;
    const ops: Op[] = [];
    for (const id of sel) {
      const cur = effective(live(doc)).get(id)?.styles ?? {};
      const l = parseFloat(cur.left ?? '0') || 0, t = parseFloat(cur.top ?? '0') || 0;
      if (!cur.position) ops.push({ el: id, kind: 'style', prop: 'position', value: valueOf(id, 'position') === 'static' ? 'relative' : valueOf(id, 'position'), before: valueOf(id, 'position') });
      if (dx) ops.push({ el: id, kind: 'style', prop: 'left', value: `${l + dx}px`, before: cur.left ?? valueOf(id, 'left') });
      if (dy) ops.push({ el: id, kind: 'style', prop: 'top', value: `${t + dy}px`, before: cur.top ?? valueOf(id, 'top') });
    }
    setDoc((d) => apply(d, ops));
  };

  const scale = zoom ?? fit;
  const zoomTo = (z: number | null) => { const old = scale; const nz = z === null ? null : Math.max(0.1, Math.min(4, z)); setZoom(nz); setPan((p) => (nz === null ? { x: 0, y: 0 } : { x: p.x * (nz / old), y: p.y * (nz / old) })); };
  const zoomBy = (f: number) => zoomTo(scale * f);
  // Ctrl/⌘ + wheel zooms, over the canvas and inside the page copy.
  const zoomRef = useRef(zoomBy); zoomRef.current = zoomBy;
  useEffect(() => {
    const onWheel = (e: WheelEvent) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomRef.current(Math.exp(-e.deltaY * 0.002)); };
    const a = area.current, d = ready ? idoc() : null;
    a?.addEventListener('wheel', onWheel, { passive: false }); d?.addEventListener('wheel', onWheel, { passive: false });
    return () => { a?.removeEventListener('wheel', onWheel); d?.removeEventListener('wheel', onWheel); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const panDrag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const panning = hand || spaceHeld;
  /** Isolate a section: dim everything around it, scroll it to the top and zoom it to the available width. */
  const isolate = (viewId: string) => {
    const b = toBase(viewId); const e = idoc()?.querySelector(`[data-cs-id="${viewId}"]`), w = win(); if (b === null || !e || !w || !area.current) return;
    w.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + w.scrollY - 16));
    const r = e.getBoundingClientRect(); const z = Math.max(0.15, Math.min(2.5, (area.current.clientWidth - 48) / Math.max(40, r.width)));
    setZoom(z); setPan({ x: (size.width / 2 - (r.left + r.width / 2)) * z, y: 0 }); setIsolated(b); setSel([b]); setTick((t) => t + 1);
  };
  const exitIsolation = () => { setIsolated(null); setZoom(null); setPan({ x: 0, y: 0 }); };

  // Design Intelligence: the original copy (analysed once, off-screen) and the edited copy (after each change).
  const ctxInput = () => readJson(CONTEXT_KEY(cap.id), {});
  useEffect(() => {
    let stop = false; setBaseline(null);
    void import('../../figma/validate').then(({ inFrame }) => inFrame(srcDoc, size.width, size.height, (d, w) => analyseAll(d, w, audit, cap.url, ctxInput(), { focus: false })))
      .then((r) => { if (!stop) setBaseline(r); }).catch(() => { /* shown as not analysed */ });
    return () => { stop = true; };
  }, [srcDoc, size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const runAnalysis = () => {
    const d = idoc(), w = win(); if (!d || !w) return; setBusy(true);
    const at = painted;
    setTimeout(() => { try { setCurrentSnap(analyseAll(d, w, audit, cap.url, ctxInput(), { focus: false })); setSnapAt(at); } catch { /* keep the last result */ } setBusy(false); }, 20);
  };
  useEffect(() => { if (!ready || !auto) return; const t = setTimeout(runAnalysis, 600); return () => clearTimeout(t); }, [painted, auto, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const diff = useMemo(() => (baseline && current ? diffSnapshots(baseline, current) : null), [baseline, current]);
  const proposals = useMemo<Proposal[]>(() => { const d = idoc(), w = win(); try { return current && d && w ? buildProposals(d, w, current) : []; } catch { return []; } }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  const contains = (a: string, b: string) => { const d = idoc(); if (!d) return false; const x = d.querySelector(`[data-cs-id="${a}"]`), y = d.querySelector(`[data-cs-id="${b}"]`); return !!x && !!y && x.contains(y); };
  const applyAlt = (p: Proposal, altId: string) => {
    const alt = p.alternatives.find((a) => a.id === altId); if (!alt) return;
    const eff = effective(live(doc)); const ops: Op[] = []; const revert: { el: string; prop: string; value: string }[] = [];
    for (const it of alt.edits) { const b = toBase(it.el); if (b === null) continue; for (const [prop, value] of Object.entries(it.styles)) { const prev = eff.get(b)?.styles[prop]; ops.push({ el: b, kind: 'style', prop, value, before: prev ?? valueOf(b, prop) }); revert.push({ el: b, prop, value: prev ?? '' }); } }
    if (!ops.length) { flash('Those elements exist only in this width’s copy, so the alternative can’t be applied here.'); return; }
    setDoc((d) => apply(d, ops)); appliedOps.current.set(p.id, ops);
    setPstate((st) => ({ ...st, [p.id]: { status: 'applied', alt: alt.id, altLabel: alt.label, title: p.title, revert } as ProposalState[string] }));
    flash(`Applied “${alt.label}”. The design is re-analysed; see Impact. Undo with Ctrl+Z.`);
  };
  const revertAlt = (p: Proposal) => {
    const st = pstate[p.id] as (ProposalState[string] & { revert?: { el: string; prop: string; value: string }[] }) | undefined;
    if (st?.status === 'applied' && st.revert?.length) { const eff = effective(live(doc)); setDoc((d) => apply(d, st.revert!.map((r): Op => ({ el: r.el, kind: 'style', prop: r.prop, value: r.value, before: eff.get(r.el)?.styles[r.prop] ?? '' })))); flash(`Reverted “${st.altLabel}”.`); }
    setPstate((s0) => { const n = { ...s0 }; delete n[p.id]; return n; });
  };
  const rejectAlt = (p: Proposal) => setPstate((st) => ({ ...st, [p.id]: { status: 'rejected', title: p.title } }));
  const customise = (p: Proposal) => { const ids = p.els.map((v) => toBase(v)).filter((x): x is string => x !== null); if (ids.length) { setSel(ids.slice(0, 20)); setTab('properties'); } };
  // Drag the grip to move, the corner to resize (one undo step per drag).
  const drag = useRef<{ mode: 'move' | 'size'; x: number; y: number; w: number; h: number } | null>(null);
  const [ghost, setGhost] = useState<{ dx: number; dy: number; dw: number; dh: number } | null>(null);
  const startDrag = (mode: 'move' | 'size') => (e: RPointerEvent) => { if (!primary) return; e.preventDefault(); const r = rectOf(primary)!; drag.current = { mode, x: e.clientX, y: e.clientY, w: r.w, h: r.h }; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); setGhost({ dx: 0, dy: 0, dw: 0, dh: 0 }); };
  const moveDrag = (e: RPointerEvent) => { const g = drag.current; if (!g) return; const dx = (e.clientX - g.x) / scale, dy = (e.clientY - g.y) / scale; setGhost(g.mode === 'move' ? { dx, dy, dw: 0, dh: 0 } : { dx: 0, dy: 0, dw: dx, dh: dy }); };
  const endDrag = () => {
    const g = drag.current; drag.current = null; const gh = ghost; setGhost(null); if (!g || !gh || !primary) return;
    if (g.mode === 'move') { const dx = Math.round(gh.dx), dy = Math.round(gh.dy); if (dx || dy) nudge(dx, dy); }
    else { const w = Math.max(4, Math.round(g.w + gh.dw)), h = Math.max(4, Math.round(g.h + gh.dh)); setDoc((d) => apply(d, sel.flatMap((id): Op[] => [{ el: id, kind: 'style', prop: 'width', value: `${w}px`, before: valueOf(id, 'width') }, { el: id, kind: 'style', prop: 'height', value: `${h}px`, before: valueOf(id, 'height') }]))); }
  };

  const keys = (e: RKeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === ' ' && !mod) { e.preventDefault(); setSpaceHeld(true); return; }
    if (e.key.toLowerCase() === 'h' && !mod && !e.altKey) { setHand((x) => !x); return; }
    if ((e.key === '+' || e.key === '=') && !mod) { zoomBy(1.25); return; }
    if (e.key === '-' && !mod) { zoomBy(0.8); return; }
    if (e.key === '0' && !mod) { zoomTo(null); return; }
    if (e.key === 'Escape' && isolated) { e.stopPropagation(); exitIsolation(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); setDoc(e.shiftKey ? redo : undo); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); setDoc(redo); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); act('duplicate'); return; }
    if (!sel.length) return;
    if (e.key === 'Escape') { e.stopPropagation(); setSel([]); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); act('hide'); return; }
    const step = e.shiftKey ? 10 : 1;
    if (e.altKey && e.key === 'ArrowUp' && primary) { e.preventDefault(); const p = tree.nodes.get(primary)?.parent; if (p) setSel([p]); return; }
    if (e.altKey && e.key === 'ArrowDown' && primary) { e.preventDefault(); const k = tree.nodes.get(primary)?.kids[0]; if (k) setSel([k]); return; }
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (d) { e.preventDefault(); nudge(d[0], d[1]); }
  };

  const rows = changeList(live(doc), source.map);
  const outline = (id: string) => rectOf(id);
  void tick;
  return (
    <div className="grid h-full min-h-0 grid-cols-[250px_minmax(0,1fr)_380px] gap-0 max-lg:grid-cols-1" onKeyDown={keys} onKeyUp={(e) => { if (e.key === ' ') setSpaceHeld(false); }}>
      <aside aria-label="Layers" className="flex min-h-0 flex-col border-r border-border max-lg:max-h-48">
        <div className="flex-none px-2 py-1.5"><Segmented label="Structure" size="xs" value={leftTab} onChange={(v: LeftTab) => setLeftTab(v)} options={[{ value: 'layers', label: 'Layers' }, { value: 'sections', label: 'Sections' }, { value: 'issues', label: `Issues${current ? ` (${(current.d?.decisions.reduce((a, x) => a + x.recommendations.length, 0) ?? 0) + current.h.flags.length + (current.c?.flags.length ?? 0) + (current.t?.flags.length ?? 0) + (current.k?.flags.length ?? 0) + (current.p?.flags.length ?? 0)})` : ''}` }, { value: 'system', label: 'System' }]} /></div>
        {leftTab === 'sections' && <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2 text-xs"><SectionsList s={current} isolated={isolated ? toView(isolated) : null} onIsolate={isolate} /></div>}
        {leftTab === 'issues' && <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2 text-xs"><IssuesList s={current} proposals={proposals} state={pstate} onPick={(els) => { const ids = els.map((v) => toBase(v)).filter((x): x is string => x !== null); if (ids.length) { setSel(ids.slice(0, 20)); setTab('intel'); const e = elOf(ids[0]); const w = win(); if (e && w) w.scrollTo({ top: Math.max(0, e.getBoundingClientRect().top + w.scrollY - 120), behavior: 'smooth' }); } }} /></div>}
        {leftTab === 'system' && <div className="min-h-0 flex-1 overflow-auto px-2 pb-2"><SystemSummary s={current} /></div>}
        <div className={cx('min-h-0 flex-1 overflow-auto pb-2 text-xs', leftTab !== 'layers' && 'hidden')}>{tree.root && <LayerTree nodes={tree.nodes} root={tree.root} sel={sel} onSel={(id, add) => setSel((s) => (add ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]))} onHover={setHover} hidden={new Set([...effective(live(doc))].filter(([, s]) => s.hide).map(([k]) => k))} />}</div>
      </aside>
      <section aria-label="Canvas" className="flex min-h-0 flex-col">
        <div className="flex flex-none flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5 text-xs">
          {frames ? <label className="flex items-center gap-1">Frame<select className="h-7 rounded border border-border bg-card px-1" value={frame} onChange={(e) => onFrame(e.target.value)}>{frames.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
            : <label className="flex items-center gap-1">Size<select aria-label="Canvas size" className="h-7 rounded border border-border bg-card px-1" value={size.id} onChange={(e) => { const p = DEVICE_SIZES.find((d) => d.id === e.target.value); if (p) setSize({ id: p.id, width: p.width, height: p.height }); }}>{size.id === 'custom' && <option value="custom">{size.width}px</option>}{DEVICE_SIZES.map((d) => <option key={d.id} value={d.id}>{d.label} · {d.width}×{d.height}</option>)}</select></label>}
          <Btn size="xs" disabled={!canUndo(doc)} onClick={() => setDoc(undo)} title="Undo (Ctrl+Z)">Undo</Btn>
          <Btn size="xs" disabled={!canRedo(doc)} onClick={() => setDoc(redo)} title="Redo (Ctrl+Shift+Z)">Redo</Btn>
          <span className="mx-1 h-4 w-px bg-ink-200" aria-hidden />
          <Btn size="xs" disabled={!sel.length} onClick={() => act('duplicate')} title="Ctrl+D">Duplicate</Btn>
          <Btn size="xs" disabled={!sel.length} onClick={() => act('hide')} title="Delete">Delete</Btn>
          {primary && tree.nodes.get(primary)?.parent && <Btn size="xs" onClick={() => setSel([tree.nodes.get(primary)!.parent!])} title="Alt+↑">Select parent</Btn>}
          <span className="mx-1 h-4 w-px bg-ink-200" aria-hidden />
          <span role="group" aria-label="Zoom" className="flex items-center gap-0.5">
            <Btn size="xs" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (−, Ctrl+wheel)">−</Btn>
            <button type="button" onClick={() => zoomTo(null)} title="Fit (0)" className="h-6 min-w-[44px] rounded px-1 tabular-nums hover:bg-hover">{Math.round(scale * 100)}%</button>
            <Btn size="xs" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (+, Ctrl+wheel)">+</Btn>
            <Btn size="xs" onClick={() => zoomTo(1)} title="Actual size">100%</Btn>
            <Btn size="xs" aria-pressed={hand} onClick={() => setHand((x) => !x)} title="Pan (H, or hold Space)">{hand ? 'Panning' : 'Pan'}</Btn>
          </span>
          {primary && !isolated && <Btn size="xs" onClick={() => { const v = toView(primary); if (v) isolate(v); }} title="Dim everything else and zoom to it">Isolate</Btn>}
          {isolated && <Btn size="xs" onClick={exitIsolation} title="Escape">Exit isolation</Btn>}
          <span className="ml-auto text-muted-foreground">{sel.length ? `${sel.length} selected · arrows move, Shift+click adds` : 'Click an element to select it'}</span>
        </div>
        <div className="flex flex-none flex-wrap items-center gap-1.5 border-b border-border px-2 py-1 text-xs">
          <LayerToggles on={layers} onToggle={(l) => setLayers((s) => { const n = new Set(s); if (n.has(l)) n.delete(l); else n.add(l); return n; })} compare={compare} onCompare={() => setCompare((c) => !c)} />
          {figma && shot?.fidelity && (() => { const f = fidelitySummary(shot.fidelity); return <button type="button" onClick={() => setReportOpen(true)} title={f.text} className={cx('ml-auto h-6 rounded-md border px-2 text-xs font-medium', f.tone === 'good' ? 'border-success-300 bg-success-50 text-success-text' : f.tone === 'warn' ? 'border-warning-300 bg-warning-50 text-warning-text' : 'border-danger-300 bg-danger-50 text-destructive-text')}>Import report</button>; })()}
          {figma && shot?.reference && <label className="flex items-center gap-1 text-subtle-foreground">Figma’s rendering <select aria-label="Show Figma’s rendering over the canvas" value={refMode} onChange={(e) => setRefMode(e.target.value as typeof refMode)} className="h-6 rounded border border-border bg-card px-1 text-xs"><option value="off">Off</option><option value="overlay">Overlay (50%)</option><option value="difference">Difference</option></select></label>}
        </div>
        <div ref={area} tabIndex={0} aria-label="Canvas: arrow keys move the selection, Delete removes it, Escape clears it" className="relative min-h-0 flex-1 overflow-hidden bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {panning && <div aria-hidden className="absolute inset-0 z-30 cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); panDrag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; }}
            onPointerMove={(e) => { const g = panDrag.current; if (g) setPan({ x: g.px + e.clientX - g.x, y: g.py + e.clientY - g.y }); }}
            onPointerUp={() => { panDrag.current = null; }} />}
          {compare && (
            <div className="absolute top-4 origin-top-right" style={{ right: 'calc(50% + 8px)', width: size.width, height: size.height, transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
              <span className="absolute -top-0 left-0 z-10 -translate-y-full rounded-t bg-ink-700 px-1.5 text-white" style={{ fontSize: 11 / scale, lineHeight: `${18 / scale}px` }}>Original</span>
              <iframe ref={origRef} title={`Original copy of ${cap.title} at ${size.width}px`} srcDoc={srcDoc} sandbox="allow-same-origin" tabIndex={-1} className="pointer-events-none block bg-white shadow-frame" style={{ width: size.width, height: size.height, border: 0 }} />
            </div>
          )}
          <div className={compare ? 'absolute top-4 origin-top-left' : 'absolute left-1/2 top-4 origin-top'} style={compare ? { left: 'calc(50% + 8px)', width: size.width, height: size.height, transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` } : { width: size.width, height: size.height, transform: `translate(calc(-50% + ${pan.x}px), ${pan.y}px) scale(${scale})` }}>
            {compare && <span className="absolute left-0 top-0 z-10 -translate-y-full rounded-t bg-primary px-1.5 text-white" style={{ fontSize: 11 / scale, lineHeight: `${18 / scale}px` }}>Edited</span>}
            <iframe ref={frameRef} title={`Editable copy of ${cap.title} at ${size.width}px`} srcDoc={srcDoc} sandbox="allow-same-origin" onLoad={() => setReady((r) => r + 1)} className="block bg-white shadow-frame" style={{ width: size.width, height: size.height, border: 0 }} />
            <div className="pointer-events-none absolute inset-0 overflow-hidden" onPointerMove={moveDrag} onPointerUp={endDrag}>
              {refMode !== 'off' && shot?.reference && <img src={shot.reference} alt="" aria-hidden="true" data-testid="figma-reference" className="absolute left-0 max-w-none" style={{ top: -(win()?.scrollY ?? 0), width: size.width, opacity: refMode === 'overlay' ? 0.5 : 1, mixBlendMode: refMode === 'difference' ? 'difference' : 'normal' }} />}
              {layers.size > 0 && <LayerOverlay on={layers} scan={scan} findings={shotFindings} sx={win()?.scrollX ?? 0} sy={win()?.scrollY ?? 0} fit={scale} />}
              {isolated && (() => { const r = outline(isolated); return r && <div data-testid="isolation-mask" className="absolute rounded-sm" style={{ left: r.x, top: r.y, width: r.w, height: r.h, boxShadow: '0 0 0 99999px rgba(15,23,42,.55)' }} />; })()}
              {hover && !sel.includes(hover) && (() => { const r = outline(hover); return r && <div className="absolute border border-primary/80" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />; })()}
              {sel.map((id) => { const r = outline(id); if (!r) return null; const g = id === primary && ghost ? ghost : { dx: 0, dy: 0, dw: 0, dh: 0 }; return (
                <div key={id} className="absolute border-2 border-primary" style={{ left: r.x + g.dx, top: r.y + g.dy, width: r.w + g.dw, height: r.h + g.dh }}>
                  {id === primary && <>
                    <span onPointerDown={startDrag('move')} onPointerMove={moveDrag} onPointerUp={endDrag} title="Drag to move" className="pointer-events-auto absolute -top-6 left-[-2px] cursor-move whitespace-nowrap rounded-t bg-primary px-1.5 text-white" style={{ fontSize: 11 / scale, lineHeight: `${18 / scale}px`, top: -20 / scale }}>⠿ {m ? `${ROLE_LABEL[m.role]} · ${Math.round(r.w)}×${Math.round(r.h)}` : ''}</span>
                    <span onPointerDown={startDrag('size')} onPointerMove={moveDrag} onPointerUp={endDrag} title="Drag to resize" className="pointer-events-auto absolute cursor-nwse-resize rounded-sm border-2 border-primary bg-white" style={{ width: 10 / scale, height: 10 / scale, right: -6 / scale, bottom: -6 / scale }} />
                  </>}
                </div>); })}
            </div>
          </div>
        </div>
        {!figma && view.width !== size.width && <p role="note" className="flex-none border-t border-warning-200 bg-warning-50 px-2 py-1 text-xs text-warning-text">No copy was taken at {size.width}px: the {view.width}px copy is shown at this width, so layouts that JavaScript sets per width may differ from the real page. Captures from Reader 2.8 keep a copy at every captured size.</p>}
        {reportOpen && shot?.fidelity && <Modal title={`Import report · ${shot.frameName ?? cap.title}`} size="xl" onClose={() => setReportOpen(false)}><FidelityPanel r={shot.fidelity} refImage={shot.reference} onDownload={cap.figma?.paste ? () => { const body = JSON.stringify({ kind: 'conversion-studio/figma-paste-debug', v: 1, title: cap.title, at: new Date().toISOString(), frames: cap.shots.map((s) => ({ name: s.frameName, width: s.width, report: s.fidelity ? { ...s.fidelity, reference: s.fidelity.reference && 'match' in s.fidelity.reference ? { ...s.fidelity.reference, diff: undefined } : s.fidelity.reference } : null })), clipboard: cap.figma!.paste }); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' })); a.download = `${(shot.frameName ?? 'figma').replace(/[^\w]+/g, '-').toLowerCase()}.figma-paste.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } : undefined} /></Modal>}
        <p className="flex-none border-t border-border px-2 py-1 text-2xs text-muted-foreground">{figma ? (shot?.scene ? 'Built from Figma’s layers as they are: positions, Auto Layout, constraints, text (Figma’s own outlines), vectors, fills and effects. The import report lists what differs. Your changes go back to Figma through the plugin, onto a copy of the frame.' : 'Rebuilt from the frame’s layers: image fills, effects and vector shapes are placeholders. Your changes go back to Figma through the plugin, onto a copy of the frame.') : 'A copy of the page without its scripts: menus, carousels and anything drawn by JavaScript stay as they were captured. Measured values come from this copy; “Measure on the live page” checks them for real.'}</p>
      </section>
      <aside aria-label="Inspector" className="flex min-h-0 flex-col border-l border-border bg-card">
        <div className="flex-none border-b border-border px-2 py-1.5"><Segmented label="Inspector" value={tab} onChange={(v: Tab) => setTab(v)} options={[{ value: 'properties', label: 'Properties' }, { value: 'component', label: 'Component' }, { value: 'intel', label: 'Intelligence' }, { value: 'impact', label: diff && diff.overall.after !== diff.overall.before ? `Impact ${(diff.overall.after ?? 0) > (diff.overall.before ?? 0) ? '▲' : '▼'}` : 'Impact' }, { value: 'analysis', label: 'Analysis' }, { value: 'changes', label: `Changes (${rows.length})` }, { value: 'versions', label: 'Versions' }]} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5 text-sm">
          {tab === 'properties' && primary && <LinkOut el={elOf(primary)} base={cap.url} onFollow={onFollow} />}
          {tab === 'properties' && (primary ? <Properties key={sel.join(',')} value={(p) => valueOf(primary, p)} leaf={(elOf(primary)?.children.length ?? 1) === 0 || !!elOf(primary)?.classList.contains('cs-t')} count={sel.length} tokens={tokens} onSet={set} tick={tick} /> : <Empty>Select an element on the canvas or in the layer list.</Empty>)}
          {tab === 'component' && (m ? <Component onFix={(styles, label) => fix(sel.map((el) => ({ el, styles })), label, false)} fontSizes={tokens?.fontSize} m={m} issues={onIt} shotLabel={shot ? sizeLabel(shot) : null} mobile={size.width < 768} bodySize={tokens?.bodySize ?? 16} captured={cap.shots.map((s) => s.width)} /> : <Empty>Select an element to see its measurements, findings and the principles that apply.</Empty>)}
          {tab === 'intel' && <IntelPanel s={current} busy={busy || !current} sel={primary ? toView(primary) : null} proposals={proposals} state={pstate} contains={contains} onApply={applyAlt} onReject={rejectAlt} onRevert={revertAlt} onCustomise={customise} />}
          {tab === 'impact' && <ImpactPanel diff={diff} stale={auto && snapAt !== painted} busy={busy || !baseline} auto={auto} onAuto={setAuto} onRun={runAnalysis} ms={current?.ms ?? null} changes={rows.length} />}
          {tab === 'analysis' && <AnalysisPanel on={layers.size ? layers : new Set<LayerId>(['a11y'])} scan={scan} findings={shotFindings.filter((f, i, a) => a.findIndex((x) => x.n === f.n) === i)} tokens={tokens} onPick={pick} onFix={(items, label) => fix(items, label)} nameOf={nameOf} />}
          {tab === 'changes' && <Changes rows={rows} doc={doc} cap={cap} source={source} flash={flash} onAdded={(v) => { onAdded(v); const a = auditPage(v); setDoc((d) => addIteration(d, iterationOf(v, a, `${rows.length} change(s)`, rows.length))); }} onSel={(id) => { setSel([id]); setTab('properties'); }} onReset={() => setDoc((d) => apply({ ...d, ops: [], cursor: 0 }, []))} />}
          {tab === 'versions' && <Versions baseline={audit} cap={cap} onCombine={(vs) => { const { ops, conflicts } = combineVersions(vs); setDoc((d) => ({ ...d, ops, cursor: ops.length })); flash(`Combined ${vs.map((v) => `“${v.name}”`).join(' + ')}${conflicts ? `: ${conflicts} property set differently, the later version kept` : ''}. This replaced the current changes.`); }} doc={doc} onSave={(n) => { setDoc((d) => saveVersion(d, n)); flash('Version saved'); }} onRestore={(v) => { setDoc((d) => restoreVersion(d, v)); flash(`Restored “${v.name}”`); }} />}
        </div>
      </aside>
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;

function LayerTree({ nodes, root, sel, onSel, onHover, hidden }: { nodes: Map<string, Node>; root: string; sel: string[]; onSel: (id: string, add: boolean) => void; onHover: (id: string | null) => void; hidden: Set<string> }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set([root, ...(nodes.get(root)?.kids.slice(0, 1) ?? [])]));
  // Opening a selection made on the canvas reveals it in the list.
  useEffect(() => { const last = sel[sel.length - 1]; if (!last) return; setOpen((o) => { const n = new Set(o); for (let p = nodes.get(last)?.parent; p; p = nodes.get(p)?.parent ?? null) n.add(p); return n; }); requestAnimationFrame(() => document.getElementById(`layer-${last}`)?.scrollIntoView?.({ block: 'nearest' })); }, [sel.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const row = (id: string): ReactNode => {
    const n = nodes.get(id); if (!n) return null;
    const isOpen = open.has(id);
    return (
      <li key={id} role="treeitem" aria-expanded={n.kids.length ? isOpen : undefined} aria-selected={sel.includes(id)}>
        <div className={cx('flex items-center', sel.includes(id) && 'bg-accent-100')} style={{ paddingLeft: Math.min(n.depth, 14) * 10 }}>
          {n.kids.length ? <button type="button" aria-label={isOpen ? 'Collapse' : 'Expand'} onClick={() => setOpen((o) => { const x = new Set(o); if (isOpen) x.delete(id); else x.add(id); return x; })} className="h-6 w-6 flex-none rounded-sm text-muted-foreground hover:bg-hover">{isOpen ? '▾' : '▸'}</button> : <span className="w-6 flex-none" />}
          <button id={`layer-${id}`} type="button" onClick={(e) => onSel(id, e.shiftKey)} onMouseEnter={() => onHover(id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(id)} className={cx('min-w-0 flex-1 truncate rounded-sm min-h-6 pr-1 text-left font-mono text-2xs hover:bg-hover', hidden.has(id) && 'text-muted-foreground line-through')}>{n.label}</button>
        </div>
        {isOpen && n.kids.length > 0 && <ul role="group">{n.kids.slice(0, 300).map(row)}{n.kids.length > 300 && <li className="pl-6 text-muted-foreground">{n.kids.length - 300} more</li>}</ul>}
      </li>
    );
  };
  return <ul role="tree" aria-label="Page elements">{row(root)}</ul>;
}

// ---------------------------------------------------------------- properties

const WEIGHTS = ['300', '400', '500', '600', '700', '800'];
const SHADOWS: [string, string][] = [['none', 'None'], ['0 1px 2px rgba(0,0,0,.08)', 'Small'], ['0 4px 12px rgba(0,0,0,.12)', 'Medium'], ['0 12px 32px rgba(0,0,0,.18)', 'Large']];
function Properties({ value, leaf, count, tokens, onSet, tick }: { value: (p: string) => string; leaf: boolean; count: number; tokens: Tokens | null; onSet: (p: string, v: string) => void; tick: number }) {
  void tick;
  const F = (p: string, label: string, tok?: [string, number][]) => <Field key={p} p={p} label={label} value={value(p)} onSet={onSet} tok={tok} />;
  const sel = (p: string, label: string, opts: string[]) => (
    <label className="flex flex-col gap-0.5 text-2xs text-subtle-foreground">{label}
      <select className="h-7 rounded border border-border bg-card px-1 text-xs text-foreground" value={opts.includes(value(p)) ? value(p) : ''} onChange={(e) => onSet(p, e.target.value)}>{!opts.includes(value(p)) && <option value="">{value(p) || '–'}</option>}{opts.map((o) => <option key={o} value={o}>{o}</option>)}</select>
    </label>
  );
  const flex = /flex|grid/.test(value('display'));
  return (
    <div className="space-y-3">
      {count > 1 && <p className="rounded bg-primary-soft px-2 py-1 text-xs">Changes apply to all {count} selected elements. Values shown are the last one’s.</p>}
      {leaf && <Group title="Text"><TextField value={value('text')} onSet={(v) => onSet('text', v)} /></Group>}
      <Group title="Typography">
        {F('font-size', 'Size', tokens?.fontSize)}
        {sel('font-weight', 'Weight', WEIGHTS)}
        {F('line-height', 'Line height')}
        {F('letter-spacing', 'Letter spacing')}
        {sel('text-align', 'Align', ['left', 'center', 'right', 'justify', 'start'])}
        <ColorField p="color" label="Text colour" value={value('color')} onSet={onSet} tok={tokens?.color} />
      </Group>
      <Group title="Fill and border">
        <ColorField p="background-color" label="Background" value={value('background-color')} onSet={onSet} tok={tokens?.background} />
        {F('border-top-width', 'Border width')}
        {sel('border-top-style', 'Border style', ['none', 'solid', 'dashed', 'dotted'])}
        <ColorField p="border-top-color" label="Border colour" value={value('border-top-color')} onSet={(_, v) => { onSet('border-color', v); }} />
        {F('border-radius', 'Radius', tokens?.radius)}
        <label className="flex flex-col gap-0.5 text-2xs text-subtle-foreground">Shadow<select className="h-7 rounded border border-border bg-card px-1 text-xs text-foreground" value={SHADOWS.find(([v]) => v === value('box-shadow'))?.[0] ?? ''} onChange={(e) => onSet('box-shadow', e.target.value)}>{!SHADOWS.some(([v]) => v === value('box-shadow')) && <option value="">Current</option>}{SHADOWS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select></label>
        {F('opacity', 'Opacity')}
      </Group>
      <Group title="Spacing">
        {F('padding-top', 'Padding top', tokens?.spacing)}{F('padding-right', 'Padding right', tokens?.spacing)}
        {F('padding-bottom', 'Padding bottom', tokens?.spacing)}{F('padding-left', 'Padding left', tokens?.spacing)}
        {F('margin-top', 'Margin top', tokens?.spacing)}{F('margin-bottom', 'Margin bottom', tokens?.spacing)}
      </Group>
      <Group title="Size and layout">
        {F('width', 'Width')}{F('height', 'Height')}
        {F('min-height', 'Min height')}{F('max-width', 'Max width')}
        {sel('display', 'Display', ['block', 'inline-block', 'inline', 'flex', 'inline-flex', 'grid', 'none'])}
        {flex && <>{sel('flex-direction', 'Direction', ['row', 'column', 'row-reverse', 'column-reverse'])}{sel('justify-content', 'Justify', ['normal', 'flex-start', 'center', 'flex-end', 'space-between', 'space-around'])}{sel('align-items', 'Align items', ['normal', 'stretch', 'flex-start', 'center', 'flex-end', 'baseline'])}{F('gap', 'Gap', tokens?.spacing)}</>}
      </Group>
      <p className="text-2xs text-muted-foreground">Suggestions under a field are values this page already uses, most used first, so changes stay consistent with it.</p>
    </div>
  );
}
const Group = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="grid grid-cols-2 gap-1.5 rounded-md border border-border p-2"><legend className="px-1 text-xs font-semibold text-subtle-foreground">{title}</legend>{children}</fieldset>;

function Field({ p, label, value, onSet, tok }: { p: string; label: string; value: string; onSet: (p: string, v: string) => void; tok?: [string, number][] }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { const x = v.trim(); if (x && x !== value && /^[\w.%#(),\s/-]{1,80}$/.test(x)) onSet(p, x); else setV(value); };
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-2xs text-subtle-foreground" htmlFor={`f-${p}`}>{label}</label>
      <input id={`f-${p}`} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { e.stopPropagation(); setV(value); } }} className="h-7 rounded border border-border bg-card px-1.5 font-mono text-xs" />
      {tok && tok.length > 0 && <div className="flex flex-wrap gap-0.5">{tok.slice(0, 4).map(([t, n]) => <button key={t} type="button" title={`Used ${n} times on this page`} onClick={() => onSet(p, t)} className={cx('rounded border px-1 font-mono text-2xs', t === value ? 'border-primary bg-primary-soft' : 'border-border hover:border-accent-400')}>{t}</button>)}</div>}
    </div>
  );
}
function ColorField({ p, label, value, onSet, tok }: { p: string; label: string; value: string; onSet: (p: string, v: string) => void; tok?: [string, number][] }) {
  const hex = toHex(value) ?? '#000000';
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-2xs text-subtle-foreground" id={`c-${p}`}>{label}</span>
      <span className="flex items-center gap-1"><input type="color" aria-labelledby={`c-${p}`} value={hex} onChange={(e) => onSet(p, e.target.value)} className="h-7 w-8 rounded border border-border" /><span className="truncate font-mono text-2xs text-subtle-foreground">{hex}</span></span>
      {tok && tok.length > 0 && <div className="flex flex-wrap gap-0.5">{tok.slice(0, 6).map(([t, n]) => <button key={t} type="button" aria-label={`Use ${toHex(t) ?? t}, used ${n} times on this page`} title={`${toHex(t) ?? t} · used ${n} times`} onClick={() => onSet(p, t)} className="h-4 w-4 rounded-sm border border-border-strong" style={{ background: t }} />)}</div>}
    </div>
  );
}
function TextField({ value, onSet }: { value: string; onSet: (v: string) => void }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  return <label className="col-span-2 flex flex-col gap-0.5 text-2xs text-subtle-foreground">Content<textarea rows={2} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onSet(v.slice(0, 2000)); }} className="rounded border border-border bg-card px-1.5 py-1 text-xs text-foreground" /></label>;
}

// ---------------------------------------------------------------- component analytics

function Component({ m, issues, shotLabel, mobile, bodySize, captured, onFix, fontSizes }: { m: Measures; issues: Issue[]; shotLabel: string | null; mobile: boolean; bodySize: number; captured: number[]; onFix: (styles: Record<string, string>, label: string) => void; fontSizes?: [string, number][] }) {
  const checks = checksFor(m, { mobile, bodySize });
  const mark = (p: boolean | null) => (p === true ? <span className="text-success-text">✓ Meets</span> : p === false ? <span className="text-destructive-text">✗ Below</span> : <span className="text-warning-text">~ Borderline</span>);
  return (
    <div className="space-y-3">
      <div><p className="text-2xs uppercase tracking-wide text-muted-foreground">{ROLE_LABEL[m.role]} · &lt;{m.tag}&gt;</p>{m.name && <p className="font-medium text-foreground">“{m.name}”</p>}</div>
      <section><h4 className="mb-1 text-xs font-semibold">Measured in the copy</h4>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          <dt className="text-muted-foreground">Size</dt><dd>{m.box.w}×{m.box.h}px at x {m.box.x}, y {m.box.y}</dd>
          {m.role !== 'image' && <><dt className="text-muted-foreground">Font</dt><dd>{m.font.family}, {m.font.size}px, weight {m.font.weight}{m.font.lineHeight ? `, line height ${m.font.lineHeight}` : ''}</dd>
          <dt className="text-muted-foreground">Colours</dt><dd className="flex items-center gap-1"><Swatch c={m.color} /> on <Swatch c={m.bg ?? 'transparent'} />{m.contrast !== null ? ` ${m.contrast}:1` : ''}</dd></>}
          <dt className="text-muted-foreground">Padding</dt><dd className="font-mono text-2xs">{m.padding}</dd>
          <dt className="text-muted-foreground">Radius</dt><dd className="font-mono text-2xs">{m.radius}</dd>
          {m.lines && <><dt className="text-muted-foreground">Lines</dt><dd>{m.lines.lines}, ~{m.lines.perLine} characters each</dd></>}
        </dl>
      </section>
      <section><h4 className="mb-1 text-xs font-semibold">Checks and the principles behind them</h4>
        {checks.length ? <ul className="space-y-1.5">{checks.map((c) => <li key={c.id} className="rounded-md border border-border p-1.5"><div className="flex items-baseline justify-between gap-2"><span className="font-medium">{c.label}</span><span className="text-xs">{mark(c.pass)}</span></div><p className="text-xs">{c.value}</p><p className="text-2xs text-muted-foreground"><span className={cx('mr-1 rounded px-1', c.kind === 'standard' ? 'bg-info-100 text-info-text' : 'bg-muted text-subtle-foreground')}>{c.kind === 'standard' ? 'Standard' : 'Guideline'}</span>{c.basis}</p>{c.pass === false && (() => { const f = fixFor(c, m, { fontSizes, bodySize }); return 'styles' in f ? <Btn size="xs" className="mt-1" title={f.note} onClick={() => onFix(f.styles, f.label)}>Fix: {f.label}</Btn> : <p className="mt-1 text-2xs text-subtle-foreground">{f.none}</p>; })()}</li>)}</ul> : <p className="text-muted-foreground">No measurable checks apply to this kind of element.</p>}
      </section>
      <section><h4 className="mb-1 text-xs font-semibold">Audit findings on this element</h4>
        {!shotLabel ? <p className="text-muted-foreground">Findings are marked on the captured sizes ({[...new Set(captured)].join(', ')}px). Switch the canvas to one of them to see the ones on this element.</p>
          : issues.length ? <ul className="space-y-1">{issues.map((i) => <li key={i.id} className="rounded-md bg-card-2 p-1.5"><p className="font-medium">{i.title}</p><p className="text-2xs text-muted-foreground">{CATEGORIES.find((c) => c.id === i.category)?.label} · {i.measured ? 'measured' : 'judged'} · {i.severity}</p><p className="mt-0.5 text-xs">{i.recommendation}</p></li>)}</ul>
          : <p className="text-muted-foreground">None marked here at {shotLabel}. Findings that apply to the whole page aren’t tied to one element.</p>}
        <p className="mt-1 text-2xs text-muted-foreground">Findings come from the original capture. After edits, use “Measure on the live page” to audit again.</p>
      </section>
    </div>
  );
}
const Swatch = ({ c }: { c: string }) => <span className="inline-block h-3.5 w-3.5 rounded-sm border border-border-strong align-middle" style={{ background: c }} title={toHex(c) ?? c} />;

// ---------------------------------------------------------------- changes, re-audit, export

function Changes({ rows, doc, cap, source, flash, onAdded, onSel, onReset }: { rows: ReturnType<typeof changeList>; doc: CanvasDoc; cap: Capture; source: Source; flash: (m: string) => void; onAdded: (c: Capture) => void; onSel: (id: string) => void; onReset: () => void }) {
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [err, setErr] = useState('');
  const [after, setAfter] = useState<Capture | null>(null);
  const ok = extensionAtLeast(2, 7);
  const css = () => handoffCss(live(doc), source.map, cap.url);
  const download = (name: string, body: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const remeasure = async () => {
    setBusy(true); setErr('');
    try {
      const sizes = cap.shots.map((s) => { const p = presetOf(s.device); return p && p.width === s.width ? p : customSize(s.width, s.height); });
      const c = await capturePage({ url: cap.url }, sizes, setProgress, { edits: toEdits(live(doc), source.map) });
      const r = c.editResult ?? { applied: 0, missing: 0 };
      const v: Capture = { ...c, title: `${cap.title} · canvas edits`, variant: { of: cap.id, patches: [] }, edited: { of: cap.id, version: `${rows.length} change(s)`, ...r } };
      onAdded(v); setAfter(v);
      if (r.missing) flash(`${r.missing} edited element(s) weren’t found on the live page; the page may have changed since it was captured.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  const toFigma = () => {
    if (!source.frame) return;
    const ed = figmaEdits(live(doc), source.map, source.frame.root);
    const p = figmaPayload(source.frame, cap.figma?.fileKey ?? null, ed);
    download(`${source.frame.name.replace(/[^\w]+/g, '-').toLowerCase()}.csnotes.json`, JSON.stringify(p), 'application/json');
    flash(`Saved: ${ed.fixes.length} change(s) the plugin applies, ${ed.notes.length} as notes. In Figma: plugin → Send to audit → Bring the audit back.`);
  };
  return (
    <div className="space-y-2.5">
      {rows.length ? (
        <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Element</th><th className="font-medium">Property</th><th className="font-medium">Before → after</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.el}-${r.prop}`} className="border-t border-border align-top"><td className="max-w-[90px] py-0.5"><button type="button" onClick={() => onSel(r.el)} title={r.selector} className="max-w-full truncate font-mono text-2xs text-primary-text underline">{r.selector.split(' > ').slice(-1)[0]}</button></td><td className="py-0.5 font-mono text-2xs">{r.prop}</td><td className="break-all py-0.5 font-mono text-2xs"><span className="text-muted-foreground">{r.before.slice(0, 40)}</span> → {r.after.slice(0, 40)}</td></tr>)}</tbody></table>
      ) : <Empty>No changes yet. Edits you make on the canvas are listed here.</Empty>}
      {rows.length > 0 && <div className="flex flex-wrap gap-1.5">
        <Btn size="xs" onClick={() => void navigator.clipboard?.writeText(css()).then(() => flash('CSS copied'), () => download('canvas-changes.css', css(), 'text/css'))}>Copy CSS</Btn>
        <Btn size="xs" onClick={() => download('canvas-changes.css', css(), 'text/css')}>Download CSS</Btn>
        <Btn size="xs" onClick={() => download('canvas-changes.json', JSON.stringify({ url: cap.url, capturedAt: cap.capturedAt, changes: rows }, null, 2), 'application/json')}>Change list (JSON)</Btn>
        <Btn size="xs" variant="ghost" onClick={onReset}>Clear all</Btn>
      </div>}
      {source.kind === 'live' ? (
        <section className="rounded-md border border-border p-2">
          <h4 className="font-semibold">Measure on the live page</h4>
          <p className="text-xs text-subtle-foreground">Captures the real page again at the {cap.shots.length} audited size(s) with these changes applied in your browser, then audits it. The result is measured, and saved as a new page you can compare with the original.</p>
          {ok ? <Btn size="xs" variant="primary" className="mt-1.5" disabled={busy || !rows.length} onClick={() => void remeasure()}>{busy ? 'Measuring…' : 'Measure on the live page'}</Btn>
            : <p className="mt-1 text-xs text-warning-text">Needs Reader extension 2.7. <a className="underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the update</a>.</p>}
          {busy && <p role="status" className="mt-1 text-xs text-subtle-foreground">{progress || 'Starting…'}</p>}
          {err && <p role="alert" className="mt-1 text-xs text-destructive-text">{err}</p>}
        </section>
      ) : (
        <section className="rounded-md border border-border p-2">
          <h4 className="font-semibold">Send to Figma</h4>
          <p className="text-xs text-subtle-foreground">Text colour, font size, minimum height and auto-layout spacing are applied by the plugin to a copy of the frame. Other changes are added to the copy as notes.</p>
          <Btn size="xs" variant="primary" className="mt-1.5" disabled={!rows.length} onClick={toFigma}>Export changes for the plugin</Btn>
        </section>
      )}
      {after && <AfterResult before={cap} after={after} />}
    </div>
  );
}
function AfterResult({ before, after }: { before: Capture; after: Capture }) {
  const [open, setOpen] = useState(false);
  const a = useMemo(() => auditPage(before), [before]), b = useMemo(() => auditPage(after), [after]);
  return (
    <div role="status" className="rounded-md bg-success-50 p-2 text-xs border border-success-200">
      <p>Measured: overall {a.overall ?? '–'} → <strong>{b.overall ?? '–'}</strong>, {a.issues.length} → {b.issues.length} findings. {after.edited ? `${after.edited.applied} change(s) applied${after.edited.missing ? `, ${after.edited.missing} not found` : ''}.` : ''}</p>
      <Btn size="xs" className="mt-1" onClick={() => setOpen(true)}>Compare side by side</Btn>
      {open && <Modal title="Original vs canvas edits (live, measured)" size="full" onClose={() => setOpen(false)}><Compare before={before} beforeAudit={a} after={after} /></Modal>}
    </div>
  );
}

const iterationOf = (v: Capture, a: PageAudit, label: string, changes: number): Iteration => ({
  at: new Date().toISOString(), label, captureId: v.id, changes, overall: a.overall,
  dims: Object.fromEntries(a.dimensions.map((d) => [d.id, d.score])), issues: a.issues.length, critical: a.issues.filter((i) => i.severity === 'critical').length,
});
/** Measured iterations: the original audit, then each "Measure on the live page" run, as recorded. */
function Iterations({ baseline, cap, list }: { baseline: PageAudit; cap: Capture; list: Iteration[] }) {
  const rows = [iterationOf(cap, baseline, 'Original', 0), ...list];
  const max = Math.max(1, ...rows.map((r) => r.issues));
  return (
    <section aria-label="Measured iterations" className="space-y-1">
      <h4 className="text-sm font-semibold">Measured iterations</h4>
      {list.length ? (
        <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Run</th><th className="font-medium">Overall</th><th className="font-medium">Findings</th></tr></thead>
          <tbody>{rows.map((r, i) => {
            const d = i && rows[0].overall !== null && r.overall !== null ? r.overall - rows[0].overall : null;
            return (<tr key={`${r.captureId}-${i}`} className="border-t border-border align-middle">
              <td className="py-1"><span className="font-medium">{r.label}</span><span className="block text-2xs text-muted-foreground">{i ? new Date(r.at).toLocaleString() : 'as captured'}</span></td>
              <td className="py-1 tabular-nums"><div className="flex items-center gap-1.5"><span className="inline-block h-1.5 rounded bg-accent-500" style={{ width: `${(r.overall ?? 0) * 0.5}px` }} aria-hidden />{r.overall ?? '–'}{d !== null && d !== 0 && <span className={d > 0 ? 'text-success-text' : 'text-destructive-text'}>{d > 0 ? '+' : ''}{d}</span>}</div></td>
              <td className="py-1 tabular-nums"><div className="flex items-center gap-1.5"><span className="inline-block h-1.5 rounded bg-orange-400" style={{ width: `${(r.issues / max) * 40}px` }} aria-hidden />{r.issues}{r.critical ? <span className="text-destructive-text"> ({r.critical} critical)</span> : null}</div></td>
            </tr>);
          })}</tbody></table>
      ) : <p className="text-muted-foreground">Each “Measure on the live page” run (Changes tab) is recorded here with its overall score and findings, next to the original.</p>}
      <p className="text-2xs text-muted-foreground">Every row is a real capture and audit of the live page. Unweighted overall; open the saved page for its dimensions and weights.</p>
    </section>
  );
}

function Versions({ doc, onSave, onRestore, onCombine, baseline, cap }: { doc: CanvasDoc; onSave: (name: string) => void; onRestore: (v: CanvasDoc['versions'][number]) => void; onCombine: (vs: CanvasDoc['versions']) => void; baseline: PageAudit; cap: Capture }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));
  return (
    <div className="space-y-2">
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); onSave(name); setName(''); }}>
        <label className="sr-only" htmlFor="version-name">Version name</label>
        <input id="version-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Version ${doc.versions.length + 1}`} className="h-7 min-w-0 flex-1 rounded border border-border bg-card px-1.5 text-xs" />
        <Btn size="xs" type="submit" variant="primary">Save version</Btn>
      </form>
      {doc.versions.length ? <ul className="space-y-1">{[...doc.versions].reverse().map((v) => <li key={v.name} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1"><span className="flex items-center gap-1.5">{doc.versions.length > 1 && <input type="checkbox" aria-label={`Select ${v.name} to combine`} checked={picked.includes(v.name)} onChange={() => toggle(v.name)} />}<span><span className="font-medium">{v.name}</span> <span className="text-2xs text-muted-foreground">{v.ops.length} edit(s) · {v.at ? new Date(v.at).toLocaleString() : ''}</span></span></span><Btn size="xs" onClick={() => onRestore(v)}>Restore</Btn></li>)}</ul> : <Empty>No saved versions. A version keeps the current set of changes under a name so you can go back to it.</Empty>}
      {doc.versions.length > 1 && <div className="flex items-center gap-2"><Btn size="xs" disabled={picked.length < 2} onClick={() => { onCombine(doc.versions.filter((v) => picked.includes(v.name))); setPicked([]); }}>Combine selected{picked.length > 1 ? ` (${picked.length})` : ''}</Btn><span className="text-2xs text-muted-foreground">Older first; where two set the same property, the newer wins.</span></div>}
      <Iterations baseline={baseline} cap={cap} list={doc.iterations ?? []} />
      <p className="text-2xs text-muted-foreground">Changes and versions are kept in this browser, per page.</p>
    </div>
  );
}
