// Design analysis → Typography and Colour: the type system and colour system the page actually uses, drawn
// on the page, with the proposed type scale beside the original and an editable colour token set.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Capture } from '../../live/capture';
import { analyseHierarchy } from '../../intel/hierarchy';
import { analyseTypography, TYPE_LIMITS, type Typography } from '../../intel/typography';
import { analyseColour, colourTokens, tokensToCss, tokensToJson, elementsUsing, COLOUR_LIMITS, type Colour, type ColourToken, type ColourUse } from '../../intel/colour';
import { deltaE, parseColor } from '../../system/analyze';
import { contrastRatio, parseRgb } from '../../intel/hierarchy';
import { devicesOf, renderableOf } from '../../intel/source';
import { cache, typeCache, colourCache } from './cache';
import { navigate } from '../shell/Nav';
import { Badge, Btn, EmptyState, Segmented, cx } from '../ui';

type Finding = { id: string; severity: 'major' | 'minor'; measured: boolean; title: string; evidence: string; why: string; fix: string; alternatives: string[]; validate: string; els: string[] };

/** Findings with their evidence, as every Design analysis tab shows them. */
export function Findings({ flags, passed, note, onShow }: { flags: Finding[]; passed: number; note: ReactNode; onShow: (els: string[]) => void }) {
  return (
    <>
      <p className="rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">{note}</p>
      {!flags.length ? <p className="text-success-text">No problems found by the {passed} checks that ran.</p> : (
        <ul className="space-y-2">{flags.map((f) => (
          <li key={f.id} className="rounded-md border border-border p-2">
            <p className="font-medium"><Badge tone={f.severity === 'major' ? 'bad' : 'warn'}>{f.severity === 'major' ? 'Major' : 'Minor'}</Badge> <Badge tone="neutral">{f.measured ? 'Measured' : 'Judged'}</Badge> {f.title}</p>
            <dl className="mt-1 space-y-1 text-xs">
              <div><dt className="inline font-medium">Evidence: </dt><dd className="inline">{f.evidence}</dd></div>
              <div><dt className="inline font-medium">Why it matters: </dt><dd className="inline">{f.why}</dd></div>
              <div><dt className="inline font-medium">Suggested change: </dt><dd className="inline">{f.fix}</dd></div>
              <div><dt className="inline font-medium">Alternatives: </dt><dd className="inline">{f.alternatives.join('; ')}.</dd></div>
              <div><dt className="inline font-medium">Validate with: </dt><dd className="inline">{f.validate}</dd></div>
            </dl>
            {f.els.length > 0 && <button type="button" className="mt-1 text-xs font-medium text-primary-text underline" onClick={() => onShow(f.els.slice(0, 30))}>Show on the page</button>}
          </li>))}</ul>
      )}
    </>
  );
}

/** The page copy in an iframe, scaled to fit, analysed once it has loaded. */
export function usePageFrame(cap: Capture, device: string, run: (d: Document, w: Window) => void) {
  const src = useMemo(() => renderableOf(cap, device), [cap, device]);
  const frame = useRef<HTMLIFrameElement>(null), box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => { const el = box.current; if (!el || !src) return; const m = () => setFit(Math.min(1, (el.clientWidth - 24) / src.width)); m(); const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect(); }, [src]);
  const runRef = useRef(run); runRef.current = run;
  const onLoad = useCallback(() => {
    const d = frame.current?.contentDocument, w = frame.current?.contentWindow; if (!d || !w) return;
    d.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
    void Promise.race([(d as Document & { fonts?: FontFaceSet }).fonts?.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => runRef.current(d, w));
  }, []);
  return { src, frame, box, fit, onLoad };
}

