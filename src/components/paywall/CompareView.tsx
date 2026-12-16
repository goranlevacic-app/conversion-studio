// Compare two paywall designs side by side: live prototypes, every dimension score with the
// difference, and the decisions that only one of the two designs triggers.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Paywall } from '../../paywall/types';
import { evaluatePaywall, DIMS, band, type Decision } from '../../paywall/scoring';
import { PaywallPreview, DEVICE_WIDTH, type Device } from './PaywallPreview';
import { ScoreRing } from './PaywallInsights';
import { Btn, Segmented, Select, cx } from '../ui';

function Scaled({ p, device }: { p: Paywall; device: Device }) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = ref.current, inn = inner.current; if (!el || !inn) return;
    const ro = new ResizeObserver(() => { setScale(Math.min(1, (el.clientWidth - 16) / DEVICE_WIDTH[device])); setH(inn.offsetHeight); });
    ro.observe(el); ro.observe(inn); return () => ro.disconnect();
  }, [device]);
  return (
    <div ref={ref} className="flex justify-center">
      <div style={{ width: DEVICE_WIDTH[device] * scale, height: h ? h * scale : undefined, overflow: 'hidden' }}>
        <div ref={inner} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: DEVICE_WIDTH[device] }} className="shadow-[0_20px_60px_-30px_rgba(0,0,0,.7)]">
          <PaywallPreview key={p.id} paywall={p} device={device} annotate />
        </div>
      </div>
    </div>
  );
}

const Dot = ({ d }: { d: Decision }) => <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', d.ethics ? 'bg-destructive' : d.polarity === 'negative' ? 'bg-warning' : 'bg-success')} />;

