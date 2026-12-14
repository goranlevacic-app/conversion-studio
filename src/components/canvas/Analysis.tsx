// Analysis layers drawn over the canvas copy, and the inspector tab that lists what they found with
// one-click fixes. Positions are page coordinates of the copy; the overlay subtracts the scroll.
import type { Issue } from '../../audit/engine';
import type { A11yItem, Hotspot, LayerId, SpacingItem, TypeItem } from '../../canvas/layers';
import { LAYERS } from '../../canvas/layers';
import { fixFor, type Fix } from '../../canvas/fixes';
import type { Tokens } from '../../canvas/measure';
import { Badge, Btn, cx } from '../ui';

export interface Scan { a11y?: A11yItem[]; spacing?: SpacingItem[]; hierarchy?: TypeItem[]; attention?: Hotspot[] }
const SEV: Record<string, string> = { critical: 'bg-destructive', major: 'bg-orange-500', minor: 'bg-warning', info: 'bg-ink-400' };

export function LayerToggles({ on, onToggle, compare, onCompare }: { on: Set<LayerId>; onToggle: (l: LayerId) => void; compare: boolean; onCompare: () => void }) {
  return (
    <div role="group" aria-label="Analysis layers" className="flex flex-wrap items-center gap-1">
      <span className="mr-0.5 text-muted-foreground">Layers</span>
      {LAYERS.map((l) => (
        <button key={l.id} type="button" aria-pressed={on.has(l.id)} title={l.hint} onClick={() => onToggle(l.id)}
          className={cx('h-6 rounded-md border px-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', on.has(l.id) ? 'border-primary bg-primary-soft text-primary-text' : 'border-border bg-card text-subtle-foreground hover:border-border-strong')}>
          {l.label}
        </button>
      ))}
      <span className="mx-1 h-4 w-px bg-ink-200" aria-hidden />
      <button type="button" aria-pressed={compare} onClick={onCompare} title="The copy as captured beside your edited copy, scrolling together"
        className={cx('h-6 rounded-md border px-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', compare ? 'border-primary bg-primary-soft text-primary-text' : 'border-border bg-card text-subtle-foreground hover:border-border-strong')}>
        Compare with original
      </button>
    </div>
  );
}

