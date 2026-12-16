// Flows → Traffic: the opportunity map. The main path, each step sized by real traffic and marked by
// the friction its findings add up to.
import { useMemo, useState } from 'react';
import { auditPage } from '../../audit/engine';
import { fromAuditIssue, type Finding } from '../../evidence/finding';
import type { Capture } from '../../live/capture';
import { Btn, cx } from '../ui';
import { useLedger } from '../../decisions/store';
import { flowTraffic } from '../../flows/traffic';
import { phSupported, phStatus, phFunnel } from '../../analytics/posthog';
import { snapshotOf } from '../../cloud/kinds';
import { SEVERITY_LABEL } from '../../evidence/finding';
import type { Flow } from '../../flows/model';
import type { FlowAnalysis } from '../../flows/analyze';

const level = (p: number) => (p >= 40 ? { label: 'High friction', cls: 'bg-danger-100 text-destructive-text' } : p >= 15 ? { label: 'Some friction', cls: 'bg-warning-100 text-warning-text' } : p > 0 ? { label: 'Low friction', cls: 'bg-muted text-subtle-foreground' } : { label: 'No findings', cls: 'bg-success-50 text-success-text' });

export function FlowTraffic({ flow, a, caps, onChange, onSel, flash }: { flow: Flow; a: FlowAnalysis; caps: Map<string, Capture>; onChange: (f: Flow) => void; onSel: (id: string) => void; flash: (m: string) => void }) {
  const { datasets } = useLedger();
  // Page findings for steps whose screen was captured here (or shared as a summary).
  const pageFindings = useMemo(() => { const m = new Map<string, Finding[]>(); for (const [id, c] of caps) { try { m.set(id, auditPage(c).issues.map((i) => fromAuditIssue(i, { captureId: id, title: c.title, url: c.url }))); } catch { /* skip */ } } return m; }, [caps]);
  const t = flowTraffic(flow, a, datasets, (id) => pageFindings.get(id) ?? snapshotOf(id)?.findings ?? []);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [days, setDays] = useState(30);
  const max = Math.max(1, ...t.steps.map((s) => s.count ?? 0));
  const urls = t.steps.every((s) => s.path);
  const getFunnel = async () => {
    setBusy(true); setErr('');
    try {
      const st = await phStatus();
      if (!st.connected) throw new Error('Connect PostHog first in Decisions → Data.');
      const counts = await phFunnel(t.steps.map((s) => s.path!), days);
      onChange({ ...flow, funnel: { source: 'posthog', ...(st.sample ? { sample: true } : {}), strict: true, days, fetchedAt: new Date().toISOString(), steps: t.steps.map((s, i) => ({ nodeId: s.nodeId, path: s.path!, count: counts[i] })) } });
      flash(st.sample ? 'Funnel filled from sample data' : 'Funnel updated from PostHog');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!a.path) return <p className="text-subtle-foreground">Choose a goal with a route from the start to see traffic along it.</p>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-subtle-foreground">{t.note}</p>
      <ol className="space-y-1.5">{t.steps.map((s, i) => {
        const l = level(s.friction);
        return (
          <li key={s.nodeId} className={cx('rounded-md border p-2', t.biggestDrop === i ? 'border-danger-400' : 'border-border')}>
            {i > 0 && s.carried !== null && <p className={cx('-mt-1 mb-1 text-xs', t.strict && s.carried < 0.5 ? 'font-semibold text-destructive-text' : 'text-subtle-foreground')}>{t.strict ? `↓ ${(s.carried * 100).toFixed(1)}% continue, ${((1 - s.carried) * 100).toFixed(1)}% drop off` : `↓ ${(s.carried * 100).toFixed(0)}% as many sessions as the step before`}{t.biggestDrop === i ? ' · biggest drop-off' : ''}</p>}
            <div className="flex items-start gap-2">
              <span className="w-5 flex-none text-right tabular-nums text-muted-foreground">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <button type="button" onClick={() => onSel(s.nodeId)} className="block max-w-full truncate text-left font-medium text-foreground hover:underline">{s.title}</button>
                <p className="truncate text-2xs text-muted-foreground">{s.path ?? 'no address'}</p>
                <div className="mt-1 h-2 rounded bg-muted" aria-hidden><div className="h-2 rounded bg-accent-500" style={{ width: `${s.count !== null ? Math.max(2, (s.count / max) * 100) : 0}%` }} /></div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                  <span className="tabular-nums">{s.count !== null ? `${s.count.toLocaleString()} ${t.strict ? 'people' : 'sessions'}` : 'no traffic data'}</span>
                  <span className={cx('rounded px-1.5 py-px font-medium', l.cls)} title={`Sum of the priority of this step's findings: ${s.friction}`}>{l.label}{s.friction ? ` · ${s.friction}` : ''}</span>
                </p>
                {s.findings.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-subtle-foreground">{[...s.findings].sort((x, y) => (y.severity === 'critical' ? 3 : y.severity === 'major' ? 2 : 1) - (x.severity === 'critical' ? 3 : x.severity === 'major' ? 2 : 1)).slice(0, 3).map((f) => <li key={f.key}><span className="sr-only">{SEVERITY_LABEL[f.severity]}: </span>· {f.title}</li>)}</ul>}
              </div>
            </div>
          </li>
        );
      })}</ol>
      {phSupported() && urls && (
        <div className="space-y-1.5 rounded-md bg-card-2 p-2 text-xs">
          <p>An ordered funnel shows real drop-off between these {t.steps.length} pages.</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">Period <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-7 rounded border border-border bg-card px-1"><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select></label>
            <Btn size="xs" variant="primary" disabled={busy} onClick={() => void getFunnel()}>{busy ? 'Asking PostHog…' : t.strict ? 'Refresh funnel from PostHog' : 'Get funnel from PostHog'}</Btn>
            {flow.funnel && <span className="text-muted-foreground">fetched {new Date(flow.funnel.fetchedAt).toLocaleString()}</span>}
          </div>
        </div>
      )}
      {!urls && <p className="text-xs text-muted-foreground">Some steps have no web address (Figma frames), so traffic can’t be matched to them.</p>}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
      <p className="text-2xs text-muted-foreground">Friction = the sum of the priority (severity × confidence) of the step’s flow findings and, for audited pages, its page findings. It shows where the evidence of problems is, not a predicted drop-off.</p>
    </div>
  );
}
