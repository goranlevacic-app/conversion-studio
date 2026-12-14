// Figma in the audit workspace: importing frames sent by the plugin (or its file), the confirmation
// before anything is added, and the layer inspector for imported frames.
import { useMemo, useState } from 'react';
import { sanitizeExport, type FigmaExport, FIGMA_PLUGIN_ZIP, IMAGE_ONLY } from '../../live/figmaImport';
import { isFigmaClipboard, pasteToExport } from '../../live/figmaPaste';
import type { LayerNode, Capture } from '../../live/capture';
import { PUBLIC_URL } from '../../lib/share';
import { Badge, Btn, Modal, cx } from '../ui';
import { fidelitySummary } from '../canvas/Fidelity';
import { figmaToken, setFigmaToken } from '../../figma/api';

export function FigmaImport({ onExport, open }: { onExport: (x: FigmaExport) => void; open?: boolean }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState('');
  // Reading the clipboard from a button needs the browser's permission; Ctrl/⌘ V works without it.
  const pasteNow = async () => {
    setErr('');
    try {
      const items = await navigator.clipboard.read();
      const it = items.find((i) => i.types.includes('text/html'));
      if (!it) { setErr(items.some((i) => i.types.some((t) => t.startsWith('image/'))) ? IMAGE_ONLY : 'The clipboard has no Figma selection. Copy frames in Figma first.'); return; }
      const html = await (await it.getType('text/html')).text();
      if (!isFigmaClipboard(html)) { setErr('The clipboard has no Figma selection. Copy frames in Figma first.'); return; }
      setBusy('Reading the Figma layers…');
      try { onExport((await pasteToExport(html, { onProgress: setBusy })).export); } finally { setBusy(''); }
    } catch (e) { setErr((e as Error).name === 'NotAllowedError' ? 'The browser didn’t allow reading the clipboard. Press Ctrl/⌘ V instead.' : (e as Error).message); }
  };
  const file = async (f: File | undefined) => {
    if (!f) return; setErr('');
    try { onExport(sanitizeExport(JSON.parse(await f.text()))); } catch (e) { setErr(e instanceof SyntaxError ? 'That file isn’t JSON.' : (e as Error).message); }
  };
  return (
    <details aria-label="Import from Figma" open={open} key={open ? 'open' : 'closed'} className="group mt-3 rounded-lg border border-border px-3 py-2 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <h2 id="figma-import-heading" tabIndex={-1} className="focus:outline-none">Import from Figma</h2>
        <svg width="12" height="12" viewBox="0 0 10 10" aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90"><path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </summary>
      <p className="mt-1.5 text-xs text-foreground"><strong>Quickest:</strong> select frames in Figma, press <kbd className="rounded border border-border px-1 text-2xs">Ctrl/⌘ C</kbd>, then <kbd className="rounded border border-border px-1 text-2xs">Ctrl/⌘ V</kbd> anywhere here. Layers, text, colours, Auto Layout and components come across; the preview is drawn here, so images and effects show as placeholders.</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <Btn size="xs" onClick={() => void pasteNow()}>Paste from clipboard</Btn>
        <label className="inline-flex h-6 cursor-pointer items-center rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground hover:border-border-strong focus-within:ring-2 focus-within:ring-ring">
          Open a .fig file
          <input type="file" accept=".fig" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setErr(''); setBusy('Reading the Figma file…'); try { const { figFileToExport } = await import('../../live/figmaPaste'); onExport((await figFileToExport(await f.arrayBuffer(), f.name, { onProgress: setBusy })).export); } catch (x) { setErr((x as Error).message); } finally { setBusy(''); } }} />
        </label>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">A .fig file (Figma → File → Save local copy) carries the images too, so nothing is missing.</p>
      <p className="mt-2 text-xs text-subtle-foreground"><strong>Exact rendering:</strong> in Figma, run the Conversion Studio plugin, select frames (or a section) and choose <strong>Send to audit</strong>. Figma renders the frames exactly as designed and sends their layers here. Nothing goes through a server.</p>
      <p className="mt-1 text-xs text-subtle-foreground"><a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${FIGMA_PLUGIN_ZIP}`} download>Download the plugin</a>, unzip, then in the Figma desktop app: Plugins → Development → Import plugin from manifest.</p>
      <label className="mt-1.5 block text-xs"><span className="text-subtle-foreground">Or import a file saved by the plugin</span>
        <input type="file" accept=".json,application/json" onChange={(e) => { void file(e.target.files?.[0]); e.target.value = ''; }} className="mt-1 block w-full text-xs file:mr-2 file:rounded file:border file:border-border file:bg-card file:px-2 file:py-1" /></label>
      <TokenField />
      {busy && <p role="status" className="mt-1 text-xs text-subtle-foreground">{busy}</p>}
      {err && <p role="alert" className="mt-1 text-xs text-destructive-text">{err}</p>}
    </details>
  );
}

export function ConfirmFigma({ data, onImport, onCancel }: { data: FigmaExport; onImport: (group: boolean) => void; onCancel: () => void }) {
  const [group, setGroup] = useState(data.group !== false);
  return (
    <Modal title="Import frames from Figma?" onClose={onCancel} footer={<><Btn onClick={onCancel}>Cancel</Btn><Btn variant="primary" onClick={() => onImport(group)}>Import and audit</Btn></>}>
      <p>From <strong>{data.file.name}</strong>{data.page ? <> · page “{data.page}”</> : null}. {data.frames.length} frame{data.frames.length === 1 ? '' : 's'}:</p>
      <ul className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto text-sm">{data.frames.map((f) => <li key={f.id} className="flex justify-between gap-2"><span className="truncate">{f.name}{f.startingPoint ? <span className="ml-1 text-muted-foreground">(prototype start)</span> : null}</span><span className="tabular-nums text-muted-foreground">{f.width}×{f.height}</span></li>)}</ul>
      <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={group} onChange={(e) => setGroup(e.target.checked)} />Treat frames with the same name at different widths as one page, so sizes can be compared</label>
      {(data.missingFonts.length > 0 || data.skipped.length > 0) && <ul className="mt-2 rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">{data.missingFonts.length > 0 && <li>Missing fonts (Figma rendered substitutes): {data.missingFonts.join(', ')}</li>}{data.skipped.map((s) => <li key={s}>Skipped: {s}</li>)}</ul>}
      {data.frames.some((f) => f.report) && <ul className="mt-2 space-y-1 rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">{data.frames.filter((f) => f.report).map((f) => { const s = fidelitySummary(f.report!); return <li key={f.id}><Badge tone={s.tone}>{s.tone === 'good' ? 'Matches Figma' : s.tone === 'warn' ? 'Small differences' : 'Differences'}</Badge> <strong>{f.name}</strong>: {s.text}</li>; })}</ul>}
      {data.via === 'paste' && <p className="mt-2 rounded-md bg-card-2 p-2 text-xs text-subtle-foreground"><strong>Pasted from Figma.</strong> Every layer was read from the clipboard and rebuilt editable, checked against Figma’s own positions and sizes{data.frames.some((f) => f.report?.reference && 'match' in f.report.reference) ? ' and Figma’s rendering' : ''}. Nothing was changed or optimised; the import report on the canvas lists any difference.</p>}
      <p className="mt-2 text-xs text-muted-foreground">Frames are stored only in this browser.</p>
    </Modal>
  );
}

const hex = (c?: { r: number; g: number; b: number; a: number }, o = 1) => { if (!c) return '—'; const h = '#' + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); const a = (c.a ?? 1) * o; return a < 0.99 ? `${h} at ${Math.round(a * 100)}%` : h; };
const ICON: Record<string, string> = { FRAME: '#', GROUP: '▢', TEXT: 'T', INSTANCE: '◇', COMPONENT: '❖', COMPONENT_SET: '❖', RECTANGLE: '▭', ELLIPSE: '○', VECTOR: '✎', LINE: '／', SECTION: '§' };

export const layerAt = (root: LayerNode, x: number, y: number): LayerNode | null => {
  let best: LayerNode | null = null;
  const walk = (n: LayerNode) => {
    if (n.visible === false) return;
    const b = n.absoluteBoundingBox;
    if (x < b.x || y < b.y || x > b.x + b.width || y > b.y + b.height) return;
    if (n !== root) best = n;
    n.children?.forEach(walk);
  };
  walk(root);
  return best;
};

/** Layer tree of the frame, and the chosen layer's properties. */
export function Layers({ root, cap, sel, onSel }: { root: LayerNode; cap: Capture; sel: string | null; onSel: (n: LayerNode | null) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set([root.id, ...(root.children ?? []).map((c) => c.id)]));
  const byId = useMemo(() => { const m = new Map<string, { n: LayerNode; path: string[] }>(); const w = (n: LayerNode, p: string[]) => { m.set(n.id, { n, path: p }); n.children?.forEach((c) => w(c, [...p, n.id])); }; w(root, []); return m; }, [root]);
  const chosen = sel ? byId.get(sel)?.n ?? null : null;
  // Opening the path to a layer picked on the canvas.
  const path = sel ? byId.get(sel)?.path ?? [] : [];
  const isOpen = (id: string) => open.has(id) || path.includes(id);
  const match = (n: LayerNode): boolean => !q || n.name.toLowerCase().includes(q.toLowerCase()) || (n.characters ?? '').toLowerCase().includes(q.toLowerCase()) || (n.children ?? []).some(match);
  const frameName = (id?: string | null) => (id ? (cap.figma?.allFrames ?? cap.figma?.frames)?.find((f) => f.id === id)?.name ?? cap.shots.find((s) => s.frameId === id)?.frameName ?? `layer ${id}` : '');
  const row = (n: LayerNode, depth: number): JSX.Element | null => {
    if (!match(n)) return null;
    const kids = n.children ?? [], o = isOpen(n.id) || !!q;
    return (
      <li key={n.id}>
        <div className={cx('flex items-center rounded', sel === n.id ? 'bg-accent-100' : 'hover:bg-hover', n.visible === false && 'opacity-50')} style={{ paddingLeft: depth * 12 }}>
          {kids.length ? <button type="button" aria-label={o ? `Collapse ${n.name}` : `Expand ${n.name}`} aria-expanded={o} onClick={() => { const s = new Set(open); if (s.has(n.id)) s.delete(n.id); else s.add(n.id); setOpen(s); }} className="h-6 w-5 text-2xs text-muted-foreground">{o ? '▾' : '▸'}</button> : <span className="w-5" />}
          <button type="button" onClick={() => onSel(sel === n.id ? null : n)} aria-pressed={sel === n.id} className="flex min-h-[24px] min-w-0 flex-1 items-center gap-1.5 text-left text-xs">
            <span aria-hidden className="w-3 text-center text-2xs text-muted-foreground">{ICON[n.type] ?? '·'}</span>
            <span className="truncate">{n.type === 'TEXT' && n.characters ? n.characters.slice(0, 40) : n.name}</span>
            {n.layout && <span title="Auto Layout" aria-hidden className="flex-none rounded bg-muted px-1 text-2xs text-subtle-foreground">{n.layout.mode === 'HORIZONTAL' ? '→' : n.layout.mode === 'VERTICAL' ? '↓' : '▦'}</span>}
            {(n.interactions?.length ?? 0) > 0 && <span title="Prototype link" aria-hidden className="flex-none text-2xs text-primary-text">⇢</span>}
            <span className="sr-only">{n.layout ? ', Auto Layout' : ''}{n.interactions?.length ? ', prototype link' : ''}</span>
          </button>
        </div>
        {kids.length > 0 && o && <ul>{kids.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  const props: [string, string][] = [];
  if (chosen) {
    const b = chosen.absoluteBoundingBox;
    props.push(['Type', chosen.type.toLowerCase().replace('_', ' ')], ['Position', `${Math.round(b.x)}, ${Math.round(b.y)}`], ['Size', `${Math.round(b.width)}×${Math.round(b.height)}`]);
    if (chosen.layout) props.push(['Auto Layout', `${chosen.layout.mode.toLowerCase()}${chosen.layout.wrap ? ', wraps' : ''}, gap ${chosen.layout.gap ?? 0}`], ['Padding', (chosen.layout.padding ?? [0, 0, 0, 0]).join(' ')], ['Alignment', `${(chosen.layout.primary ?? '').toLowerCase()} / ${(chosen.layout.counter ?? '').toLowerCase()}`], ['Sizing', (chosen.layout.sizing ?? []).map((x) => x.toLowerCase()).join(' / ') || '—']);
    if (chosen.constraints) props.push(['Constraints', `${chosen.constraints.horizontal.toLowerCase()} · ${chosen.constraints.vertical.toLowerCase()}`]);
    if (chosen.component) props.push(['Component', `${chosen.component.set ? `${chosen.component.set} / ` : ''}${chosen.component.name}`], ...Object.entries(chosen.component.props ?? {}).map(([k, v]) => [`  ${k}`, v] as [string, string]));
    if (chosen.characters !== undefined) props.push(['Text', chosen.characters.slice(0, 200)]);
    if (chosen.style?.fontSize) props.push(['Font', `${chosen.style.fontFamily ?? '?'} ${chosen.style.fontSize}px, weight ${chosen.style.fontWeight ?? '?'}${chosen.style.lineHeightPx ? `, line ${Math.round(chosen.style.lineHeightPx * 10) / 10}px` : ''}${chosen.style.letterSpacing ? `, tracking ${chosen.style.letterSpacing}px` : ''}`]);
    const fills = (chosen.fills ?? []).filter((f) => f.visible !== false);
    if (fills.length) props.push(['Fill', fills.map((f) => (f.type === 'SOLID' ? hex(f.color, f.opacity) : f.type.toLowerCase().replace('_', ' '))).join(', ')]);
    const strokes = (chosen.strokes ?? []).filter((f) => f.visible !== false);
    if (strokes.length) props.push(['Stroke', `${strokes.map((f) => (f.type === 'SOLID' ? hex(f.color) : f.type.toLowerCase())).join(', ')}, ${chosen.strokeWeight ?? 1}px`]);
    if (chosen.cornerRadius) props.push(['Corner radius', `${chosen.cornerRadius}px`]);
    if (chosen.effects?.length) props.push(['Effects', chosen.effects.map((e) => e.toLowerCase().replace(/_/g, ' ')).join(', ')]);
    if (chosen.opacity !== undefined) props.push(['Opacity', `${Math.round(chosen.opacity * 100)}%`]);
    for (const it of chosen.interactions ?? []) for (const a of it.actions) if (a) props.push(['Prototype', `${it.trigger.type.toLowerCase().replace(/_/g, ' ')} → ${a.type === 'NODE' ? `${(a.navigation ?? 'navigate').toLowerCase()} to “${frameName(a.destinationId)}”` : a.type === 'URL' ? `open ${a.url}` : a.type.toLowerCase()}`]);
  }
  const fileKey = cap.figma?.fileKey;
  return (
    <div className="space-y-2">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a layer or text" aria-label="Find a layer" className="h-8 w-full rounded-md border border-border bg-card px-2 text-sm" />
      <p className="text-2xs text-muted-foreground">Click a layer, or click the design to pick the layer under the pointer.</p>
      {chosen && (
        <section aria-label="Layer properties" className="rounded-md border border-accent-300 bg-primary-soft/40 p-2">
          <div className="flex items-baseline justify-between gap-2"><h3 className="truncate text-sm font-semibold">{chosen.name}</h3>{fileKey && <a className="flex-none text-xs font-medium text-primary-text underline" href={`https://www.figma.com/design/${fileKey}/?node-id=${encodeURIComponent(chosen.id.replace(/:/g, '-'))}`} target="_blank" rel="noreferrer">Open in Figma</a>}</div>
          <table className="mt-1 w-full text-xs"><tbody>{props.map(([k, v], i) => <tr key={i} className="border-t border-border align-top"><th scope="row" className="w-28 whitespace-pre py-0.5 pr-2 text-left font-medium text-subtle-foreground">{k}</th><td className="py-0.5 break-words">{v}</td></tr>)}</tbody></table>
        </section>
      )}
      <ul aria-label="Layers" className="max-h-[60vh] overflow-y-auto">{row(root, 0)}</ul>
    </div>
  );
}