/** Overlay marks for the active layers. `sx`, `sy`: the copy's scroll; `fit`: the canvas zoom (labels stay readable). */
export function LayerOverlay({ on, scan, findings, sx, sy, fit }: { on: Set<LayerId>; scan: Scan; findings: { n: number; issue: Issue; box: { x: number; y: number; w: number; h: number } }[]; sx: number; sy: number; fit: number }) {
  // Marks let clicks through to the copy, so selecting and editing work as usual (the Analysis tab selects
  // from the list). Tags that would overlap one already placed are left out, so labels stay legible when zoomed out.
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const tag = (text: string, cls: string, box: { x: number; y: number }) => {
    const r = { x: box.x - sx, y: box.y - sy - 16 / fit, w: (text.length * 6 + 8) / fit, h: 15 / fit };
    if (placed.some((p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h)) return null;
    placed.push(r);
    return <span className={cx('absolute left-0 whitespace-nowrap rounded px-1 font-medium text-white', cls)} style={{ fontSize: 10.5 / fit, lineHeight: `${15 / fit}px`, top: -16 / fit }}>{text}</span>;
  };
  return (
    <>
      {on.has('attention') && scan.attention?.map((h, i) => (
        <div key={`h${i}`} aria-hidden className="absolute rounded-full mix-blend-multiply" style={{ left: h.x - sx - h.r, top: h.y - sy - h.r, width: h.r * 2, height: h.r * 2, opacity: 0.25 + 0.6 * h.w, background: `radial-gradient(circle, rgba(239,68,68,${0.85 * h.w}) 0%, rgba(250,204,21,${0.5 * h.w}) 45%, rgba(250,204,21,0) 70%)` }} />
      ))}
      {on.has('findings') && findings.map(({ n, issue, box }) => (
        <div key={`f${n}-${box.x}-${box.y}`} className="absolute border-2 border-dashed border-orange-500/80" style={{ left: box.x - sx, top: box.y - sy, width: box.w, height: box.h }} title={issue.title}>
          <span className={cx('absolute grid place-items-center rounded-full font-bold text-white shadow', SEV[issue.severity])} style={{ width: 20 / fit, height: 20 / fit, fontSize: 11 / fit, right: -10 / fit, top: -10 / fit }}>{n}</span>
        </div>
      ))}
      {on.has('a11y') && scan.a11y?.map((a, i) => (
        <div key={`a${i}`} title={`${a.check.label}: ${a.check.value}`} className="absolute border-2 border-danger-600/80 bg-destructive/5" style={{ left: a.box.x - sx, top: a.box.y - sy, width: a.box.w, height: a.box.h }}>
          {tag(a.check.label, 'bg-destructive', a.box)}
        </div>
      ))}
      {on.has('spacing') && scan.spacing?.map((s, i) => (
        <div key={`s${i}`} title={s.text} className="absolute border border-warning-500 bg-warning-400/10" style={{ left: s.box.x - sx, top: s.box.y - sy, width: s.box.w, height: s.box.h }}>
          {tag(s.kind === 'align' ? 'Almost aligned' : 'Uneven gap', 'bg-warning', s.box)}
        </div>
      ))}
      {on.has('hierarchy') && scan.hierarchy?.map((t, i) => (
        <div key={`t${i}`} className="absolute border border-info-500/70" style={{ left: t.box.x - sx, top: t.box.y - sy, width: t.box.w, height: t.box.h }}>
          {tag(`${t.level} · ${t.size}px/${t.weight}`, 'bg-info-700', t.box)}
        </div>
      ))}
    </>
  );
}

/** The Analysis tab: what the active layers found, with fixes. Fixes go through the normal edit history. */
export function AnalysisPanel({ on, scan, findings, tokens, onPick, onFix, nameOf }: {
  on: Set<LayerId>; scan: Scan; findings: { n: number; issue: Issue }[]; tokens: Tokens | null;
  onPick: (el: string) => void; onFix: (items: { el: string; styles: Record<string, string> }[], label: string) => void; nameOf: (el: string) => string;
}) {
  if (!on.size) return <p className="text-muted-foreground">Turn on a layer above the canvas (Findings, Accessibility, Spacing, Hierarchy, Attention) to see what it finds here.</p>;
  const groups = new Map<string, { label: string; items: { a: A11yItem; fix: Fix | { none: string } }[] }>();
  for (const a of scan.a11y ?? []) {
    const g = groups.get(a.check.id) ?? { label: a.check.label, items: [] };
    g.items.push({ a, fix: fixFor(a.check, a.m, { fontSizes: tokens?.fontSize, bodySize: tokens?.bodySize ?? 16 }) });
    groups.set(a.check.id, g);
  }
  return (
    <div className="space-y-4">
      {on.has('findings') && (
        <section><h4 className="mb-1 text-sm font-semibold">Findings at this width <span className="font-normal text-muted-foreground">{findings.length}</span></h4>
          <p className="mb-1 text-xs text-muted-foreground">From the audit of the captured page; they don’t move with your edits. Measure on the live page to audit again.</p>
          <ul className="space-y-0.5">{findings.map(({ n, issue }) => <li key={n} className="flex gap-2"><span className={cx('mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full text-2xs font-bold text-white', SEV[issue.severity])}>{n}</span><span>{issue.title}</span></li>)}</ul>
        </section>
      )}
      {on.has('a11y') && (
        <section><h4 className="mb-1 text-sm font-semibold">Accessibility on this copy <span className="font-normal text-muted-foreground">{scan.a11y?.length ?? 0}</span></h4>
          <p className="mb-1.5 text-xs text-muted-foreground">Measured now, so it follows your edits. Fixes change CSS only and can be undone.</p>
          {!scan.a11y?.length ? <p className="text-success-text">Nothing failing on this copy at this width.</p> : [...groups.entries()].map(([id, g]) => {
            const fixable = g.items.filter((x) => 'styles' in x.fix);
            return (
              <div key={id} className="mb-2 rounded-lg border border-border">
                <div className="flex items-center justify-between gap-2 border-b border-border px-2 py-1.5"><span className="font-medium">{g.label} <span className="text-muted-foreground">{g.items.length}</span></span>
                  {fixable.length > 1 && <Btn size="xs" onClick={() => onFix(fixable.map((x) => ({ el: x.a.el, styles: (x.fix as Fix).styles })), `${g.label}: ${fixable.length} fixed`)}>Fix all {fixable.length}</Btn>}</div>
                <ul className="divide-y divide-border">{g.items.slice(0, 30).map((x, i) => (
                  <li key={i} className="flex items-start gap-2 px-2 py-1.5">
                    <button type="button" onClick={() => onPick(x.a.el)} className="min-w-0 flex-1 text-left"><span className="block truncate text-foreground hover:underline">{nameOf(x.a.el)}</span><span className="block text-2xs text-muted-foreground">{x.a.check.value}</span></button>
                    {'styles' in x.fix ? <Btn size="xs" title={`${x.fix.label}${x.fix.note ? `. ${x.fix.note}` : ''}`} onClick={() => onFix([{ el: x.a.el, styles: (x.fix as Fix).styles }], (x.fix as Fix).label)}>Fix</Btn> : <span className="max-w-[120px] text-right text-2xs text-muted-foreground">{x.fix.none}</span>}
                  </li>))}</ul>
                {g.items.length > 30 && <p className="px-2 py-1 text-2xs text-muted-foreground">{g.items.length - 30} more</p>}
              </div>
            );
          })}
        </section>
      )}
      {on.has('spacing') && (
        <section><h4 className="mb-1 text-sm font-semibold">Spacing and alignment <span className="font-normal text-muted-foreground">{scan.spacing?.length ?? 0}</span></h4>
          {!scan.spacing?.length ? <p className="text-success-text">No near-misses found.</p> : <ul className="space-y-0.5">{scan.spacing.slice(0, 40).map((s, i) => <li key={i}><button type="button" onClick={() => onPick(s.el)} className="text-left hover:underline"><Badge tone="warn">{s.kind === 'align' ? 'Align' : 'Gap'}</Badge> {nameOf(s.el)} <span className="text-muted-foreground">· {s.text}</span></button></li>)}</ul>}
          <p className="mt-1 text-xs text-muted-foreground">Judged from the layout: a near-miss can be intentional (optical alignment). Fix by hand with the spacing fields.</p>
        </section>
      )}
      {on.has('hierarchy') && (
        <section><h4 className="mb-1 text-sm font-semibold">Type hierarchy</h4>
          <ul className="space-y-0.5">{[...(scan.hierarchy ?? [])].sort((a, b) => b.size - a.size).slice(0, 20).map((t, i) => <li key={i}><button type="button" onClick={() => onPick(t.el)} className="flex w-full justify-between gap-2 text-left hover:underline"><span className="truncate">{t.level} · {nameOf(t.el)}</span><span className="flex-none tabular-nums text-muted-foreground">{t.size}px / {t.weight}</span></button></li>)}</ul>
          <p className="mt-1 text-xs text-muted-foreground">{new Set(scan.hierarchy?.map((t) => t.size)).size} distinct sizes of 20px and up, plus headings.</p>
        </section>
      )}
      {on.has('attention') && (
        <section><h4 className="mb-1 text-sm font-semibold">Predicted attention</h4>
          <p className="mb-1 rounded-md bg-warning-50 p-1.5 text-xs text-warning-text border border-warning-200">A model, not eye tracking: weight from size, contrast, element kind (buttons, headings, images first) and position (top and left first). Use it to compare versions, then test with people.</p>
          <ol className="list-decimal space-y-0.5 pl-5">{(scan.attention ?? []).slice(0, 8).map((h, i) => <li key={i}><button type="button" onClick={() => onPick(h.el)} className="text-left hover:underline">{h.label}</button> <span className="text-muted-foreground">{Math.round(h.w * 100)}</span></li>)}</ol>
        </section>
      )}
    </div>
  );
}
