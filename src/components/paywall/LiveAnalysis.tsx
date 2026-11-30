// "Analyze a live design": read a live web page (bookmarklet), a Figma frame (REST API) or pasted
// HTML, show what was found and measured, let the user correct the answers, then create a scored design.
import { useEffect, useRef, useState } from 'react';
import type { Paywall } from '../../paywall/types';
import { answersToPaywall, type AuditAnswers } from '../../paywall/audit';
import type { PageFacts } from '../../live/facts';
import { collectFromHtml, bookmarkletHref } from '../../live/collect';
import { parseFigmaUrl, listFrames, readFigmaFrame, readFigmaToken, rememberFigmaToken, FigmaError, type FrameChoice } from '../../live/figma';
import { analyzeFacts, enrichFromFacts, type LiveReport, type Evidence } from '../../live/analyze';
import { LiveChecksList } from './LiveChecks';
import { PUBLIC_URL } from '../../lib/share';
import { AuditWizard } from './AuditWizard';
import { Btn, Modal, Segmented, Text, Icon, I, cx } from '../ui';

type Src = 'web' | 'figma' | 'html';
const field = 'mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900';
const STATUS: Record<Evidence['status'], { label: string; cls: string }> = { found: { label: 'Found', cls: 'bg-green-100 text-green-900' }, guess: { label: 'Guess', cls: 'bg-amber-100 text-amber-900' }, 'not-found': { label: 'Check yourself', cls: 'bg-red-100 text-red-900' } };


export function LiveAnalysis({ onClose, onCreate, onManual, initialFacts }: { onClose: () => void; onCreate: (p: Paywall) => void; onManual: () => void; initialFacts?: PageFacts | null }) {
  const [src, setSrc] = useState<Src>('web');
  const [facts, setFacts] = useState<PageFacts | null>(initialFacts ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(false);
  // web
  const [url, setUrl] = useState('');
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

  const tryDirect = () => run(async () => {
    let u: URL; try { u = new URL(url.trim()); } catch { throw new Error('Enter the full address, starting with https://'); }
    let text: string;
    try { const r = await fetch(u.toString(), { credentials: 'omit' }); if (!r.ok) throw new Error(String(r.status)); text = await r.text(); }
    catch { throw new Error('That site doesn’t allow other websites to read it (most don’t). Use the bookmarklet below: it reads the page from inside your own browser tab.'); }
    setFacts(collectFromHtml(text, u.toString()));
  });

  const readFigma = (nodeId?: string) => run(async () => {
    const parsed = parseFigmaUrl(figmaUrl);
    if (!parsed) throw new Error('That isn’t a Figma file link. In Figma: Share → Copy link, or right-click a frame → Copy link to selection.');
    if (!token.trim()) throw new Error('Paste your Figma personal access token.');
    rememberFigmaToken(remember ? token.trim() : null);
    const id = nodeId ?? parsed.nodeId;
    if (!id || id === '0:1') { const r = await listFrames(token.trim(), parsed.key); if (!r.frames.length) throw new Error('No frames found in that file.'); setFrames({ key: parsed.key, file: r.file, list: r.frames }); return; }
    try { setFacts(await readFigmaFrame(token.trim(), parsed.key, id, figmaUrl.trim())); }
    catch (e) {
      // A link to a page or section rather than a frame: offer the frames instead.
      if (e instanceof FigmaError && !nodeId) { const r = await listFrames(token.trim(), parsed.key); setFrames({ key: parsed.key, file: r.file, list: r.frames }); setErr(`${e.message} Pick a frame below.`); return; }
      throw e;
    }
  });

  const onFile = async (file?: File) => { if (!file) return; if (file.size > 5_000_000) { setErr('That file is over 5 MB.'); return; } setHtml(await file.text()); };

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
      <Segmented label="Source" value={src} onChange={(v: Src) => { setSrc(v); setErr(''); }} options={[{ value: 'web', label: 'Web page link' }, { value: 'figma', label: 'Figma file' }, { value: 'html', label: 'Paste HTML' }]} />
      <div className="mt-3 max-h-[56vh] overflow-y-auto pr-1">
        {src === 'web' && (
          <div className="space-y-3 text-[12.5px]">
            <Text label="Page address" value={url} onChange={setUrl} placeholder="https://example.com/pricing" />
            <ol className="list-decimal space-y-2.5 pl-5 text-ink-800">
              <li>Drag this button to your browser’s bookmarks bar (once):
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <a ref={bm} draggable onClick={(e) => { e.preventDefault(); setErr('Drag it to the bookmarks bar instead of clicking it here. Then click the bookmark while you’re on the page you want to analyze.'); }} className="inline-flex h-8 cursor-grab items-center gap-1.5 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white shadow hover:bg-accent-500"><Icon d={I.wand} size={12} /> Analyze in Conversion Studio</a>
                  <Btn size="xs" onClick={() => { void navigator.clipboard?.writeText(href).then(() => setErr(''), () => setErr('Couldn’t copy. Drag the button instead.')); }}>Copy as code</Btn>
                </div>
                <span className="mt-1 block text-[11.5px] text-ink-500">On a phone or tablet: copy it, add any bookmark, then edit it and paste the code as its address.</span>
              </li>
              <li>{url.trim() ? <a className="font-medium text-accent-700 underline" href={/^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`} target="_blank" rel="noreferrer noopener">Open the page</a> : 'Open the page'}, wait until it has fully loaded, and click the bookmark. It works on pages behind your login too.</li>
              <li>The analysis opens here in a new tab. Nothing is sent to a server: the page data travels in the link itself.</li>
            </ol>
            <div className="rounded-md bg-ink-100 p-2.5 text-[12px] text-ink-700">
              <strong>Why a bookmark?</strong> Browsers don’t let one website read another, so the reading has to happen in the page’s own tab. Some sites can be read directly; it’s worth a try:
              <div className="mt-1.5"><Btn size="xs" disabled={busy || !url.trim()} onClick={tryDirect}>{busy ? 'Reading…' : 'Try reading directly'}</Btn></div>
            </div>
          </div>
        )}
        {src === 'figma' && (
          <div className="space-y-3 text-[12.5px]">
            <Text label="Figma link" value={figmaUrl} onChange={(v) => { setFigmaUrl(v); setFrames(null); }} placeholder="https://www.figma.com/design/…?node-id=12-34" hint="Best: right-click the paywall frame → Copy link to selection. A file link lets you pick a frame." />
            <label className="block text-[11px] font-medium text-ink-500">Figma personal access token
              <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className={field} placeholder="figd_…" />
              <span className="mt-0.5 block font-normal text-ink-500">Figma → Settings → Security → <a className="text-accent-700 underline" href="https://www.figma.com/settings" target="_blank" rel="noreferrer noopener">Personal access tokens</a>. Give it only <strong>File content: read</strong>. It’s sent only to Figma.</span>
            </label>
            <label className="flex min-h-[28px] items-center gap-2 text-[12px] text-ink-700"><input type="checkbox" className="h-[18px] w-[18px] accent-accent-600" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) rememberFigmaToken(null); }} />Remember the token in this browser (not included in backups or sync)</label>
            <Btn variant="primary" disabled={busy || !figmaUrl.trim() || !token.trim()} onClick={() => readFigma()}>{busy ? 'Reading Figma…' : 'Read from Figma'}</Btn>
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
