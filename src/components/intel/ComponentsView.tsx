// Design analysis → Components: the components found on the page, their variants and states, the findings,
// and the extracted design system (editable, exported as Design Tokens JSON or CSS).
import { useEffect, useMemo, useState } from 'react';
import type { Capture } from '../../live/capture';
import { analyseHierarchy } from '../../intel/hierarchy';
import { analyseComponents, TYPE_LABEL, type Components, type CType, type Variant } from '../../intel/components';
import { buildDesignSystem, systemCss, systemTokensJson, type SystemEdits } from '../../intel/designSystem';
import { RATIOS } from '../../intel/typography';
import { cache, compCache, typeCache, colourCache, componentCache, analyseRest } from './cache';
import { Findings, FrameShell, noCopy, overlay, readEdits, TOKENS_KEY, usePageFrame, writeEdits } from './TypeColourViews';
import { Badge, Btn, cx } from '../ui';

const TYPE_COLOUR: Record<CType, string> = { button: '#2563eb', input: '#059669', select: '#059669', checkbox: '#059669', navigation: '#7c3aed', tabs: '#7c3aed', accordion: '#7c3aed', modal: '#db2777', table: '#0891b2', badge: '#d97706', card: '#dc2626', tooltip: '#db2777', notification: '#db2777' };
const ORDER: CType[] = ['button', 'input', 'select', 'checkbox', 'badge', 'card', 'navigation', 'tabs', 'accordion', 'table', 'modal', 'tooltip', 'notification'];
const SYSTEM_KEY = (cap: string) => `conversion-studio/intel/system/v1/${cap}`;
const State = ({ label, v }: { label: string; v: boolean | null }) => <span className={cx('rounded px-1 text-2xs', v === null ? 'bg-muted text-muted-foreground' : v ? 'bg-success-100 text-success-text' : 'bg-danger-100 text-destructive-text')} title={v === null ? 'Not evaluated' : v ? 'Present' : 'Missing'}>{label} {v === null ? '–' : v ? '✓' : '✗'}</span>;

/** A drawing of the variant from its measured style (not a copy of its markup). */
function Swatch({ v }: { v: Variant }) {
  const s = v.sig, card = v.type === 'card';
  return <div aria-hidden className="flex max-w-full items-center justify-center overflow-hidden whitespace-nowrap" style={{ background: s.bg ?? 'transparent', color: s.fg, border: s.border ? `${s.border.split(' ')[0]} solid ${s.border.split(' ')[1]}` : undefined, borderRadius: s.radius === 999 ? 999 : s.radius, height: card ? 56 : Math.min(56, Math.max(18, s.height)), minWidth: card ? 96 : 40, padding: `0 ${Math.min(32, Math.max(6, s.padX))}px`, fontSize: Math.min(18, s.fontSize), fontWeight: s.weight, boxShadow: s.shadow ? '0 2px 8px rgba(0,0,0,.15)' : undefined }}>{card ? '' : (v.sample || 'Label').slice(0, 22)}</div>;
}

