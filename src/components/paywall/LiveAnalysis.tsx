// "Analyze a live design": read a live web page (bookmarklet), a Figma frame (REST API) or pasted
// HTML, show what was found and measured, let the user correct the answers, then create a scored design.
import { useEffect, useRef, useState } from 'react';
import type { Paywall } from '../../paywall/types';
import { answersToPaywall, type AuditAnswers } from '../../paywall/audit';
import type { PageFacts } from '../../live/facts';
import { collectFromHtml, bookmarkletHref } from '../../live/collect';
import { parseFigmaUrl, listFrames, readFigmaScreens, readFigmaNodes, readFigmaToken, rememberFigmaToken, figmaToFacts, FigmaError, type FrameChoice, type FigmaScreens } from '../../live/figma';
import { decodeFigmaClipboard, isFigmaClipboard, readFigmeta } from '../../live/kiwi';
import { sceneToScreens } from '../../live/figmaScene';
import { buildFlow, analyzeFlow, ROLE_LABEL, type FlowFacts, type ScreenRole } from '../../live/flow';
import { analyzeFacts, enrichFromFacts, type LiveReport, type Evidence } from '../../live/analyze';
import { LiveChecksList } from './LiveChecks';
import { PUBLIC_URL } from '../../lib/share';
import { readWithExtension, extensionVersion, extensionMajor, EXTENSION_ZIP } from '../../live/extension';
import { capturePage, listOpenTabs, saveCapture, DEVICE_SIZES, type Capture, type DeviceSize } from '../../live/capture';
import { CaptureStudio } from './CaptureStudio';
import { AuditWizard } from './AuditWizard';
import { Btn, Modal, Segmented, Text, Icon, I, cx } from '../ui';

type Src = 'web' | 'figma' | 'html';
const field = 'mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900';
const ROLE_TONE: Record<ScreenRole, string> = { plans: 'border-accent-400', details: 'border-amber-400', payment: 'border-green-500', confirmation: 'border-sky-400', other: 'border-ink-200' };
const STATUS: Record<Evidence['status'], { label: string; cls: string }> = { found: { label: 'Found', cls: 'bg-green-100 text-green-900' }, guess: { label: 'Guess', cls: 'bg-amber-100 text-amber-900' }, 'not-found': { label: 'Check yourself', cls: 'bg-red-100 text-red-900' } };


