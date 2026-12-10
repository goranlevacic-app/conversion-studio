// Design System: what the audited pages and Figma frames actually use (colours, type, spacing, radii,
// buttons, components), near-duplicates to merge, and a proposed token set to export.
import { useEffect, useMemo, useState } from 'react';
import { readIndex, loadCaptures } from '../../audit/pages';
import { inProject, useActiveProject } from '../../project/store';
import { analyzeSystem, tokensJson, parseColor, hex, type SystemReport } from '../../system/analyze';
import type { Capture } from '../../live/capture';
import { navigate, type Slots } from '../shell/Nav';
import { Btn, PageHeader, cx } from '../ui';

const Swatch = ({ c, size = 22 }: { c: string; size?: number }) => <span aria-hidden className="inline-block flex-none rounded border border-ink-300" style={{ background: c, width: size, height: size }} />;
const label = (c: string) => { const p = parseColor(c); return p ? `${hex(p)}${p.a < 0.99 ? ` · ${Math.round(p.a * 100)}%` : ''}` : c; };

export function SystemWorkspace({ flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const pages = useMemo(() => readIndex().filter((p) => inProject(p, project.id)), [project.id]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(pages.filter((p) => !p.variant).map((p) => p.captureId)));
  const [caps, setCaps] = useState<Capture[] | null>(null);
  useEffect(() => { let stop = false; setCaps(null); void loadCaptures([...chosen]).then((c) => { if (!stop) setCaps(c); }); return () => { stop = true; }; }, [chosen]);
  const r = useMemo(() => (caps && caps.length ? analyzeSystem(caps) : null), [caps]);
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([tokensJson(r!)], { type: 'application/json' })); a.download = 'design-tokens.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); flash('Tokens downloaded'); };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Design System" description="Colours, type, spacing, radii and buttons the audited pages actually use, near-duplicates to merge, and a proposed token set. Counts are measured; groupings and the proposal are suggestions." actions={r ? <Btn size="md" onClick={download}>Download tokens</Btn> : null} />
      <div className="grid min-h-0 flex-1 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Pages in the analysis" className="min-h-0 overflow-y-auto border-r border-ink-200 bg-surface p-3 max-lg:border-b">
          <h2 className="text-[13px] font-semibold text-ink-950">Pages ({chosen.size} of {pages.length})</h2>
          {!pages.length ? <p className="mt-1 text-[12px] text-ink-600">Nothing audited yet. <button type="button" className="text-accent-700 underline" onClick={() => navigate('audit')}>Audit pages or send Figma frames first</button>; their styles are analysed together here.</p> : (
            <ul className="mt-1 space-y-0.5">{pages.map((p) => <li key={p.captureId}><label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" className="h-3.5 w-3.5 accent-accent-600" checked={chosen.has(p.captureId)} onChange={(e) => { const n = new Set(chosen); if (e.target.checked) n.add(p.captureId); else n.delete(p.captureId); setChosen(n); }} /><span className="truncate">{p.title}</span>{p.source === 'figma' && <span className="rounded bg-ink-100 px-1 text-[10px]">Figma</span>}</label></li>)}</ul>
          )}
        </aside>
        <div className="min-h-0 overflow-y-auto p-4 text-[12.5px] sm:p-6">
          {!r ? <p className="text-ink-600">{caps === null && chosen.size ? 'Loading…' : 'Choose pages on the left.'}</p> : <Report r={r} />}
        </div>
      </div>
    </div>
  );
}

const H = ({ children }: { children: string }) => <h2 className="mb-1.5 mt-5 text-[14px] font-semibold first:mt-0">{children}</h2>;
function Report({ r }: { r: SystemReport }) {
  const maxSize = Math.max(...r.sizes.map((s) => s.count), 1);
  return (
    <div className="max-w-4xl">
      <p className="text-ink-600">From {r.pages.length} page{r.pages.length === 1 ? '' : 's'} ({r.pages.filter((p) => p.source === 'figma').length} Figma). Counts are measured from the rendered pages and layers; groupings and the token proposal are suggestions.</p>
      {r.notes.length > 0 && <ul className="mt-1 text-[11.5px] text-amber-900">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}

      <H>Colours</H>
      <p className="text-ink-600">{r.text.length} text colours and {r.bg.length} backgrounds in use.</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {([['Text', r.text], ['Backgrounds', r.bg]] as const).map(([t, list]) => (
          <div key={t}><h3 className="text-[12px] font-semibold text-ink-700">{t}</h3><ul className="mt-1 space-y-0.5">{list.slice(0, 12).map((c) => <li key={c.value} className="flex items-center gap-2"><Swatch c={c.value} /><span className="tabular-nums">{label(c.value)}</span><span className="ml-auto text-ink-500">{c.count}× · {c.pages} page{c.pages === 1 ? '' : 's'}</span></li>)}</ul></div>
        ))}
      </div>
      {r.colourGroups.length > 0 && <div className="mt-3 rounded-md border border-amber-300 bg-amber-50/60 p-2.5"><h3 className="font-semibold">Near-duplicates to merge ({r.colourGroups.length})</h3><p className="text-[11.5px] text-ink-600">Colours less than ΔE 5 apart (CIE76) look the same to most people; keeping one makes the palette deliberate.</p><ul className="mt-1 space-y-1">{r.colourGroups.map((g) => <li key={g.keep} className="flex flex-wrap items-center gap-1.5"><Swatch c={g.keep} /><strong>{label(g.keep)}</strong><span className="text-ink-500">absorbs</span>{g.members.map((m) => <span key={m.value} className="inline-flex items-center gap-1"><Swatch c={m.value} size={16} />{label(m.value)}</span>)}<span className="text-ink-500">(ΔE ≤ {g.maxDelta})</span></li>)}</ul></div>}

      <H>Typography</H>
      <p className="text-ink-600">{r.sizes.length} text sizes{r.families.length ? `; fonts: ${r.families.slice(0, 4).map((f) => f.value).join(', ')}` : ''}.</p>
      <ul className="mt-1.5 space-y-0.5">{r.sizes.map((s) => <li key={s.value} className="flex items-center gap-2"><span className="w-12 text-right tabular-nums">{s.value}px</span><span aria-hidden className={cx('h-2.5 rounded', r.sizeMerges.some((m) => m.from === Number(s.value)) ? 'bg-amber-400' : 'bg-accent-500')} style={{ width: `${Math.max(2, (s.count / maxSize) * 60)}%` }} /><span className="text-ink-500">{s.count}</span></li>)}</ul>
      {r.sizeMerges.length > 0 && <p className="mt-1">Sizes 1px apart (amber) are usually the same intent: {r.sizeMerges.map((m) => `${m.from}px → ${m.to}px`).join(', ')}.</p>}

      <H>Spacing and corners</H>
      <p>{r.onGrid === null ? 'No spacing data.' : <>Vertical gaps between text blocks: <strong>{r.onGrid}%</strong> on the 4px scale.</>} Corner radii in use: {r.radii.map((x) => `${x.value}px`).join(', ') || 'none'}.</p>

      <H>Buttons</H>
      <p className="text-ink-600">{r.buttons.length} distinct button styles (colour, corners, height, text size and weight).</p>
      <ul className="mt-1.5 flex flex-wrap gap-2">{r.buttons.slice(0, 16).map((b, i) => (
        <li key={i} className="rounded-md border border-ink-200 p-2"><span className="inline-flex items-center justify-center px-3 font-semibold" style={{ background: b.outline ? 'transparent' : b.bg, border: b.outline ? '1.5px solid currentColor' : undefined, borderRadius: Math.min(b.radius, 999), minHeight: Math.max(24, Math.min(b.height, 64)), fontSize: Math.max(11, Math.min(b.size, 20)), color: b.outline ? undefined : (() => { const c = parseColor(b.bg); return c && (c.r * 299 + c.g * 587 + c.b * 114) / 1000 < 140 ? '#fff' : '#111'; })() }}>{b.sample || 'Button'}</span><span className="mt-1 block text-[11px] text-ink-500">{b.count}× · {b.pages.length} page{b.pages.length === 1 ? '' : 's'} · r{b.radius} h{b.height}</span></li>
      ))}</ul>
      {r.labelConflicts.length > 0 && <p className="mt-2">Same label, different styles: {r.labelConflicts.map((c) => `“${c.label}” (${c.styles} styles)`).join(', ')}.</p>}

      {(r.components.length > 0 || r.detached > 0) && <><H>Figma components</H><ul className="space-y-0.5">{r.components.slice(0, 12).map((c) => <li key={c.name}>{c.name} <span className="text-ink-500">· {c.instances} instance{c.instances === 1 ? '' : 's'}</span></li>)}</ul>{r.detached > 0 && <p className="mt-1 text-amber-900">{r.detached} button{r.detached === 1 ? '' : 's'} drawn as plain frames instead of component instances.</p>}</>}

      <H>Proposed tokens</H>
      <p className="text-ink-600">Built from the most used values, with near-duplicates merged and spacing snapped to 4px. Download them (top right) and import them in Figma with the Conversion Studio plugin (Tokens tab) or into code as W3C design tokens.</p>
      <div className="mt-1.5 grid gap-3 sm:grid-cols-2">{Object.entries(r.tokens).map(([g, list]) => (
        <div key={g}><h3 className="text-[12px] font-semibold text-ink-700">{g}</h3><ul className="mt-0.5 space-y-0.5">{Object.entries(list).map(([k, t]) => <li key={k} className="flex items-center gap-2">{t.$type === 'color' && <Swatch c={t.$value} size={16} />}<code className="text-[11.5px]">{g}.{k}</code><span className="ml-auto tabular-nums">{t.$value}</span></li>)}</ul></div>
      ))}</div>
    </div>
  );
}