function OnlyList({ title, list }: { title: string; list: Decision[] }) {
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold">{title} <span className="font-normal text-muted-foreground">({list.length})</span></h4>
      {list.length ? (
        <ul className="space-y-1">
          {list.map((d) => (
            <li key={d.title} className="flex gap-2 text-xs leading-snug text-subtle-foreground"><Dot d={d} /><span><span className="font-medium text-foreground">{d.title}</span>{d.polarity === 'negative' ? ' (issue)' : ' (strength)'}</span></li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted-foreground">None.</p>}
    </div>
  );
}

export function CompareView({ items, initialA, onClose, onDuplicate, onEdit }: { items: Paywall[]; initialA: string; onClose: () => void; onDuplicate?: (id: string) => string; onEdit?: (id: string) => void }) {
  const [aId, setA] = useState(initialA);
  const [bId, setB] = useState(items.find((x) => x.id !== initialA)?.id ?? initialA);
  const [device, setDevice] = useState<Device>('desktop');
  const A = items.find((x) => x.id === aId) ?? items[0];
  const B = items.find((x) => x.id === bId) ?? items[0];
  const ea = useMemo(() => evaluatePaywall(A), [A]);
  const eb = useMemo(() => evaluatePaywall(B), [B]);
  const ta = new Set(ea.decisions.map((d) => d.title)), tb = new Set(eb.decisions.map((d) => d.title));
  const onlyA = ea.decisions.filter((d) => !tb.has(d.title));
  const onlyB = eb.decisions.filter((d) => !ta.has(d.title));
  const opts = items.map((x) => ({ value: x.id, label: x.name }));
  const delta = (a: number, b: number) => { const d = b - a; return <span className={cx('tabular-nums', d > 0 ? 'text-success-text' : d < 0 ? 'text-destructive-text' : 'text-muted-foreground')}>{d > 0 ? '+' : ''}{d}</span>; };

  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-label="Compare designs">
      <div className="flex flex-wrap items-end gap-3 border-b border-border bg-card px-3 py-2">
        <div className="w-56"><Select label="Version A" value={aId} onChange={setA} options={opts} /></div>
        <div className="w-56"><Select label="Version B" value={bId} onChange={setB} options={opts} /></div>
        <Segmented label="Device" value={device} onChange={setDevice} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'tablet', label: 'Tablet' }, { value: 'mobile', label: 'Mobile' }]} />
        <div className="ml-auto"><Btn onClick={onClose}>Back to editing</Btn></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {A.id === B.id && (
          <div role="status" className="m-3 flex flex-wrap items-center gap-2 rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">
            <span className="flex-1">Both sides show the same design. Make a copy as version B, change one thing, then compare.</span>
            {onDuplicate && <Btn size="xs" variant="primary" onClick={() => setB(onDuplicate(A.id))}>Duplicate as version B</Btn>}
          </div>
        )}
        {A.id !== B.id && onEdit && /\(B\)$/.test(B.name) && JSON.stringify({ ...A, id: '', name: '' }) === JSON.stringify({ ...B, id: '', name: '' }) && (
          <div role="status" className="m-3 flex flex-wrap items-center gap-2 rounded-md bg-info-50 p-2 text-xs text-info-text border border-info-200">
            <span className="flex-1">“{B.name}” is an exact copy of A. Change the one thing you want to compare.</span>
            <Btn size="xs" onClick={() => onEdit(B.id)}>Edit version B</Btn>
          </div>
        )}
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          {[{ p: A, e: ea, l: 'A' }, { p: B, e: eb, l: 'B' }].map(({ p, e, l }) => (
            <section key={l} aria-label={`Version ${l}`} className="studio-canvas min-w-0 rounded-xl border border-border p-3">
              <div className="mb-3 flex items-center gap-3">
                <ScoreRing value={e.overall} size={44} />
                <div className="min-w-0"><div className="text-xs font-semibold text-subtle-foreground">Version {l}</div><div className="truncate text-base font-semibold">{p.name}</div><div className="text-2xs text-muted-foreground">{band(e.overall, !!e.draft?.length).label}{e.ethics.length ? ` · ${e.ethics.length} deceptive pattern${e.ethics.length > 1 ? 's' : ''}` : ''}</div></div>
              </div>
              <Scaled p={p} device={device} />
            </section>
          ))}
        </div>
        <div className="grid gap-4 px-4 pb-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <section className="rounded-xl border border-border bg-card p-3">
            <h3 className="mb-2 text-sm font-semibold">Scores</h3>
            <table className="w-full text-xs">
              <thead><tr className="text-left text-muted-foreground"><th scope="col" className="py-1 font-medium">Dimension</th><th scope="col" className="w-12 text-right font-medium">A</th><th scope="col" className="w-12 text-right font-medium">B</th><th scope="col" className="w-14 text-right font-medium">B − A</th></tr></thead>
              <tbody>
                <tr className="border-t border-border font-semibold"><th scope="row" className="py-1 text-left">Overall</th><td className="text-right tabular-nums">{ea.overall}</td><td className="text-right tabular-nums">{eb.overall}</td><td className="text-right">{delta(ea.overall, eb.overall)}</td></tr>
                {DIMS.map((d) => (
                  <tr key={d.id} className="border-t border-border"><th scope="row" className="py-1 text-left font-normal text-subtle-foreground">{d.short}</th><td className="text-right tabular-nums">{ea.scores[d.id]}</td><td className="text-right tabular-nums">{eb.scores[d.id]}</td><td className="text-right">{delta(ea.scores[d.id], eb.scores[d.id])}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-2xs text-muted-foreground">Design-quality estimates, not conversion predictions. A real test decides which version performs better.</p>
          </section>
          <section className="rounded-xl border border-border bg-card p-3">
            <h3 className="mb-2 text-sm font-semibold">What drives the difference</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <OnlyList title="Only in A" list={onlyA} />
              <OnlyList title="Only in B" list={onlyB} />
            </div>
            <p className="mt-3 text-2xs text-muted-foreground">Decisions both versions share are left out. Open a version in the editor to read each decision’s reasoning and sources.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