/** Draws an overlay layer inside the page copy; returns helpers for boxes and labels. */
export function overlay(d: Document) {
  d.getElementById('cs-intel')?.remove();
  const layer = d.createElement('div'); layer.id = 'cs-intel';
  layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483647';
  d.body.appendChild(layer);
  const add = (css: string, text?: string) => { const x = d.createElement('div'); x.style.cssText = 'position:absolute;box-sizing:border-box;' + css; if (text) x.textContent = text; layer.appendChild(x); return x; };
  const boxOf = (id: string) => { const el = d.querySelector(`[data-cs-id="${id}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + d.defaultView!.scrollX, y: r.top + d.defaultView!.scrollY, w: r.width, h: r.height }; };
  const outline = (id: string, colour: string, label?: string) => { const b = boxOf(id); if (!b) return null; add(`left:${b.x - 2}px;top:${b.y - 2}px;width:${b.w + 4}px;height:${b.h + 4}px;border:2px solid ${colour};border-radius:3px`); if (label) add(`left:${b.x}px;top:${Math.max(0, b.y - 18)}px;background:${colour};color:#fff;font:600 11px/16px system-ui,sans-serif;padding:0 5px;border-radius:3px;white-space:nowrap`, label); return b; };
  return { add, boxOf, outline };
}

export function FrameShell({ src, frame, box, fit, onLoad, title, status, err, children }: ReturnType<typeof usePageFrame> & { title: string; status: string | null; err: string; children?: ReactNode }) {
  if (!src) return null;
  return (
    <div ref={box} className="relative min-h-[420px] overflow-auto bg-muted p-3">
      {children}
      <div style={{ width: src.width * fit, height: src.height * fit }} className="mx-auto">
        <iframe ref={frame} title={title} srcDoc={src.html} sandbox="allow-same-origin" onLoad={onLoad}
          className="origin-top-left bg-white shadow-frame" style={{ width: src.width, height: src.height, border: 0, transform: `scale(${fit})` }} />
      </div>
      {status && !err && <p role="status" className="absolute left-4 top-4 rounded bg-card px-2 py-1 text-xs shadow">{status}</p>}
      {err && <p role="alert" className="absolute left-4 top-4 rounded bg-danger-50 px-2 py-1 text-xs text-destructive-text border border-danger-200">The analysis failed on this page: {err}</p>}
    </div>
  );
}
export const noCopy = <EmptyState title="No copy of this page to analyse" body="Typography and colour are measured on the page itself. Captures made with Reader extension 2.8 keep a copy at every width; open the page in Page audits and take one from the canvas, or capture it again." actions={<Btn onClick={() => navigate('audit')}>Open Page audits</Btn>} />;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const Bar = ({ share, colour = 'bg-accent-500' }: { share: number; colour?: string }) => <span aria-hidden className="inline-block h-1.5 w-16 overflow-hidden rounded bg-muted align-middle"><span className={cx('block h-full', colour)} style={{ width: `${Math.max(2, Math.min(100, share * 100))}%` }} /></span>;

// ---------------------------------------------------------------- typography

type TShow = { offScale: boolean; long: boolean; preview: boolean };
export function TypographyView({ cap, device }: { cap: Capture; device: string }) {
  const key = `${cap.id}:${device}`;
  const [t, setT] = useState<Typography | null>(() => typeCache.get(key) ?? null);
  const [err, setErr] = useState('');
  const [show, setShow] = useState<TShow>({ offScale: true, long: false, preview: false });
  const [sel, setSel] = useState<number | null>(null);
  const [focus, setFocus] = useState<string[]>([]);
  const pf = usePageFrame(cap, device, (d, w) => { try { const hh = cache.get(key) ?? analyseHierarchy(d, w); cache.set(key, hh); const r = analyseTypography(d, w, hh); typeCache.set(key, r); setT(r); setErr(''); } catch (e) { setErr((e as Error).message); } });
  const [widths, setWidths] = useState<{ label: string; body: number; largest: number; h1: number | null; scale: string; fit: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const compareWidths = async () => {
    setBusy(true);
    const { inFrame } = await import('../../figma/validate');
    const out: NonNullable<typeof widths> = [];
    for (const dv of devicesOf(cap)) {
      const s = renderableOf(cap, dv.id); if (!s || (!dv.own && cap.mode !== 'figma')) continue;
      try { const r = await inFrame(s.html, s.width, s.height, (d, w) => analyseTypography(d, w, analyseHierarchy(d, w))); out.push({ label: dv.label, body: r.body.px, largest: r.sizes[0]?.px ?? r.body.px, h1: r.headings.find((x) => x.level === 1)?.px ?? null, scale: r.scale.ratioName, fit: r.scale.fit }); } catch { /* a width that fails is left out */ }
    }
    setWidths(out); setBusy(false);
  };
  // Overlay, and the proposed scale previewed on the page.
  useEffect(() => {
    const d = pf.frame.current?.contentDocument; if (!d?.body || !t) return;
    const proposedOf = new Map(t.sizes.map((s) => [s.px, s.proposed]));
    for (const r of t.runs) {
      const el = d.querySelector<HTMLElement>(`[data-cs-id="${r.el}"]`); if (!el) continue;
      if (!el.hasAttribute('data-cs-fs')) el.setAttribute('data-cs-fs', el.style.fontSize);
      el.style.fontSize = show.preview && proposedOf.has(r.size) ? `${proposedOf.get(r.size)}px` : el.getAttribute('data-cs-fs') ?? '';
    }
    const o = overlay(d);
    if (show.offScale) for (const s of t.sizes) if (!s.onScale) for (const id of s.els.slice(0, 40)) o.outline(id, '#dc2626', show.preview ? undefined : `${s.px}px → ${s.proposed}px`);
    if (show.long) for (const r of t.runs) if (r.perLine && r.perLine > TYPE_LIMITS.measure && r.lines >= 3) o.outline(r.el, '#d97706', `~${r.perLine} characters a line`);
    if (sel !== null) for (const id of t.sizes.find((s) => s.px === sel)?.els ?? []) o.outline(id, '#2563eb');
    for (const id of focus) o.outline(id, '#2563eb');
    const first = focus[0] ?? (sel !== null ? t.sizes.find((s) => s.px === sel)?.els[0] : undefined);
    if (first) { const b = o.boxOf(first); if (b) d.defaultView!.scrollTo({ top: Math.max(0, b.y - 120), behavior: 'smooth' }); }
  }, [t, show, sel, focus, pf.frame]);
  if (!pf.src) return noCopy;
  const famStack = (name: string) => `"${name}", system-ui, sans-serif`;
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[280px_minmax(0,1fr)_400px]">
      <aside aria-label="Typography" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <section>
          <h3 className="mb-1 font-semibold">Show on the page</h3>
          <label className="flex min-h-7 items-center gap-2"><input type="checkbox" checked={show.offScale} onChange={(e) => setShow({ ...show, offScale: e.target.checked })} className="accent-primary" />Sizes off the scale</label>
          <label className="flex min-h-7 items-center gap-2"><input type="checkbox" checked={show.long} onChange={(e) => setShow({ ...show, long: e.target.checked })} className="accent-primary" />Lines over {TYPE_LIMITS.measure} characters</label>
          <label className="flex min-h-7 items-center gap-2"><input type="checkbox" checked={show.preview} onChange={(e) => setShow({ ...show, preview: e.target.checked })} className="accent-primary" />Preview the proposed scale</label>
          {show.preview && <p className="text-2xs text-muted-foreground">Each text element is set to its proposed size; spacing is left as it is.</p>}
        </section>
        {t && (
          <>
            <section aria-label="Body text">
              <h3 className="mb-0.5 font-semibold">Body text <span className="font-normal text-muted-foreground">measured</span></h3>
              <p>{t.body.family} {t.body.px}px, weight {t.body.weight}, line height {t.body.lineHeight ? `${t.body.lineHeight}×` : 'normal'}.</p>
              <p className="text-subtle-foreground">{t.measure.paragraphs ? `Line length: median ${t.measure.median} characters over ${t.measure.paragraphs} paragraph${t.measure.paragraphs === 1 ? '' : 's'}${t.measure.tooLong ? `, ${t.measure.tooLong} over ${TYPE_LIMITS.measure}` : ''}.` : 'No paragraphs of three lines or more to measure line length on.'}</p>
              <p className="text-subtle-foreground">{pct(t.lowContrast.share)} of the text is below the WCAG contrast minimum (4.5:1, or 3:1 when large).</p>
            </section>
            <section aria-label="Font families">
              <h3 className="mb-0.5 font-semibold">Families</h3>
              <ul>{t.families.slice(0, 6).map((f) => <li key={f.name} className="flex min-h-7 items-center gap-2"><Bar share={f.share} /><span className="truncate" style={{ fontFamily: famStack(f.name) }}>{f.name}</span><span className="ml-auto tabular-nums text-muted-foreground">{pct(f.share)}</span></li>)}</ul>
              <p className="text-2xs text-muted-foreground">First family in each element’s font stack; the font the browser actually used isn’t visible to the page.</p>
            </section>
            <section aria-label="Font weights">
              <h3 className="mb-0.5 font-semibold">Weights</h3>
              <ul>{t.weights.map((w) => <li key={w.weight} className="flex min-h-7 items-center gap-2"><Bar share={w.share} /><span style={{ fontWeight: w.weight }}>{w.weight}</span><span className="ml-auto tabular-nums text-muted-foreground">{pct(w.share)}</span></li>)}</ul>
            </section>
            <section aria-label="Heading levels">
              <h3 className="mb-0.5 font-semibold">Heading levels</h3>
              {t.headings.length ? <p>{t.headings.map((x) => `h${x.level} ${x.px}px${x.count > 1 ? ` (${x.count})` : ''}`).join(' · ')}</p> : <p className="text-muted-foreground">No heading markup.</p>}
            </section>
            <section aria-label="Across widths">
              <h3 className="mb-0.5 font-semibold">Across widths</h3>
              {!widths ? <Btn size="sm" onClick={() => void compareWidths()} disabled={busy}>{busy ? 'Measuring…' : 'Compare the captured widths'}</Btn> : !widths.length ? <p className="text-muted-foreground">No other widths with their own copy.</p> : (
                <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Width</th><th className="font-medium">Body</th><th className="font-medium">h1</th><th className="font-medium">Largest</th><th className="font-medium">Scale</th></tr></thead>
                  <tbody>{widths.map((w) => <tr key={w.label} className="border-t border-border"><td className="py-0.5">{w.label}</td><td className="tabular-nums">{w.body}</td><td className="tabular-nums">{w.h1 ?? '–'}</td><td className="tabular-nums">{w.largest}</td><td>{w.scale} {pct(w.fit)}</td></tr>)}</tbody></table>
              )}
              <p className="mt-0.5 text-2xs text-muted-foreground">Measured per captured width: whether headings step down on phones and body text stays readable.</p>
            </section>
            <section aria-label="Not evaluated">
              <h3 className="mb-0.5 font-semibold">Not evaluated</h3>
              <ul className="list-disc pl-4 text-subtle-foreground">{t.notEvaluated.map((n) => <li key={n}>{n}</li>)}</ul>
            </section>
          </>
        )}
      </aside>
      <FrameShell {...pf} title={`Page copy for typography, ${pf.src.label}`} status={t ? null : 'Measuring the type…'} err={err} />
      <aside aria-label="Type scale and findings" className="min-h-0 space-y-3 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        {t && (
          <section aria-label="Type scale">
            <h3 className="font-semibold">Type scale: original and proposed</h3>
            <p className="text-subtle-foreground">The closest scale is the <strong>{t.scale.ratioName}</strong> (×{t.scale.ratio} from the {t.body.px}px body); it explains <strong>{pct(t.scale.fit)}</strong> of the {t.sizes.length} sizes in use. The proposal keeps the body size{t.scale.consolidates ? ` and merges ${t.scale.consolidates} size${t.scale.consolidates === 1 ? '' : 's'} into a neighbour` : ''}.</p>
            <p className="mb-1 text-xs text-muted-foreground">Proposed sizes: {[...new Set(t.sizes.map((x) => x.proposed))].sort((a, b) => b - a).join(' · ')}px, {new Set(t.sizes.map((x) => x.proposed)).size} of the scale’s steps from {t.scale.proposed[0].px} to {t.scale.proposed[t.scale.proposed.length - 1].px}px</p>
            <table className="w-full table-fixed text-xs">
              <thead><tr className="text-left text-muted-foreground"><th className="w-[46%] font-medium">Original</th><th className="w-[8%]" /><th className="w-[46%] font-medium">Proposed</th></tr></thead>
              <tbody>{t.sizes.map((s) => (
                <tr key={s.px} className={cx('cursor-pointer border-t border-border align-top hover:bg-hover', sel === s.px && 'bg-primary-soft')} onClick={() => setSel(sel === s.px ? null : s.px)}>
                  <td className="py-1 pr-1">
                    <div className="overflow-hidden whitespace-nowrap leading-tight" style={{ fontSize: s.px, fontFamily: famStack(t.body.family) }} aria-hidden>{s.sample || 'Aa'}</div>
                    <div className="text-2xs text-muted-foreground"><span className={cx('tabular-nums', !s.onScale && 'font-semibold text-destructive-text')}>{s.px}px</span> · {s.roles.join(', ')} · {pct(s.share)}{!s.onScale && ' · off the scale'}</div>
                  </td>
                  <td className="pt-1 text-center text-muted-foreground">→</td>
                  <td className="py-1 pl-1">
                    <div className="overflow-hidden whitespace-nowrap leading-tight" style={{ fontSize: s.proposed, fontFamily: famStack(t.body.family) }} aria-hidden>{s.sample || 'Aa'}</div>
                    <div className="text-2xs text-muted-foreground"><span className="tabular-nums">{s.proposed}px</span>{s.proposed === s.px ? ' · unchanged' : ` · ${s.proposed > s.px ? '+' : ''}${Math.round((s.proposed - s.px) * 10) / 10}px`}</div>
                  </td>
                </tr>))}</tbody>
            </table>
            <p className="mt-1 text-2xs text-muted-foreground">Select a row to see where that size is used. The proposal is a suggestion from measured sizes; the ratio is a convention, not a measured effect.</p>
          </section>
        )}
        {t && <Findings flags={t.flags} passed={t.passed.length} onShow={setFocus} note={<>Sizes, lines, weights and contrast are <strong>measured</strong>. Limits such as how many weights or how long a line are <strong>judged</strong> against stated thresholds; each finding says which.</>} />}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- colour

export const TOKENS_KEY = (cap: string) => `conversion-studio/intel/tokens/v1/${cap}`;
export const readEdits = (k: string): Record<string, string> => { try { const v = JSON.parse(localStorage.getItem(k) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
export const writeEdits = (k: string, v: Record<string, string>) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };
const ROLE_LABEL: Record<string, string> = { primary: 'Primary', secondary: 'Secondary', accent: 'Accent', neutral: 'Neutral', danger: 'Danger', success: 'Success', warning: 'Warning' };
const rgbOf = (hex: string) => { const c = parseColor(hex); return c ? ([c.r, c.g, c.b, 1] as [number, number, number, number]) : null; };
const dEhex = (a: string, b: string) => { const x = parseColor(a), y = parseColor(b); return x && y ? deltaE(x, y) : 0; };

export function ColourView({ cap, device }: { cap: Capture; device: string }) {
  const key = `${cap.id}:${device}`;
  const [k, setK] = useState<Colour | null>(() => colourCache.get(key) ?? null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'page' | 'map'>('page');
  const [preview, setPreview] = useState(false);
  const [focus, setFocus] = useState<string[]>([]);
  // A colour chosen in the list: every element painting with it, outlined on the page.
  const [traced, setTraced] = useState<{ group: number; list: ColourUse[]; total: number } | null>(null);
  const trace = (g: Colour['groups'][number]) => {
    if (traced?.group === g.id) { setTraced(null); setFocus([]); return; }
    // The page must be showing to measure it (the distribution map hides it).
    setMode('page');
    window.setTimeout(() => { const d = pf.frame.current?.contentDocument, w = pf.frame.current?.contentWindow; if (!d?.body || !w) return; const r = elementsUsing(d, w, g); setTraced({ group: g.id, ...r }); setFocus(r.list.map((x) => x.id)); }, 60);
  };
  const [edits, setEditsState] = useState<Record<string, string>>(() => readEdits(TOKENS_KEY(cap.id)));
  const setEdit = (name: string, v: string | null) => { const n = { ...edits }; if (v === null) delete n[name]; else n[name] = v; setEditsState(n); writeEdits(TOKENS_KEY(cap.id), n); };
  const pf = usePageFrame(cap, device, (d, w) => { try { const hh = cache.get(key) ?? analyseHierarchy(d, w); cache.set(key, hh); const r = analyseColour(d, w, hh); colourCache.set(key, r); setK(r); setErr(''); } catch (e) { setErr((e as Error).message); } });
  const base = useMemo(() => (k ? colourTokens(k) : []), [k]);
  const tokens: ColourToken[] = useMemo(() => base.map((x) => ({ ...x, value: edits[x.name] ?? x.value })), [base, edits]);
  const pageBg = useMemo(() => [...tokens].filter((x) => x.role === 'neutral').sort((a, b) => b.area - a.area)[0]?.value ?? '#ffffff', [tokens]);
  // Overlay and token preview on the page.
  useEffect(() => {
    const d = pf.frame.current?.contentDocument, w = pf.frame.current?.contentWindow; if (!d?.body || !w || !k) return;
    // Restore, then (if previewing) recolour every element whose colour belongs to an edited token.
    d.querySelectorAll<HTMLElement>('[data-cs-orig-style]').forEach((el) => { el.setAttribute('style', el.getAttribute('data-cs-orig-style')!); el.removeAttribute('data-cs-orig-style'); });
    const changed = tokens.filter((x) => x.value.toLowerCase() !== x.original.toLowerCase());
    if (preview && changed.length) {
      const match = (css: string) => { const c = parseRgb(css); if (!c || c[3] < 0.3) return null; const p = { r: c[0], g: c[1], b: c[2], a: 1 }; return changed.find((x) => [x.original, ...x.merges].some((h) => { const q = parseColor(h); return !!q && deltaE(p, q) < COLOUR_LIMITS.same; })) ?? null; };
      for (const el of Array.from(d.body.querySelectorAll<HTMLElement>('*'))) {
        if (el.closest('#cs-intel')) continue;
        const cs = w.getComputedStyle(el); const set: [string, string][] = [];
        const fg = match(cs.color); if (fg) set.push(['color', fg.value]);
        const bg = match(cs.backgroundColor); if (bg) set.push(['background-color', bg.value]);
        const m = /^linear-gradient\((rgba?\([^)]*\)),\s*(rgba?\([^)]*\))\)/.exec(cs.backgroundImage.trim()); if (m && m[1].replace(/\s/g, '') === m[2].replace(/\s/g, '')) { const g = match(m[1]); if (g) set.push(['background-image', `linear-gradient(${g.value}, ${g.value})`]); }
        if (parseFloat(cs.borderTopWidth) >= 1) { const b = match(cs.borderTopColor); if (b) set.push(['border-color', b.value]); }
        if (set.length) { el.setAttribute('data-cs-orig-style', el.getAttribute('style') ?? ''); for (const [p, v] of set) el.style.setProperty(p, v, 'important'); }
      }
    }
    const o = overlay(d);
    for (const id of focus) o.outline(id, '#2563eb');
    if (focus[0]) { const b = o.boxOf(focus[0]); if (b) w.scrollTo({ top: Math.max(0, b.y - 120), behavior: 'smooth' }); }
  }, [k, tokens, preview, focus, pf.frame, mode]);
  // The distribution map.
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current; if (!cv || !k || mode !== 'map') return;
    const { cols, rows, data } = k.map; const px = Math.max(2, Math.floor(480 / cols));
    cv.width = cols * px; cv.height = rows * px; const g = cv.getContext('2d'); if (!g) return;
    const hexOf = (i: number) => { const grp = k.groups[i]; if (!grp) return '#e4e4e7'; const t = tokens.find((x) => x.original === grp.hex); return t?.value ?? grp.hex; };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = data[r * cols + c]; g.fillStyle = v === -1 ? ((r + c) % 2 ? '#a1a1aa' : '#d4d4d8') : hexOf(v); g.fillRect(c * px, r * px, px, px); }
  }, [k, mode, tokens]);
  if (!pf.src) return noCopy;
  const download = (name: string, text: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const sat = k ? k.groups.filter((g) => g.role !== 'neutral') : [];
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[300px_minmax(0,1fr)_380px]">
      <aside aria-label="Colour system" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <Segmented label="View" value={mode} onChange={setMode} options={[{ value: 'page', label: 'On the page' }, { value: 'map', label: 'Distribution map' }]} />
        {k && (
          <>
            <section aria-label="Colour roles">
              <h3 className="mb-1 font-semibold">Colours by role <span className="font-normal text-muted-foreground">usage measured, roles derived</span></h3>
              <p className="mb-1.5 text-xs text-subtle-foreground">Choose a colour to outline every element that uses it on the page.</p>
              <ul className="space-y-1.5">{k.groups.filter((g) => g.area >= 0.001 || g.text >= 0.002 || g.ctaFills).slice(0, 16).map((g) => (
                <li key={g.id} className={cx('-mx-1 flex gap-2 rounded-md px-1 py-0.5', traced?.group === g.id && 'bg-primary-soft')}>
                  <button type="button" aria-pressed={traced?.group === g.id} aria-label={`Show where ${g.hex} (${ROLE_LABEL[g.role]}) is used`} onClick={() => trace(g)} className="mt-0.5 h-7 w-7 shrink-0 rounded border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: g.hex }} />
                  <span className="min-w-0">
                    <span className="font-medium">{ROLE_LABEL[g.role]}</span> <span className="font-mono text-xs">{g.hex}</span>{g.judged && <Badge tone="neutral">judged</Badge>}
                    <span className="block text-xs text-subtle-foreground">{g.roleWhy}. {g.area >= 0.001 ? `${g.area < 0.01 ? 'under 1%' : pct(g.area)} of the page` : ''}{g.area >= 0.001 && g.text >= 0.002 ? ', ' : ''}{g.text >= 0.002 ? `${pct(g.text)} of the text` : ''}{g.members.length > 1 ? `; ${g.members.length - 1} near-identical shade${g.members.length > 2 ? 's' : ''}: ${g.members.slice(1, 5).map((m) => m.hex).join(', ')}` : ''}</span>
                  </span>
                </li>))}</ul>
            </section>
            {traced && (() => { const g = k.groups.find((x) => x.id === traced.group); return g ? (
              <section aria-label={`Where ${g.hex} is used`} className="rounded-md border border-border p-2">
                <h3 className="mb-0.5 flex items-center gap-1.5 font-semibold"><span aria-hidden className="h-3.5 w-3.5 rounded-sm border border-border" style={{ background: g.hex }} />{g.hex}: {traced.total} element{traced.total === 1 ? '' : 's'}</h3>
                <p className="text-xs text-subtle-foreground">Measured from computed styles, including {g.members.length > 1 ? `the ${g.members.length - 1} near-identical shade${g.members.length === 2 ? '' : 's'} merged into it (${g.members.filter((m) => m.hex !== g.hex).map((m) => m.hex).join(', ')})` : 'no other shades'}. Outlined on the page.</p>
                {!traced.total && <p className="mt-1 text-xs text-subtle-foreground">No element paints this colour itself: it is the browser’s default page background, or it shows through from images or gradients, which aren’t traced.</p>}
                <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-xs">{traced.list.slice(0, 60).map((x) => <li key={x.id}><button type="button" className="text-left hover:underline" onClick={() => setFocus([x.id, ...traced.list.filter((y) => y.id !== x.id).map((y) => y.id)])}>{x.label}</button> <span className="text-muted-foreground">· {x.uses.join(', ')}</span></li>)}</ul>
                {traced.total > 60 && <p className="mt-1 text-2xs text-muted-foreground">First 60 listed; all {Math.min(traced.total, 300)} outlined{traced.total > 300 ? ' (up to 300)' : ''}.</p>}
              </section>) : null; })()}
            <section aria-label="Harmony and states">
              <h3 className="mb-0.5 font-semibold">Harmony <span className="font-normal text-muted-foreground">described, not scored</span></h3>
              <p>{k.harmony ? `The brand colours are ${k.harmony.kind} (hues ${k.harmony.hues.map((x) => `${x}°`).join(', ')}).` : sat.length ? 'One brand colour: no relationship to describe.' : 'No saturated colours: a neutral palette.'}</p>
              <h3 className="mb-0.5 mt-2 font-semibold">Interactive states <span className="font-normal text-muted-foreground">from stylesheets</span></h3>
              <p>{!k.states ? 'Fewer than two prominent buttons to compare.' : k.states.unreadable ? `Not evaluated: ${k.states.unreadable} stylesheet${k.states.unreadable === 1 ? ' comes' : 's come'} from another site and can’t be read.` : `${k.states.hover} of ${k.states.ctas} prominent buttons have a hover style, ${k.states.focus} a focus style.`}{cap.mode === 'figma' ? ' A Figma frame has no hover styles.' : ''}</p>
              <p className="mt-1 text-subtle-foreground">Images cover {pct(k.imageShare)} of the page and are left out of the colour shares.</p>
            </section>
            <section aria-label="Not evaluated">
              <h3 className="mb-0.5 font-semibold">Not evaluated</h3>
              <ul className="list-disc pl-4 text-subtle-foreground">{k.notEvaluated.map((n) => <li key={n}>{n}</li>)}</ul>
            </section>
          </>
        )}
      </aside>
      <div className="flex min-h-0 flex-col">
        <div className={mode === 'map' ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}><FrameShell {...pf} title={`Page copy for colour, ${pf.src.label}`} status={k ? null : 'Measuring the colours…'} err={err} /></div>
        {mode === 'map' && (
          <div className="min-h-[420px] flex-1 overflow-auto bg-muted p-3">
            <figure className="mx-auto w-fit">
              <canvas ref={canvas} role="img" aria-label="Colour distribution map: each cell shows the background colour visible there; grey checks are images" className="max-w-full rounded bg-white shadow" style={{ imageRendering: 'pixelated' }} />
              <figcaption className="mt-1 max-w-[480px] text-xs text-subtle-foreground">Each cell is the background visible at that point of the full page (edited tokens shown). Grey checks are images, left out of the shares.</figcaption>
            </figure>
          </div>
        )}
      </div>
      <aside aria-label="Colour tokens and findings" className="min-h-0 space-y-3 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        {k && (
          <section aria-label="Colour tokens">
            <h3 className="font-semibold">Colour tokens</h3>
            <p className="text-subtle-foreground">One token per colour as the page uses it, named by role. Near-identical shades merge into the most used one; no new colours are introduced. Edits are kept for this page.</p>
            <label className="my-1 flex items-center gap-2"><input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="accent-primary" />Preview edited tokens on the page</label>
            <ul className="space-y-1.5">{tokens.map((x) => {
              const edited = x.value.toLowerCase() !== x.original.toLowerCase();
              const drift = edited ? dEhex(x.value, x.original) : 0;
              const v = rgbOf(x.value), bg = rgbOf(pageBg);
              const low = edited && x.text >= 0.02 && v && bg ? contrastRatio(v, bg) : null;
              return (
                <li key={x.name} className="rounded border border-border p-1.5">
                  <div className="flex items-center gap-2">
                    <input type="color" aria-label={`Colour for ${x.name}`} value={x.value} onChange={(e) => setEdit(x.name, e.target.value)} className="h-7 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0" />
                    <span className="min-w-0 flex-1"><span className="font-mono text-xs">color.{x.name}</span><span className="block text-2xs text-muted-foreground">{ROLE_LABEL[x.role]}{x.merges.length ? ` · replaces ${x.merges.slice(0, 3).join(', ')}${x.merges.length > 3 ? '…' : ''}` : ''}</span></span>
                    <span className="font-mono text-xs">{x.value}</span>
                    {edited && <button type="button" className="text-2xs text-primary-text underline" onClick={() => setEdit(x.name, null)}>Reset</button>}
                  </div>
                  {edited && drift > 20 && <p className="mt-0.5 text-2xs text-warning-text">Moves well away from the brand’s {x.original} (ΔE {Math.round(drift)}).</p>}
                  {low !== null && low < 4.5 && <p className="mt-0.5 text-2xs text-destructive-text">Used for text: {Math.round(low * 100) / 100}:1 on the page background ({pageBg}); 4.5:1 needed.</p>}
                </li>);
            })}</ul>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Btn size="sm" onClick={() => download('colour-tokens.json', tokensToJson(tokens), 'application/json')}>Download tokens (JSON)</Btn>
              <Btn size="sm" onClick={() => download('colour-tokens.css', tokensToCss(tokens), 'text/css')}>Download CSS variables</Btn>
              {Object.keys(edits).length > 0 && <Btn size="sm" onClick={() => { setEditsState({}); writeEdits(TOKENS_KEY(cap.id), {}); }}>Reset all</Btn>}
            </div>
            <p className="mt-1 text-2xs text-muted-foreground">JSON follows the Design Tokens format ($type, $value), for Figma variables or Style Dictionary.</p>
          </section>
        )}
        {k && <Findings flags={k.flags} passed={k.passed.length} onShow={(els) => { setMode('page'); setFocus(els); }} note={<>Which colours are used, where and how much, contrast and hover rules are <strong>measured</strong>. Roles are derived from usage; semantic roles come from hue and are marked <strong>judged</strong>, as are limits such as how much saturated colour is too much.</>} />}
      </aside>
    </div>
  );
}
