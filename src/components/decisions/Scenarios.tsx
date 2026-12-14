// Decisions → Scenarios: change an assumption and see what changes in the ranking and what can be tested.
import { useEffect, useMemo, useState } from 'react';
import { cx } from '../ui';
import { collectFindings } from '../../evidence/collect';
import { useLedger } from '../../decisions/store';
import { rank, moves, PRESETS, BASELINE, type Scenario, type DeviceClass } from '../../decisions/scenario';
import { SEVERITY_LABEL, type Finding } from '../../evidence/finding';
import { SEV_DOT, openSource } from './shared';

const DEV: { k: DeviceClass; label: string }[] = [{ k: 'phone', label: 'Phones' }, { k: 'tablet', label: 'Tablets' }, { k: 'desktop', label: 'Desktops' }];
const CONF = [{ v: 0, label: 'Any evidence' }, { v: 0.6, label: 'Convention or stronger' }, { v: 0.75, label: 'Research or stronger' }, { v: 0.85, label: 'Standards and measurements' }];

export function Scenarios({ projectId }: { projectId: string }) {
  const [findings, setFindings] = useState<Finding[] | null>(null);
  useEffect(() => { let stop = false; void collectFindings(projectId).then((r) => { if (!stop) setFindings(r.findings); }); return () => { stop = true; }; }, [projectId]);
  const { datasets } = useLedger();
  const [s, setS] = useState<Scenario>(PRESETS[1]);
  const base = useMemo(() => (findings ? rank(findings, datasets, BASELINE) : []), [findings, datasets]);
  const rows = useMemo(() => (findings ? rank(findings, datasets, s) : []), [findings, datasets, s]);
  const mv = useMemo(() => moves(base.slice(0, 15), rows.slice(0, 15)), [base, rows]);
  if (!findings) return <p role="status" className="text-sm text-muted-foreground">Gathering findings…</p>;
  if (!findings.length) return <p className="text-sm text-subtle-foreground">No findings yet. Audit pages or map flows first.</p>;
  const top = rows.slice(0, 15);
  const newcomers = top.slice(0, 5).filter((r) => (mv.get(r.finding.key)?.from ?? 99) > 5).length;
  const testable = top.slice(0, 10).filter((r) => r.testDays !== null && r.testDays <= 28).length;
  const withData = top.slice(0, 10).filter((r) => r.sessionsPerDay !== null).length;
  const devSum = s.devices ? Object.values(s.devices).reduce((a, b) => a + b, 0) : 1;
  const setDev = (k: DeviceClass, v: number) => setS({ ...s, name: 'Custom', devices: { ...(s.devices ?? { phone: 0.34, tablet: 0.33, desktop: 0.33 }), [k]: v / 100 } });
  return (
    <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside aria-label="Assumptions" className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm">
        <p className="rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200">These are assumptions you set, not measurements. Traffic and conversion come from imported data where it exists.</p>
        <div className="flex flex-wrap gap-1">{PRESETS.map((p) => <button key={p.name} type="button" aria-pressed={s.name === p.name} onClick={() => setS(p)} className={cx('rounded-full border px-2.5 py-0.5 text-xs', s.name === p.name ? 'border-primary bg-primary-soft text-accent-800' : 'border-border text-subtle-foreground hover:bg-hover')}>{p.name}</button>)}</div>
        <fieldset className="space-y-1.5">
          <legend className="font-medium text-foreground">Device mix</legend>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!s.devices} onChange={(e) => setS({ ...s, name: 'Custom', devices: e.target.checked ? { phone: 0.5, tablet: 0.1, desktop: 0.4 } : null })} />Assume a device mix</label>
          {s.devices && DEV.map(({ k, label }) => (
            <label key={k} className="grid grid-cols-[70px_1fr_40px] items-center gap-2">{label}<input type="range" min={0} max={100} step={1} value={Math.round(s.devices![k] * 100)} onChange={(e) => setDev(k, Number(e.target.value))} /><span className="text-right tabular-nums">{Math.round(s.devices![k] * 100)}%</span></label>
          ))}
          {s.devices && Math.abs(devSum - 1) > 0.02 && <p className="text-xs text-warning-text">Adds up to {Math.round(devSum * 100)}%, not 100%.</p>}
        </fieldset>
        <label className="grid grid-cols-[1fr_auto] items-center gap-2">Traffic <span className="tabular-nums">×{s.traffic}</span><input className="col-span-2" type="range" min={0.25} max={4} step={0.25} value={s.traffic} onChange={(e) => setS({ ...s, name: 'Custom', traffic: Number(e.target.value) })} /></label>
        <label className="block">Evidence needed<select value={s.minConfidence} onChange={(e) => setS({ ...s, name: 'Custom', minConfidence: Number(e.target.value) })} className="mt-1 h-8 w-full rounded-md border border-border bg-card px-1">{CONF.map((c) => <option key={c.v} value={c.v}>{c.label}</option>)}</select></label>
        <label className="grid grid-cols-[1fr_auto] items-center gap-2">Smallest change to detect <span className="tabular-nums">{Math.round(s.mde * 100)}%</span><input className="col-span-2" type="range" min={0.02} max={0.5} step={0.01} value={s.mde} onChange={(e) => setS({ ...s, name: 'Custom', mde: Number(e.target.value) })} /></label>
        <label className="grid grid-cols-[1fr_auto] items-center gap-2">Rate when data has none <span className="tabular-nums">{(s.fallbackRate * 100).toFixed(1)}%</span><input className="col-span-2" type="range" min={0.005} max={0.3} step={0.005} value={s.fallbackRate} onChange={(e) => setS({ ...s, name: 'Custom', fallbackRate: Number(e.target.value) })} /></label>
      </aside>
      <section aria-label="What changes" className="min-w-0 space-y-2">
        <p className="text-sm text-subtle-foreground" aria-live="polite"><strong>{s.name}:</strong> {newcomers ? `${newcomers} item${newcomers === 1 ? '' : 's'} move into the top 5` : 'the top 5 stays the same'}; {withData ? `${testable} of the top 10 can be A/B tested within 4 weeks (${withData} have traffic data)` : 'no traffic data, so testability is unknown'}.</p>
        <ol className="space-y-1">{top.map((r, i) => {
          const m = mv.get(r.finding.key), d = m?.from ? m.from - (i + 1) : null;
          return (
            <li key={r.finding.key} className="flex items-start gap-2 rounded-md border border-border bg-card p-2 text-sm">
              <span className="w-5 flex-none text-right tabular-nums text-muted-foreground">{i + 1}</span>
              <span className={cx('w-9 flex-none text-xs font-semibold tabular-nums', d === null ? 'text-primary-text' : d > 0 ? 'text-success-text' : d < 0 ? 'text-destructive-text' : 'text-muted-foreground')} aria-label={d === null ? 'new in the top 15' : d > 0 ? `up ${d}` : d < 0 ? `down ${-d}` : 'same place'}>{d === null ? 'new' : d > 0 ? `↑${d}` : d < 0 ? `↓${-d}` : '–'}</span>
              <span aria-hidden className={cx('mt-1.5 h-2.5 w-2.5 flex-none rounded-full', SEV_DOT[r.finding.severity])} />
              <span className="min-w-0 flex-1">
                <button type="button" onClick={() => openSource(r.finding)} className="text-left font-medium text-foreground hover:underline"><span className="sr-only">{SEVERITY_LABEL[r.finding.severity]}: </span>{r.finding.title}</button>
                <span className="block truncate text-2xs text-muted-foreground" title={r.formula}>{r.finding.source.label}{r.finding.devices?.length ? ` · at ${r.finding.devices.join(', ')}` : ''} · {r.formula}</span>
              </span>
              <span className="flex-none text-right text-xs tabular-nums">{r.score}<span className="block text-muted-foreground">{r.testDays === null ? (r.sessionsPerDay === null ? 'no data' : 'too little traffic') : r.testDays > 56 ? `${r.testDays} days: too long` : `test: ~${r.testDays} days`}</span></span>
            </li>
          );
        })}</ol>
        <p className="text-xs text-muted-foreground">Score = priority × share of visitors on the devices the finding was seen at × the page’s share of sessions. Test length: a two-version A/B test on the affected visitors, 95% confidence, 80% power, at least 7 days.</p>
      </section>
    </div>
  );
}