/** A Figma personal access token, entered by the user, kept in this browser. With it, pasted frames get their
 *  images and Figma's own rendering for comparison. */
function TokenField() {
  const [has, setHas] = useState(() => !!figmaToken());
  const [v, setV] = useState('');
  return (
    <div className="mt-2 rounded-md border border-border p-2 text-xs">
      <p className="text-subtle-foreground"><strong>Images and Figma’s rendering for pasted frames.</strong> Figma’s clipboard carries the layers but not the images. With a Figma personal access token (Figma → Settings → Security → Personal access tokens, read access to files), images are fetched and Figma renders each pasted frame so the import can be compared pixel by pixel. The token stays in this browser and is sent only to api.figma.com.</p>
      {has ? <p className="mt-1 flex items-center gap-2"><span className="text-success-text">Token saved in this browser.</span><Btn size="xs" variant="ghost" onClick={() => { setFigmaToken(''); setHas(false); }}>Remove</Btn></p> : (
        <form className="mt-1 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { setFigmaToken(v); setV(''); setHas(true); } }}>
          <label className="sr-only" htmlFor="figma-token">Figma personal access token</label>
          <input id="figma-token" type="password" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} placeholder="Figma token" className="h-7 min-w-0 flex-1 rounded border border-border bg-card px-1.5" />
          <Btn size="xs" type="submit">Save</Btn>
        </form>
      )}
    </div>
  );
}