export function LiveAnalysis({ onClose, onCreate, onManual, initialFacts, initialTab }: { onClose: () => void; onCreate: (p: Paywall) => void; onManual: () => void; initialFacts?: PageFacts | null; initialTab?: number | null }) {
  const [src, setSrc] = useState<Src>('web');
  const [facts, setFacts] = useState<PageFacts | null>(initialFacts ?? null);
  const [flow, setFlow] = useState<FlowFacts | null>(null);
  const [pasteNote, setPasteNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(false);
  // web
  const [url, setUrl] = useState('');
  const [sizes, setSizes] = useState<Set<string>>(() => new Set(DEVICE_SIZES.map((d) => d.id)));
  const [capture, setCapture] = useState<Capture | null>(null);
  const [progress, setProgress] = useState('');
  const [openTabs, setOpenTabs] = useState<{ id: number; title: string; url: string }[] | null>(null);
  const [ext, setExt] = useState(extensionVersion);
  // The extension marks the page when it loads; check again shortly in case it arrives after us.
  useEffect(() => { if (ext) return; const t = setInterval(() => { const v = extensionVersion(); if (v) { setExt(v); clearInterval(t); } }, 700); return () => clearInterval(t); }, [ext]);
  const bm = useRef<HTMLAnchorElement>(null);
  const href = bookmarkletHref(PUBLIC_URL);
  // React warns about javascript: URLs in JSX, so the bookmarklet link gets its href directly.
  useEffect(() => { bm.current?.setAttribute('href', href); }, [href, src, facts]);
  // figma
  const [figmaUrl, setFigmaUrl] = useState('');
  const [token, setToken] = useState(readFigmaToken);
  const [remember, setRemember] = useState(() => !!readFigmaToken());
  const [frames, setFrames] = useState<{ key: string; file: string; list: FrameChoice[] } | null>(null);
  // html
  const [html, setHtml] = useState('');

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };

  const chosen = () => DEVICE_SIZES.filter((d) => sizes.has(d.id));
  // Sent from the extension's toolbar button: look up the tab and ask before capturing it.
  const [pending, setPending] = useState<{ id: number; title: string; url: string } | null>(null);
  useEffect(() => {
    if (initialTab == null) return;
    let stop = false, tries = 0;
    const look = async () => {
      if (stop) return;
      if (!extensionVersion()) { if (++tries < 10) setTimeout(look, 300); else setErr('The Reader extension didn’t answer. Reload this page and try again.'); return; }
      try { const t = (await listOpenTabs()).find((x) => x.id === initialTab); if (!stop) { if (t) setPending(t); else setErr('That tab is no longer open.'); } } catch (e) { if (!stop) setErr((e as Error).message); }
    };
    void look();
    return () => { stop = true; };
  }, [initialTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async (c: Capture) => { try { await saveCapture(c); } catch { /* the capture still shows; it just won't reopen later */ } setCapture(c); };
  const analyzeUrl = () => run(async () => {
    if (!extensionVersion()) throw new Error('Install the Conversion Studio Reader extension (steps below) to analyze a page from its address, or use the bookmark.');
    if (extensionMajor() < 2) { setFacts(await readWithExtension(url, 'desktop')); return; }
    if (!sizes.size) throw new Error('Choose at least one device size.');
    try { await keep(await capturePage({ url }, chosen(), setProgress)); } finally { setProgress(''); }
  });
  const captureTab = (tabId: number) => run(async () => { try { await keep(await capturePage({ tabId }, chosen(), setProgress)); } finally { setProgress(''); setOpenTabs(null); } });
  const recapture = (extra: DeviceSize[]) => { if (!capture) return; void run(async () => { try { const c = await capturePage({ url: capture.url }, extra, setProgress); const shots = [...capture.shots.filter((s) => !c.shots.some((x) => x.device === s.device)), ...c.shots]; await keep({ ...capture, shots, failed: [...capture.failed, ...c.failed] }); } finally { setProgress(''); } }); };

  /** One screen without connections reads as a page; several screens (or a prototype) as a flow. */
  const show = (scr: FigmaScreens) => {
    const meta = { fileName: scr.fileName, url: scr.url, components: scr.components, componentSets: scr.componentSets };
    const f = buildFlow(scr);
    if (f.screens.length === 1 && !f.prototype) { setFacts(figmaToFacts(scr.screens[0].root, meta)); return; }
    setFlow(f);
  };

  const readFigma = (nodeId?: string) => run(async () => {
    const parsed = parseFigmaUrl(figmaUrl);
    if (!parsed) throw new Error('That isn’t a Figma file link. In Figma: Share → Copy link, or right-click a frame → Copy link to selection.');
    if (!token.trim()) throw new Error('Paste your Figma personal access token.');
    rememberFigmaToken(remember ? token.trim() : null);
    const id = nodeId ?? parsed.nodeId;
    if (!parsed.prototype && (!id || id === '0:1')) { const r = await listFrames(token.trim(), parsed.key); if (!r.frames.length) throw new Error('No frames found in that file.'); setFrames({ key: parsed.key, file: r.file, list: r.frames }); return; }
    try { show(await readFigmaScreens(token.trim(), parsed.key, id, figmaUrl.trim(), { prototype: parsed.prototype && !nodeId })); }
    catch (e) {
      // A link to a page or section rather than a frame: offer the frames instead.
      if (e instanceof FigmaError && !nodeId) { const r = await listFrames(token.trim(), parsed.key); setFrames({ key: parsed.key, file: r.file, list: r.frames }); setErr(`${e.message} Pick a frame below.`); return; }
      throw e;
    }
  });

  /** Ctrl/Cmd+V of layers copied in Figma: decoded here, nothing leaves the browser. */
  const onPaste = (dt: DataTransfer | null) => {
    if (!dt) return;
    const html = dt.getData('text/html'), text = dt.getData('text/plain').trim();
    setErr(''); setPasteNote('');
    if (html && isFigmaClipboard(html)) {
      try {
        const { meta, nodes } = decodeFigmaClipboard(html);
        const scr = sceneToScreens(nodes, meta);
        if (!scr.screens.length) throw new Error('Nothing to analyze in the copied layers. Copy whole screens (frames) or a section.');
        show(scr);
      } catch (e) {
        // The local reader failed: with a token, fetch the exact copied nodes from Figma instead.
        const meta = readFigmeta(html);
        if (meta.fileKey && meta.nodeIds.length && token.trim()) void run(async () => show(await readFigmaNodes(token.trim(), meta.fileKey!, meta.nodeIds, `https://www.figma.com/design/${meta.fileKey}/`)));
        else setErr(`${(e as Error).message}${meta.fileKey && meta.nodeIds.length ? ' Add a token below and paste again to read it from Figma instead.' : ''}`);
      }
      return;
    }
    if (parseFigmaUrl(text)) { setFigmaUrl(text); setFrames(null); setPasteNote('That’s a Figma link: it’s in the link field below. Add a token to read it, or copy the layers themselves (Ctrl/Cmd+C on the selection) and paste again.'); return; }
    if ([...dt.items].some((i) => i.type.startsWith('image/'))) { setErr('That’s an image (Copy as PNG). Use plain Copy (Ctrl/Cmd+C) in Figma so the layers and text come along.'); return; }
    setErr('No Figma layers in what you pasted. In Figma, select frames or a section and press Ctrl/Cmd+C, then paste here.');
  };
  // Paste anywhere in the dialog while the Figma tab is open (except into a text field).
  useEffect(() => {
    if (src !== 'figma' || facts || flow) return;
    const h = (e: ClipboardEvent) => { const t = e.target as HTMLElement | null; if (t && t.closest('input,textarea') && !t.closest('[data-paste-zone]')) return; e.preventDefault(); onPaste(e.clipboardData); };
    document.addEventListener('paste', h);
    return () => document.removeEventListener('paste', h);
  });

  const onFile = async (file?: File) => { if (!file) return; if (file.size > 5_000_000) { setErr('That file is over 5 MB.'); return; } setHtml(await file.text()); };

  // ---------------------------------------------------------------- production capture
  if (capture) return <CaptureStudio capture={capture} onClose={onClose} onBack={() => setCapture(null)} onCreate={onCreate} onRecapture={recapture} busy={busy} progress={progress || err} />;

  // ---------------------------------------------------------------- flow review
  if (flow) {
    const { answers, report, merged } = analyzeFlow(flow);
    if (edit) return <AuditWizard title={`Check the answers for “${answers.name}”`} intro="These answers were read from the screens. Green ones were found, amber ones are guesses, and red ones can’t be seen in the design, so check those." initial={answers} evidence={report.evidence} onClose={() => setEdit(false)} onCreate={(p) => onCreate({ ...enrichFromFacts(p, merged), live: report })} />;
    const setRole = (id: string, role: ScreenRole) => setFlow({ ...flow, screens: flow.screens.map((x) => (x.id === id ? { ...x, role } : x)) });
    const counts = { found: report.evidence.filter((e) => e.status === 'found').length, guess: report.evidence.filter((e) => e.status === 'guess').length, nf: report.evidence.filter((e) => e.status === 'not-found').length };
    const nameOf = (id: string | null) => flow.screens.find((x) => x.id === id)?.name;
    return (
      <Modal size="xl" title={`${flow.prototype ? 'Prototype' : 'Flow'} analysis: ${flow.screens.length} screens`} onClose={onClose} footer={<>
        <Btn variant="ghost" onClick={() => setFlow(null)}>Back</Btn>
        <Btn onClick={() => setEdit(true)}>Check and edit answers</Btn>
        <Btn variant="primary" onClick={() => onCreate({ ...enrichFromFacts(answersToPaywall(answers), merged), live: report })}>Create design and score it</Btn>
      </>}>
        <div className="max-h-[66vh] overflow-y-auto pr-1">
          <p className="mb-2 text-[12px] text-ink-600">{flow.prototype ? `In prototype order from “${nameOf(flow.start) ?? flow.screens[0].name}”.` : 'No prototype connections, so screens are in reading order (left to right, top to bottom).'} Each screen’s role is a guess from its content: correct it if it’s wrong, and the checks update.</p>
          <ol aria-label="Screens in the flow" className="mb-4 flex gap-2 overflow-x-auto pb-2">
            {flow.screens.map((x, i) => (
              <li key={x.id} className="flex flex-none items-center gap-2">
                <div className={cx('w-[170px] rounded-lg border-2 bg-surface p-2', ROLE_TONE[x.role])}>
                  <div className="truncate text-[12px] font-semibold text-ink-900" title={x.name}><span className="text-ink-500">{i + 1}.</span> {x.name}</div>
                  <label className="mt-1 block text-[11px] text-ink-500"><span className="sr-only">Role of “{x.name}”</span>
                    <select value={x.role} onChange={(e) => setRole(x.id, e.target.value as ScreenRole)} className="h-7 w-full rounded border border-ink-200 bg-surface px-1 text-[11.5px] text-ink-900">
                      {(Object.keys(ROLE_LABEL) as ScreenRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  </label>
                  <div className="mt-1 text-[11px] text-ink-500">{x.facts.texts.length} texts · {x.facts.buttons.length} buttons{x.facts.cards.length ? ` · ${x.facts.cards.length} plans` : ''}</div>
                  {flow.prototype && <div className="mt-0.5 truncate text-[11px] text-ink-600" title={x.links.map((l) => `“${l.label}” → ${l.to ? nameOf(l.to) : l.kind}`).join('\n')}>{x.links.length ? x.links.slice(0, 2).map((l) => `“${l.label.slice(0, 20)}” → ${l.to ? nameOf(l.to) : l.kind === 'url' && l.url === 'outside' ? 'not copied' : l.kind}`).join(', ') : 'No connections'}</div>}
                </div>
                {i < flow.screens.length - 1 && <span aria-hidden className="text-ink-400">→</span>}
              </li>
            ))}
          </ol>
          <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
            <section aria-label="Checks on the flow and its screens">
              <p className="mb-3 text-[12px] text-ink-600">Read: {report.read}.</p>
              <h3 className="mb-2 text-[13px] font-semibold">The flow and its screens</h3>
              <LiveChecksList checks={report.checks} />
            </section>
            <section aria-label="Answers read from the screens">
              <h3 className="text-[13px] font-semibold">Answers read from the screens</h3>
              <p className="mb-2 mt-0.5 text-[12px] text-ink-600">{counts.found} found, {counts.guess} guessed, {counts.nf} to check yourself. The design is rebuilt from the main plans screen; the other screens set the checkout answers.</p>
              <ul className="space-y-1">
                {report.evidence.map((e) => (
                  <li key={e.field} className="grid grid-cols-[110px_1fr] gap-2 border-t border-ink-100 pt-1 text-[12px]">
                    <span className="font-medium text-ink-700">{e.label}</span>
                    <span className="min-w-0"><span className={cx('mr-1.5 rounded px-1.5 py-px text-[11px] font-medium', STATUS[e.status].cls)}>{STATUS[e.status].label}</span><span className="text-ink-600">{e.note}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </Modal>
    );
  }

  // ---------------------------------------------------------------- review
  if (facts) {
    const { answers, report } = analyzeFacts(facts);
    const make = (a: AuditAnswers, r: LiveReport): Paywall => ({ ...enrichFromFacts(answersToPaywall(a), facts), live: r });
    if (edit) return <AuditWizard title={`Check the answers for “${answers.name}”`} intro="These answers were read from the page. Green ones were found on it, amber ones are guesses, and red ones can’t be seen from the page, so check those against the live page." initial={answers} evidence={report.evidence} onClose={() => setEdit(false)} onCreate={(p) => onCreate({ ...enrichFromFacts(p, facts), live: report })} />;
    const counts = { found: report.evidence.filter((e) => e.status === 'found').length, guess: report.evidence.filter((e) => e.status === 'guess').length, nf: report.evidence.filter((e) => e.status === 'not-found').length };
    return (
      <Modal size="xl" title={`Analysis: ${facts.source.title}`} onClose={onClose} footer={<>
        {!initialFacts && <Btn variant="ghost" onClick={() => setFacts(null)}>Back</Btn>}
        <Btn onClick={() => setEdit(true)}>Check and edit answers</Btn>
        <Btn variant="primary" onClick={() => onCreate(make(answers, report))}>Create design and score it</Btn>
      </>}>
        <div className="grid max-h-[64vh] gap-4 overflow-y-auto pr-1 lg:grid-cols-[1.1fr_1fr]">
          <section aria-label="Measured on the page">
            <p className="mb-2 text-[12px] text-ink-500">{facts.source.kind === 'figma' ? 'Figma frame' : facts.source.kind === 'web' ? 'Live page' : 'Pasted HTML'}{facts.source.url && <> · <a className="text-accent-700 underline" href={facts.source.url} target="_blank" rel="noreferrer noopener">{facts.source.url.replace(/^https?:\/\//, '').slice(0, 50)}</a></>} · read {new Date(facts.capturedAt).toLocaleString()}{facts.viewport && ` · ${facts.viewport.w}px wide`}</p>
            <p className="mb-3 text-[12px] text-ink-600">Read: {report.read}.</p>
            <h3 className="mb-2 text-[13px] font-semibold">Measured on the page</h3>
            {report.checks.length ? <LiveChecksList checks={report.checks} /> : <p className="text-[12px] text-ink-500">Nothing to measure.</p>}
          </section>
          <section aria-label="Answers read from the page">
            <h3 className="text-[13px] font-semibold">Answers read from the page</h3>
            <p className="mb-2 mt-0.5 text-[12px] text-ink-600">{counts.found} found, {counts.guess} guessed, {counts.nf} to check yourself. The score uses these answers, so correct anything that’s wrong with <strong>Check and edit answers</strong>.</p>
            <ul className="space-y-1">
              {report.evidence.map((e) => (
                <li key={e.field} className="grid grid-cols-[110px_1fr] gap-2 border-t border-ink-100 pt-1 text-[12px]">
                  <span className="font-medium text-ink-700">{e.label}</span>
                  <span className="min-w-0"><span className={cx('mr-1.5 rounded px-1.5 py-px text-[11px] font-medium', STATUS[e.status].cls)}>{STATUS[e.status].label}</span><span className="text-ink-600">{e.note}</span></span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Modal>
    );
  }

  // ---------------------------------------------------------------- source
  return (
    <Modal size="xl" title="Analyze a live design" onClose={onClose} footer={<><Btn variant="ghost" onClick={onManual}>Answer questions instead</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <p className="mb-3 text-[12.5px] leading-relaxed text-ink-600">Read an existing paywall or checkout (yours or a competitor’s): its text, prices, buttons, form fields and colours. You get measured checks (contrast, text and button sizes, pre-ticked boxes, timers) and a rebuilt design scored on every decision. Reading happens in your browser; nothing is sent to us.</p>
      <Segmented label="Source" value={src} onChange={(v: Src) => { setSrc(v); setErr(''); }} options={[{ value: 'web', label: 'Web page link' }, { value: 'figma', label: 'Figma' }, { value: 'html', label: 'Paste HTML' }]} />
      <div className="mt-3 max-h-[56vh] overflow-y-auto pr-1">
        {src === 'web' && (
          <div className="space-y-3 text-[12.5px]">
            {pending && (
              <div className="rounded-md border-2 border-accent-400 bg-accent-50/40 p-3">
                <h3 className="text-[13px] font-semibold text-ink-900">Analyze “{pending.title || pending.url}”?</h3>
                <p className="mt-0.5 text-ink-600">Sent from the Reader extension. The tab is captured as it is now (logged in, paywall open), at the sizes ticked below, without reloading. <span className="text-ink-500">{pending.url.replace(/^https?:\/\//, '').slice(0, 70)}</span></p>
                <div className="mt-2 flex gap-2"><Btn variant="primary" disabled={busy || !sizes.size} onClick={() => { const id = pending.id; setPending(null); captureTab(id); }}>{busy ? 'Capturing…' : 'Capture this tab'}</Btn><Btn variant="ghost" onClick={() => setPending(null)}>Cancel</Btn></div>
              </div>
            )}
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim() && !busy) analyzeUrl(); }}>
              <div className="min-w-[240px] flex-1"><Text label="Page address" value={url} onChange={setUrl} placeholder="https://example.com/pricing" /></div>
              <Btn type="submit" variant="primary" disabled={busy || !url.trim() || !ext}>{busy ? 'Capturing…' : 'Analyze page'}</Btn>
            </form>
            {(!ext || extensionMajor() >= 2) && (
              <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]"><legend className="sr-only">Device sizes</legend>
                <span className="font-medium text-ink-600">Capture at</span>
                {DEVICE_SIZES.map((d) => <label key={d.id} className="flex min-h-[28px] items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-accent-600" checked={sizes.has(d.id)} onChange={(e) => setSizes((s0) => { const n = new Set(s0); if (e.target.checked) n.add(d.id); else n.delete(d.id); return n; })} />{d.label} <span className="text-ink-500">{d.width}×{d.height}</span></label>)}
                {ext && <button type="button" disabled={busy} onClick={() => void run(async () => setOpenTabs(await listOpenTabs()))} className="ml-auto text-accent-700 underline">Capture a tab that’s already open…</button>}
              </fieldset>
            )}
            {openTabs && (
              <div className="rounded-md border border-ink-200 p-2">
                <p className="mb-1 text-[12px] text-ink-600">For pages behind a login, a cookie choice, or a paywall that appears after you do something: open it in another tab, get it to the state you want, then pick it here. It’s captured as it is, without reloading.</p>
                {openTabs.length ? <ul className="max-h-48 space-y-1 overflow-y-auto">{openTabs.map((t) => <li key={t.id}><button type="button" disabled={busy} onClick={() => captureTab(t.id)} className="w-full truncate rounded border border-ink-200 px-2 py-1 text-left text-[12px] hover:border-accent-400"><span className="font-medium">{t.title || t.url}</span> <span className="text-ink-500">{t.url.replace(/^https?:\/\//, '').slice(0, 60)}</span></button></li>)}</ul> : <p className="text-[12px] text-ink-500">No other web pages are open.</p>}
              </div>
            )}
            {busy && <p role="status" className="text-[12px] text-ink-600">{progress || 'Starting…'} A window opens with the page at each size and closes when done; Chrome shows a “started debugging this browser” bar meanwhile.</p>}
            {ext ? (
              extensionMajor() >= 2
                ? <p className="flex items-center gap-1.5 text-[12px] text-green-800"><span aria-hidden className="h-2 w-2 rounded-full bg-green-500" />Reader extension {ext} is installed. The page is loaded fresh at each size in a window of this browser, screenshotted and measured; nothing is sent anywhere.</p>
                : <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900">Reader extension {ext} is installed, but screenshots at phone, tablet and desktop sizes need version 2. <a className="font-medium underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the new version</a>, unzip it over the old folder, and press the reload icon on the extension in <code>chrome://extensions</code>. Until then, Analyze page reads the page without screenshots.</p>
            ) : (
              <div className="rounded-md border border-accent-300 bg-accent-50/40 p-3">
                <h3 className="text-[13px] font-semibold text-ink-900">Install the Reader extension once (Chrome, Edge, Brave, Arc)</h3>
                <p className="mt-0.5 text-ink-600">Browsers don’t let one website read another, so a small extension does the reading in your own browser. It only acts when you press <strong>Analyze page</strong> here.</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-800">
                  <li><a className="font-medium text-accent-700 underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the extension</a> and unzip it.</li>
                  <li>Open <code className="rounded bg-ink-100 px-1">chrome://extensions</code> (Edge: <code className="rounded bg-ink-100 px-1">edge://extensions</code>) and turn on <strong>Developer mode</strong>.</li>
                  <li>Click <strong>Load unpacked</strong> and choose the unzipped <strong>conversion-studio-reader</strong> folder.</li>
                  <li>Reload this page. The button above turns on.</li>
                </ol>
                <p className="mt-1.5 text-[11.5px] text-ink-500">It works with the app at goranlevacic-app.github.io. It can open and read pages only when this app asks, and sends nothing anywhere. Source: the <code>extension/</code> folder in the project.</p>
              </div>
            )}
            <details className="rounded-md border border-ink-200 p-2.5">
              <summary className="cursor-pointer text-[12px] font-medium text-ink-800">No extension? Use the bookmark instead</summary>
              <ol className="mt-2 list-decimal space-y-2.5 pl-5 text-ink-800">
                <li>Drag this button to your browser’s bookmarks bar (once):
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <a ref={bm} draggable onClick={(e) => { e.preventDefault(); if (url.trim() && ext) analyzeUrl(); else setErr('Drag this button to your bookmarks bar, open the page you want to analyze and click the bookmark there. To analyze straight from the address, install the Reader extension.'); }} className="inline-flex h-8 cursor-grab items-center gap-1.5 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white shadow hover:bg-accent-500"><Icon d={I.wand} size={12} /> Analyze in Conversion Studio</a>
                    <Btn size="xs" onClick={() => { void navigator.clipboard?.writeText(href).then(() => setErr(''), () => setErr('Couldn’t copy. Drag the button instead.')); }}>Copy as code</Btn>
                  </div>
                  <span className="mt-1 block text-[11.5px] text-ink-500">On a phone or tablet: copy it, add any bookmark, then edit it and paste the code as its address.</span>
                </li>
                <li>{url.trim() ? <a className="font-medium text-accent-700 underline" href={/^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`} target="_blank" rel="noreferrer noopener">Open the page</a> : 'Open the page'}, wait until it has fully loaded, and click the bookmark. The analysis opens here in a new tab.</li>
              </ol>
            </details>
          </div>
        )}
        {src === 'figma' && (
          <div className="space-y-3 text-[12.5px]">
            <div>
              <h3 className="text-[13px] font-semibold">Paste from Figma</h3>
              <p className="mt-0.5 text-ink-600">In Figma, select one screen, several screens, a whole section, or the screens of a prototype, and press <kbd className="rounded border border-ink-200 px-1">Ctrl/Cmd</kbd>+<kbd className="rounded border border-ink-200 px-1">C</kbd>. Then click below and press <kbd className="rounded border border-ink-200 px-1">Ctrl/Cmd</kbd>+<kbd className="rounded border border-ink-200 px-1">V</kbd>. No token needed: the layers are read in this browser.</p>
              <textarea data-paste-zone aria-label="Paste Figma layers here" value="" readOnly onPaste={(e) => { e.preventDefault(); onPaste(e.clipboardData); }} rows={3} className="mt-2 w-full cursor-text resize-none rounded-lg border-2 border-dashed border-accent-300 bg-accent-50/40 p-3 text-center text-[12.5px] text-ink-700 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none" placeholder="Click here, then paste (Ctrl/Cmd+V)" />
              {pasteNote && <p role="status" className="mt-1 text-[12px] text-ink-700">{pasteNote}</p>}
              <p className="mt-1 text-[11.5px] text-ink-500">Copied with prototype connections, the flow is followed screen by screen. Reading the clipboard relies on Figma’s internal format; if Figma changes it, use a link below.</p>
            </div>
            <h3 className="border-t border-ink-100 pt-3 text-[13px] font-semibold">Or use a link: frame, section or prototype</h3>
            <Text label="Figma link" value={figmaUrl} onChange={(v) => { setFigmaUrl(v); setFrames(null); }} placeholder="https://www.figma.com/design/…?node-id=12-34" hint="Right-click a frame or section → Copy link to selection. For a prototype, open it and use Share → Copy link: the flow is followed from its starting point. A file link lets you pick a frame." />
            <label className="block text-[11px] font-medium text-ink-500">Figma personal access token
              <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className={field} placeholder="figd_…" />
              <span className="mt-0.5 block font-normal text-ink-500">Figma → Settings → Security → <a className="text-accent-700 underline" href="https://www.figma.com/settings" target="_blank" rel="noreferrer noopener">Personal access tokens</a>. Give it only <strong>File content: read</strong>. It’s sent only to Figma.</span>
            </label>
            <label className="flex min-h-[28px] items-center gap-2 text-[12px] text-ink-700"><input type="checkbox" className="h-[18px] w-[18px] accent-accent-600" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) rememberFigmaToken(null); }} />Remember the token in this browser (not included in backups or sync)</label>
            <Btn variant="primary" disabled={busy || !figmaUrl.trim() || !token.trim()} onClick={() => readFigma()}>{busy ? 'Reading Figma…' : parseFigmaUrl(figmaUrl)?.prototype ? 'Read the prototype' : 'Read from Figma'}</Btn>
            {frames && (
              <div>
                <div className="mb-1 text-[12px] font-medium">Pick the frame to analyze in “{frames.file}”</div>
                <ul className="max-h-60 space-y-1 overflow-y-auto">{frames.list.map((fr) => (
                  <li key={fr.id}><button type="button" disabled={busy} onClick={() => readFigma(fr.id)} className="flex w-full items-center justify-between gap-2 rounded-md border border-ink-200 px-2.5 py-1.5 text-left hover:border-accent-400"><span className="min-w-0 truncate"><span className="font-medium">{fr.name}</span> <span className="text-ink-500">· {fr.page}</span></span><span className="flex-none text-[11px] tabular-nums text-ink-500">{fr.w}×{fr.h}</span></button></li>
                ))}</ul>
              </div>
            )}
            <p className="text-[11.5px] text-ink-500">Layers are read by name and content: buttons named “Button”/“CTA”, checkboxes named “Checkbox” (with “checked” in a variant), fields named “Input”. Already working in Figma? The Conversion Studio plugin can score the selected frame too.</p>
          </div>
        )}
        {src === 'html' && (
          <div className="space-y-3 text-[12.5px]">
            <p className="text-ink-600">In the browser, open the page, right-click → <em>Save page as…</em> (or open the developer tools and copy the &lt;html&gt; element), then upload or paste it. Scripts in it are never run.</p>
            <div className="flex flex-wrap items-center gap-2"><label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-ink-200 px-3 text-[12px] font-medium hover:bg-ink-100">Upload .html file<input type="file" accept=".html,.htm,text/html" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} /></label>{html && <span className="text-[12px] text-ink-500">{Math.round(html.length / 1024)} KB loaded</span>}</div>
            <label className="block text-[11px] font-medium text-ink-500">…or paste the HTML
              <textarea value={html} onChange={(e) => setHtml(e.target.value)} rows={7} spellCheck={false} className="mt-1 w-full rounded-md border border-ink-200 bg-surface p-2 font-mono text-[11.5px] text-ink-900" placeholder="<html>…" />
            </label>
            <Btn variant="primary" disabled={!html.trim()} onClick={() => { try { setFacts(collectFromHtml(html, url.trim())); } catch (e) { setErr((e as Error).message); } }}>Analyze HTML</Btn>
            <p className="text-[11.5px] text-ink-500">HTML has no layout, so contrast and sizes can’t be measured this way. The bookmarklet gets those.</p>
          </div>
        )}
        {err && <p role="alert" className="mt-3 text-[12px] text-red-700">{err}</p>}
      </div>
    </Modal>
  );
}
