// Small dependency-free SVG/HTML charts. Every chart states its data kind.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BEvent, DataKind, Session } from '../../behavior/types';
import type { CI } from '../../behavior/bstats';
import { fmtMs, fmtPct } from '../../behavior/bstats';
import { cx } from '../ui';

/** Read a theme token at runtime so SVG attributes follow the active theme. */
const tokCache: Record<string, string> = {};
export function tok(name: string) {
  if (tokCache[name]) return tokCache[name];
  try { const v = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim(); if (v) return (tokCache[name] = `rgb(${v})`); } catch { /* ignore */ }
  return '#888';
}

const KIND: Record<DataKind, { label: string; cls: string; title: string }> = {
  measured: { label: 'Measured', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200', title: 'Recorded from real participant sessions' },
  reported: { label: 'Participant-reported', cls: 'bg-info-50 text-info-text ring-info-200', title: 'Answers participants gave after the task' },
  calculated: { label: 'Research-based calculation', cls: 'bg-violet-50 text-violet-800 ring-violet-200', title: 'A published formula applied to known inputs' },
  heuristic: { label: 'Heuristic', cls: 'bg-warning-50 text-warning-text ring-warning-200', title: 'Rule-based design assessment, not validated' },
  simulated: { label: 'Simulated', cls: 'bg-muted text-subtle-foreground ring-border', title: 'Hypothetical values from the what-if model' },
};
export function KindBadge({ k }: { k: DataKind }) {
  const m = KIND[k];
  return <span title={m.title} className={cx('inline-flex items-center whitespace-nowrap rounded px-1.5 py-px text-2xs font-medium ring-1 ring-inset', m.cls)}>{m.label}</span>;
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(400);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(() => setW(ref.current?.clientWidth ?? 400));
    ro.observe(ref.current);
    setW(ref.current.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const PALETTE = ['#8e80ff', '#ff8a5c', '#2dd4bf', '#e879f9', '#fbbf24', '#a3e635'];
export const colorOf = (i: number) => PALETTE[i % PALETTE.length];

/** Strip plot of individual task times + central estimate and 95% CI, one row per group. */
export function TimeStrip({ groups, label }: { groups: { name: string; values: number[]; ci: CI }[]; label: string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const all = groups.flatMap((g) => g.values);
  const max = Math.max(1000, ...all, ...groups.map((g) => (isFinite(g.ci.hi) ? g.ci.hi : 0))) * 1.08;
  const L = 96, R = 12, rowH = 34, H = groups.length * rowH + 26;
  const x = (v: number) => L + (v / max) * (W - L - R);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  return (
    <div ref={ref} className="w-full">
      <svg width={W} height={H} role="img" aria-label={`${label}: individual sessions and 95% confidence interval per variant`}>
        {ticks.map((t) => <g key={t}><line x1={x(t)} x2={x(t)} y1={4} y2={H - 20} stroke={tok('ink-100')} /><text x={x(t)} y={H - 6} fontSize="10" textAnchor="middle" fill={tok('ink-400')}>{fmtMs(t)}</text></g>)}
        {groups.map((g, i) => {
          const cy = 16 + i * rowH;
          return (
            <g key={g.name}>
              <text x={L - 8} y={cy + 4} fontSize="11" textAnchor="end" fill={tok('ink-700')}>{g.name.length > 14 ? g.name.slice(0, 13) + '…' : g.name}</text>
              {g.values.map((v, j) => <circle key={j} cx={x(v)} cy={cy + ((j * 7) % 13) - 6} r={3} fill={colorOf(i)} opacity={0.45} />)}
              {isFinite(g.ci.lo) && <line x1={x(g.ci.lo)} x2={x(g.ci.hi)} y1={cy} y2={cy} stroke={tok('ink-900')} strokeWidth={2} />}
              {isFinite(g.ci.est) && <rect x={x(g.ci.est) - 1.5} y={cy - 8} width={3} height={16} fill={tok('ink-900')} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Horizontal bars with Wilson CI whiskers. */
export function RateBars({ rows }: { rows: { name: string; ci: CI; color?: string }[] }) {
  return (
    <ul className="space-y-1.5">
      {rows.map((r, i) => (
        <li key={r.name} className="grid grid-cols-[96px_1fr_92px] items-center gap-2 text-2xs">
          <span className="truncate text-subtle-foreground" title={r.name}>{r.name}</span>
          <div className="relative h-3 rounded bg-muted" role="img" aria-label={`${r.name}: ${fmtPct(r.ci.est)}, 95% CI ${fmtPct(r.ci.lo)} to ${fmtPct(r.ci.hi)}`}>
            {isFinite(r.ci.est) && <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${r.ci.est * 100}%`, background: r.color ?? colorOf(i), opacity: 0.8 }} />}
            {isFinite(r.ci.lo) && <div className="absolute top-1/2 h-px bg-ink-900" style={{ left: `${r.ci.lo * 100}%`, width: `${(r.ci.hi - r.ci.lo) * 100}%` }} />}
          </div>
          <span className="text-right tabular-nums text-foreground">{fmtPct(r.ci.est)} <span className="text-muted-foreground">n={r.ci.n}</span></span>
        </li>
      ))}
    </ul>
  );
}

export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-1">
      {steps.map((s) => (
        <li key={s.label} className="grid grid-cols-[110px_1fr_36px] items-center gap-2 text-2xs">
          <span className="text-subtle-foreground">{s.label}</span>
          <div className="h-4 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${(s.value / max) * 100}%` }} /></div>
          <span className="text-right tabular-nums">{s.value}</span>
        </li>
      ))}
    </ol>
  );
}

export function FrictionBar({ label, value, compare, title }: { label: string; value: number; compare?: number; title?: string }) {
  const col = value < 25 ? '#22c55e' : value < 45 ? '#65a30d' : value < 65 ? '#facc15' : '#f87171';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_120px_32px] items-center gap-2 text-2xs" title={title}>
      <span className="truncate text-subtle-foreground">{label}</span>
      <div className="relative h-2 rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: col }} />
        {compare !== undefined && <div className="absolute -top-0.5 h-3 w-0.5 bg-ink-900" style={{ left: `${compare}%` }} title={`Before: ${compare}`} />}
      </div>
      <span className="text-right font-semibold tabular-nums">{value}</span>
    </div>
  );
}

const LANES: { id: string; label: string; types: BEvent['type'][]; color: string }[] = [
  { id: 'view', label: 'CTA in viewport', types: ['cta-visible', 'cta-hidden'], color: '#2dd4bf' },
  { id: 'scroll', label: 'Scrolling', types: ['scroll'], color: tok('ink-400') },
  { id: 'pointer', label: 'Approach / hover', types: ['cta-approach', 'cta-enter', 'cta-leave'], color: '#8e80ff' },
  { id: 'focus', label: 'Focus', types: ['cta-focus', 'cta-blur'], color: '#e879f9' },
  { id: 'pause', label: 'Pauses ≥2s', types: ['idle'], color: '#facc15' },
  { id: 'click', label: 'Clicks / taps', types: ['cta-down', 'cta-activate', 'cta-repeat', 'near-miss', 'other-action', 'dead-click', 'confirm-open', 'confirm-cancel'], color: tok('ink-900') },
  { id: 'flow', label: 'Form & flow', types: ['loading', 'flow-step', 'field-focus', 'field-input', 'validation-error', 'flow-back', 'flow-cancel', 'action-error'], color: '#ff8a5c' },
  { id: 'outcome', label: 'Outcome', types: ['complete', 'abandon', 'tab-hidden', 'tab-visible'], color: '#22c55e' },
];
const STAGES: { label: string; from: BEvent['type'] | 'start'; to: BEvent['type'] | 'end' }[] = [
  { label: 'Exposure', from: 'start', to: 'cta-visible' },
  { label: 'Exploration & consideration (conceptual)', from: 'cta-visible', to: 'cta-activate' },
  { label: 'Activation → completion', from: 'cta-activate', to: 'end' },
];
const ERRORISH = new Set(['near-miss', 'cta-repeat', 'other-action', 'validation-error', 'action-error', 'flow-cancel', 'confirm-cancel', 'abandon']);

/** Lane timeline of one session with a scrubbable cursor. */
export function SessionTimeline({ s, cursor, onCursor, onSelect, selected }: { s: Session; cursor: number; onCursor: (t: number) => void; onSelect: (e: BEvent) => void; selected?: BEvent | null }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const end = Math.max(1, s.events[s.events.length - 1]?.t ?? 1);
  const L = 112, R = 10, laneH = 18, top = 22;
  const x = (t: number) => L + (t / end) * (W - L - R);
  const H = top + LANES.length * laneH + 22;
  const at = (type: BEvent['type']) => s.events.find((e) => e.type === type)?.t;
  const stageSpan = STAGES.map((st) => ({ ...st, a: st.from === 'start' ? 0 : at(st.from as BEvent['type']), b: st.to === 'end' ? (at('complete') ?? at('abandon') ?? end) : at(st.to as BEvent['type']) }));
  const events = s.events.filter((e) => e.type !== 'pointer' && e.type !== 'stage-ready' && e.type !== 'task-start');
  return (
    <div ref={ref} className="w-full select-none">
      <svg width={W} height={H} role="img" aria-label="Session timeline" onPointerDown={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const t = ((e.clientX - r.left - L) / (W - L - R)) * end; if (t >= 0) onCursor(Math.min(end, t)); }}>
        {stageSpan.map((st, i) => st.a !== undefined && st.b !== undefined && st.b > st.a && (
          <g key={st.label}><rect x={x(st.a)} y={2} width={Math.max(1, x(st.b) - x(st.a))} height={14} fill={[tok('accent-100'), tok('amber-100'), tok('green-100')][i]} /><text x={x(st.a) + 4} y={12} fontSize="9.5" fill={tok('ink-700')}>{x(st.b) - x(st.a) > 120 ? st.label : st.label.split(' ')[0]}</text></g>
        ))}
        {LANES.map((ln, i) => (
          <g key={ln.id}>
            <text x={L - 8} y={top + i * laneH + 12} fontSize="10" textAnchor="end" fill={tok('ink-500')}>{ln.label}</text>
            <line x1={L} x2={W - R} y1={top + i * laneH + 9} y2={top + i * laneH + 9} stroke={tok('ink-100')} />
          </g>
        ))}
        {(() => { // visibility spans
          const spans: [number, number][] = []; let st: number | null = null;
          for (const e of s.events) { if (e.type === 'cta-visible') st = e.t; if (e.type === 'cta-hidden' && st !== null) { spans.push([st, e.t]); st = null; } }
          if (st !== null) spans.push([st, end]);
          return spans.map(([a, b], i) => <rect key={i} x={x(a)} y={top + 4} width={Math.max(1, x(b) - x(a))} height={10} rx={2} fill="#0f766e" opacity={0.25} />);
        })()}
        {events.map((e, i) => {
          const li = LANES.findIndex((l) => l.types.includes(e.type));
          if (li < 0) return null;
          const cy = top + li * laneH + 9;
          const err = ERRORISH.has(e.type);
          const sel = selected === e;
          if (e.type === 'idle') return <rect key={i} x={x(e.t - (e.d ?? 0))} y={cy - 4} width={Math.max(2, x(e.t) - x(e.t - (e.d ?? 0)))} height={8} rx={2} fill="#ca8a04" opacity={0.6} onClick={(ev) => { ev.stopPropagation(); onSelect(e); }} style={{ cursor: 'pointer' }}><title>Pause {fmtMs(e.d ?? 0)}</title></rect>;
          return <circle key={i} cx={x(e.t)} cy={cy} r={sel ? 5.5 : e.type === 'scroll' ? 2 : 4} fill={err ? '#f87171' : LANES[li].color} stroke={sel ? tok('ink-900') : tok('surface')} strokeWidth={sel ? 2 : 1} onClick={(ev) => { ev.stopPropagation(); onSelect(e); }} style={{ cursor: 'pointer' }}><title>{`${fmtMs(e.t)} · ${e.type}${e.note ? ` · ${e.note}` : ''}`}</title></circle>;
        })}
        <line x1={x(cursor)} x2={x(cursor)} y1={2} y2={H - 18} stroke="#f87171" strokeWidth={1.5} />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={x(f * end)} y={H - 4} fontSize="10" textAnchor="middle" fill={tok('ink-400')}>{fmtMs(f * end)}</text>)}
      </svg>
    </div>
  );
}

/** Replays pointer path, CTA position, clicks and scroll up to time t. */
export function ReplayView({ s, t }: { s: Session; t: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const scale = Math.min(1, W / Math.max(1, s.stage.w));
  const upto = useMemo(() => s.events.filter((e) => e.t <= t), [s, t]);
  const scrollY = [...upto].reverse().find((e) => e.type === 'scroll')?.y ?? 0;
  const vh = s.stage.h;
  const pts = upto.filter((e) => e.type === 'pointer' && e.x !== undefined);
  const clicks = upto.filter((e) => ['cta-down', 'cta-repeat', 'near-miss', 'other-action', 'dead-click'].includes(e.type) && e.x !== undefined);
  const visible = (() => { let v = false; for (const e of upto) { if (e.type === 'cta-visible') v = true; if (e.type === 'cta-hidden') v = false; } return v; })();
  const r = s.ctaRect;
  const last = pts[pts.length - 1];
  return (
    <div ref={ref} className="w-full">
      <svg width={s.stage.w * scale} height={vh * scale} viewBox={`0 ${scrollY} ${s.stage.w} ${vh}`} className="rounded border border-border bg-card-2" role="img" aria-label="Replay of pointer movement and clicks (behavioural proxy)">
        {r && <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={6} fill={visible ? '#8e80ff' : 'none'} fillOpacity={0.18} stroke="#8e80ff" strokeDasharray={visible ? undefined : '4 3'} />}
        {r && <text x={r.x + 4} y={r.y - 4} fontSize="11" fill="#8e80ff">CTA{visible ? '' : ' (not in view)'}</text>}
        {pts.length > 1 && <polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#e879f9" strokeWidth={1.5} opacity={0.55} />}
        {clicks.map((c, i) => <circle key={i} cx={c.x} cy={c.y} r={7} fill={c.type === 'cta-down' ? '#22c55e' : '#f87171'} opacity={0.7}><title>{c.type}</title></circle>)}
        {last && <circle cx={last.x} cy={last.y} r={5} fill="#e879f9" />}
      </svg>
      {!pts.length && s.flags.includes('pointer-sampling-off') && <p className="mt-1 text-2xs text-muted-foreground">Pointer sampling was off for this study.</p>}
    </div>
  );
}

export function Scatter({ points, line, xLabel, yLabel }: { points: { x: number; y: number }[]; line?: { a: number; b: number }; xLabel: string; yLabel: string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const H = 200, L = 46, B = 30, T = 8, R = 10;
  const xm = Math.max(1, ...points.map((p) => p.x)) * 1.1, ym = Math.max(1, ...points.map((p) => p.y)) * 1.1;
  const X = (v: number) => L + (v / xm) * (W - L - R), Y = (v: number) => H - B - (v / ym) * (H - B - T);
  return (
    <div ref={ref} className="w-full">
      <svg width={W} height={H} role="img" aria-label={`${yLabel} against ${xLabel}`}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke={tok('ink-300')} /><line x1={L} x2={L} y1={T} y2={H - B} stroke={tok('ink-300')} />
        <text x={(W + L) / 2} y={H - 6} fontSize="10" textAnchor="middle" fill={tok('ink-500')}>{xLabel}</text>
        <text x={12} y={(H - B) / 2} fontSize="10" textAnchor="middle" fill={tok('ink-500')} transform={`rotate(-90 12 ${(H - B) / 2})`}>{yLabel}</text>
        {[0, 0.5, 1].map((f) => <text key={f} x={L - 4} y={Y(f * ym) + 3} fontSize="9" textAnchor="end" fill={tok('ink-400')}>{Math.round(f * ym)}</text>)}
        {[0, 0.5, 1].map((f) => <text key={f} x={X(f * xm)} y={H - B + 12} fontSize="9" textAnchor="middle" fill={tok('ink-400')}>{(f * xm).toFixed(1)}</text>)}
        {line && <line x1={X(0)} y1={Y(line.a)} x2={X(xm)} y2={Y(line.a + line.b * xm)} stroke="#f87171" strokeWidth={1.5} />}
        {points.map((p, i) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={3.5} fill="#8e80ff" opacity={0.7} />)}
      </svg>
    </div>
  );
}