export function ComponentsView({ cap, device }: { cap: Capture; device: string }) {
  const key = `${cap.id}:${device}`;
  const [p, setP] = useState<Components | null>(() => componentCache.get(key) ?? null);
  const [err, setErr] = useState('');
  const [labels, setLabels] = useState(true);
  const [focus, setFocus] = useState<string[]>([]);
  const [edits, setEditsState] = useState<SystemEdits>(() => readEdits(SYSTEM_KEY(cap.id)) as SystemEdits);
  const setEdits = (e: SystemEdits) => { setEditsState(e); writeEdits(SYSTEM_KEY(cap.id), e as Record<string, never>); };
  const pf = usePageFrame(cap, device, (d, w) => {
    try {
      const hh = cache.get(key) ?? analyseHierarchy(d, w); cache.set(key, hh);
      // The design system draws on every analysis; run the ones not done yet for this page.
      if (!compCache.has(key) || !typeCache.has(key) || !colourCache.has(key)) analyseRest(key, d, w, hh);
      const r = analyseComponents(d, w, hh); componentCache.set(key, r); setP(r); setErr('');
    } catch (e) { setErr((e as Error).message); }
  });
  const ds = useMemo(() => (p ? buildDesignSystem({ t: typeCache.get(key), k: colourCache.get(key), c: compCache.get(key), p }, { ...edits, colours: readEdits(TOKENS_KEY(cap.id)) }) : null), [p, edits, key, cap.id]);
  useEffect(() => {
    const d = pf.frame.current?.contentDocument; if (!d?.body || !p) return;
    const o = overlay(d);
    if (!focus.length) for (const i of p.instances) o.outline(i.el, TYPE_COLOUR[i.type], labels && i.type !== 'badge' ? TYPE_LABEL[i.type].replace(/s$|s and .*|, .*/, '').toLowerCase() : undefined);
    for (const id of focus) o.outline(id, '#111827');
    if (focus[0]) { const b = o.boxOf(focus[0]); if (b) d.defaultView!.scrollTo({ top: Math.max(0, b.y - 120), behavior: 'smooth' }); }
  }, [p, labels, focus, pf.frame]);
  if (!pf.src) return noCopy;
  const download = (name: string, text: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[320px_minmax(0,1fr)_400px]">
      <aside aria-label="Component library" className="min-h-0 space-y-4 overflow-y-auto border-r border-border bg-card p-3 text-sm max-lg:border-b">
        <label className="flex items-center gap-2"><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} className="accent-primary" />Label components on the page</label>
        {focus.length > 0 && <button type="button" className="text-xs text-primary-text underline" onClick={() => setFocus([])}>Show all components again</button>}
        {p && !p.instances.length && <p className="text-muted-foreground">No components found on this page.</p>}
        {p && ORDER.filter((t) => p.counts[t]).map((t) => {
          const vs = p.variants.filter((v) => v.type === t);
          const own = vs.filter((v) => !v.mergeInto);
          return (
            <section key={t} aria-label={TYPE_LABEL[t]}>
              <h3 className="mb-1 flex items-baseline gap-1.5 font-semibold"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: TYPE_COLOUR[t] }} />{TYPE_LABEL[t]} <span className="font-normal text-muted-foreground">{p.counts[t]}{vs.length ? ` · ${own.length} style${own.length === 1 ? '' : 's'}${vs.length > own.length ? ` (+${vs.length - own.length} near-duplicate${vs.length - own.length === 1 ? '' : 's'})` : ''}` : ''}</span></h3>
              {(() => { const txt = p.instances.filter((i) => i.type === t && i.textOnly && !i.consent), con = p.instances.filter((i) => i.type === t && i.consent); return (txt.length > 0 || con.length > 0) && (
                <p className="mb-1 text-xs text-subtle-foreground">
                  {txt.length > 0 && <><button type="button" className="text-primary-text underline" onClick={() => setFocus(txt.map((i) => i.el))}>{txt.length} drawn as plain text</button> (menu items, toggles) aren’t compared as styles. </>}
                  {con.length > 0 && <><button type="button" className="text-primary-text underline" onClick={() => setFocus(con.map((i) => i.el))}>{con.length} in a cookie banner</button> are left out of the findings.</>}
                </p>); })()}
              {!vs.length ? <button type="button" className="text-xs text-primary-text underline" onClick={() => setFocus(p.instances.filter((i) => i.type === t).map((i) => i.el))}>Show on the page</button> : (
                <ul className="space-y-1.5">{[...own, ...vs.filter((v) => v.mergeInto)].map((v) => (
                  <li key={v.id} className={cx('rounded border p-1.5', v.mergeInto ? 'ml-4 border-dashed border-warning-300 bg-warning-50/40' : 'border-border')}>
                    <button type="button" className="block w-full text-left" onClick={() => setFocus(v.els)} aria-label={`Show ${v.count} ${TYPE_LABEL[t].toLowerCase()} in this style on the page`}>
                      <div className="mb-1 flex items-center gap-2"><Swatch v={v} /><span className="ml-auto shrink-0 tabular-nums text-muted-foreground">×{v.count}</span></div>
                      <span className="block text-2xs text-subtle-foreground">{v.sig.bg ? `fill ${v.sig.bg}` : 'no fill'} · {v.sig.border ? `border ${v.sig.border}` : 'no border'} · radius {v.sig.radius === 999 ? 'pill' : `${v.sig.radius}px`} · {v.sig.height}px high · padding {v.sig.padX}/{v.sig.padY}px · {v.sig.fontSize}px {v.sig.weight}</span>
                      {v.mergeInto && <span className="block text-2xs text-warning-text">Merges into “{vs.find((o) => o.id === v.mergeInto)?.sample.slice(0, 20) || 'the main style'}”: differs only by {v.diff}.</span>}
                    </button>
                    <div className="mt-1 flex flex-wrap gap-1"><State label="Hover" v={v.hover} /><State label="Focus" v={v.focus} />{v.disabled && <span className="rounded bg-muted px-1 text-2xs">Disabled seen</span>}</div>
                  </li>))}</ul>
              )}
            </section>
          );
        })}
        {p && (
          <section aria-label="Not evaluated">
            <h3 className="mb-0.5 font-semibold">Not evaluated</h3>
            <ul className="list-disc pl-4 text-subtle-foreground">{p.notEvaluated.map((n) => <li key={n}>{n}</li>)}</ul>
          </section>
        )}
      </aside>
      <FrameShell {...pf} title={`Page copy for components, ${pf.src.label}`} status={p ? null : 'Finding components…'} err={err} />
      <aside aria-label="Component findings and design system" className="min-h-0 space-y-3 overflow-y-auto border-l border-border bg-card p-3 text-sm">
        {p && <Findings flags={p.flags} passed={p.passed.length} onShow={setFocus} note={<>Styles, focus changes, names and sizes are <strong>measured</strong> (focus by focusing each control and comparing its style). How many styles or radii are too many is <strong>judged</strong>; each finding says which.</>} />}
        {ds && (
          <section aria-label="Extracted design system" className="space-y-2 border-t border-border pt-3">
            <h3 className="font-semibold">Extracted design system</h3>
            <p className="text-subtle-foreground">Built from what this page uses: colours and type from their tabs, spacing from the measured gaps and padding, radii and components from the library. Edit the values; the components below update.</p>
            <div>
              <h4 className="font-medium">Colours <span className="font-normal text-muted-foreground">{ds.colours.length} (edit in Colour)</span></h4>
              <div className="mt-0.5 flex flex-wrap gap-1">{ds.colours.map((c) => <span key={c.name} title={`color.${c.name} ${c.value}`} className="inline-flex items-center gap-1 rounded border border-border px-1 text-2xs"><span aria-hidden className="h-3 w-3 rounded-sm border border-border" style={{ background: c.value }} />{c.name}</span>)}</div>
            </div>
            {ds.type && (
              <div>
                <h4 className="font-medium">Type styles</h4>
                <div className="my-1 flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex items-center gap-1">Body <input type="number" min={10} max={24} step={1} value={ds.type.body} onChange={(e) => setEdits({ ...edits, body: Math.max(10, Math.min(24, +e.target.value || 16)) })} className="w-14 rounded border border-border px-1" />px</label>
                  <label className="flex items-center gap-1">Scale <select value={ds.type.ratio} onChange={(e) => setEdits({ ...edits, ratio: +e.target.value })} className="rounded border border-border px-1">{RATIOS.map(([r, n]) => <option key={r} value={r}>{n} ×{r}</option>)}</select></label>
                </div>
                <ul>{ds.type.styles.map((s) => <li key={s.name} className="flex items-baseline gap-2"><span className="w-10 font-mono text-2xs text-muted-foreground">{s.name}</span><span className="truncate" style={{ fontSize: Math.min(s.px, 32), fontWeight: s.weight, fontFamily: `"${s.family}", system-ui, sans-serif` }}>{s.px}px</span><span className="ml-auto text-2xs text-muted-foreground">{s.weight} · {s.lineHeight}</span></li>)}</ul>
              </div>
            )}
            <div>
              <h4 className="font-medium">Spacing</h4>
              <label className="my-1 flex items-center gap-1 text-xs">Base unit <select value={ds.spacing.base} onChange={(e) => setEdits({ ...edits, spaceBase: +e.target.value })} className="rounded border border-border px-1">{[4, 5, 6, 8].map((b) => <option key={b} value={b}>{b}px</option>)}</select></label>
              <p className="text-xs">{ds.spacing.scale.map((px) => `${px / ds.spacing.base}: ${px}px`).join(' · ')}</p>
            </div>
            <div>
              <h4 className="font-medium">Corner radius</h4>
              {!ds.radius.length ? <p className="text-muted-foreground">No components with corners measured.</p> : <ul className="space-y-0.5">{ds.radius.map((r) => (
                <li key={r.name} className="flex items-center gap-2 text-xs"><span className="w-10 font-mono text-2xs text-muted-foreground">{r.name}</span>
                  {r.name === 'pill' || r.name === 'none' ? <span>{r.name === 'pill' ? 'fully rounded' : '0px'}</span> : <label className="flex items-center gap-1"><input type="number" min={0} max={64} aria-label={`Radius ${r.name}`} value={r.px} onChange={(e) => setEdits({ ...edits, radius: { ...edits.radius, [r.name]: Math.max(0, Math.min(64, +e.target.value || 0)) } })} className="w-14 rounded border border-border px-1" />px</label>}
                  <span className="ml-auto text-2xs text-muted-foreground">{r.uses} use{r.uses === 1 ? '' : 's'}{r.from.length > 1 ? ` · replaces ${r.from.filter((x) => x !== r.px).join(', ')}px` : ''}</span></li>))}</ul>}
            </div>
            {ds.grid && <div><h4 className="font-medium">Layout grid</h4><p className="text-xs">{ds.grid.columns} columns, {ds.grid.gutter}px gutters, {ds.grid.width}px wide (best fit; see Composition).</p></div>}
            <div>
              <h4 className="font-medium">Components <span className="font-normal text-muted-foreground">{ds.components.length} styles, near-duplicates merged</span></h4>
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Component</th><th className="font-medium">Fill</th><th className="font-medium">Radius</th><th className="font-medium">Padding</th></tr></thead>
                <tbody>{ds.components.slice(0, 24).map((c) => <tr key={`${c.type}.${c.name}`} className="border-t border-border"><td className="py-0.5 font-mono">{c.type}.{c.name}</td><td className="font-mono">{c.tokens.background}</td><td className="font-mono">{c.tokens.radius}</td><td className="font-mono">{c.tokens.paddingX}</td></tr>)}</tbody></table>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Btn size="sm" onClick={() => download('design-system.tokens.json', systemTokensJson(ds), 'application/json')}>Download tokens (JSON)</Btn>
              <Btn size="sm" onClick={() => download('design-system.css', systemCss(ds), 'text/css')}>Download CSS</Btn>
              {Object.keys(edits).length > 0 && <Btn size="sm" onClick={() => setEdits({})}>Reset edits</Btn>}
            </div>
            <p className="text-2xs text-muted-foreground">The JSON follows the Design Tokens format ($type, $value) with references between tokens, which Tokens Studio for Figma and Style Dictionary read. Component tokens reference colour, spacing and radius tokens where the values match.</p>
            <p className="text-2xs text-muted-foreground"><Badge tone="neutral">Judged</Badge> Names (primary, outline, sm, md) are given from usage and order; rename them in your tool.</p>
          </section>
        )}
      </aside>
    </div>
  );
}
