// Experiments: plan (hypothesis, sample size, duration), run, enter results, conclude.
import { useEffect, useMemo, useState } from 'react';
import { Btn, Field, Menu, Segmented, Select, Text, cx } from '../ui';
import { HypothesisFields } from '../HypothesisFields';
import { allTests, readStudies, readPaywallList, TEST_KIND_LABEL, TEST_KIND_HINT, NEW_STUDY_FLAG, type TestKind } from '../../decisions/tests';
import { useActiveProject } from '../../project/store';
import { navigate } from '../shell/Nav';
import { useLedger, addExperiment, updateExperiment, removeExperiment, concludeExperiment, STATUS, type ExperimentRecord, type ExperimentDesign } from '../../decisions/store';
import { advise, evaluate } from '../../decisions/experiments';
import { reachOf } from '../../decisions/data';
import { draftHypothesis, rewordDraft } from '../../ai/hypothesis';
import { currentEngine } from '../../ai/engines';
import type { ArmResult, PlanInput } from '../../engine/stats';
import { phSupported, phStatus, phPeriod, type PeriodMetric } from '../../analytics/posthog';
import { isSample, sampleShipDate } from '../../analytics/posthogSample';
import { normPath } from '../../decisions/data';
import { dayString, type ClickDevice } from '../../reality/clicks';

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const inputCls = 'w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30';

function Num({ label, value, onChange, min, max, step, suffix, hint }: { label: string; value: number; onChange: (v: number) => void; min: number; max?: number; step?: number; suffix?: string; hint?: string }) {
  return (
    <Field label={label + (suffix ? ` (${suffix})` : '')} hint={hint}>
      {(id) => <input id={id} type="number" inputMode="decimal" className={inputCls} value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step ?? 'any'} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />}
    </Field>
  );
}

export function Experiments({ flash, planFor, onPlanned }: { flash: (m: string) => void; planFor: string | null; onPlanned: () => void }) {
  const { experiments, decisions } = useLedger();
  const project = useActiveProject();
  const [creating, setCreating] = useState<ExperimentDesign | null>(planFor ? 'ab' : null);
  // Every test in the project, whatever ran it; experiments are edited here, the others where they run.
  const tests = allTests(project.id, experiments, readStudies(), readPaywallList());
  const kinds = (Object.keys(TEST_KIND_LABEL) as TestKind[]).filter((k) => tests.some((t) => t.kind === k));
  const [kind, setKind] = useState<'all' | TestKind>('all');
  const shown = tests.filter((t) => kind === 'all' || t.kind === kind);
  const withPeople = () => { try { sessionStorage.setItem(NEW_STUDY_FLAG, '1'); } catch { /* storage off */ } navigate('test'); };
  return (
    <div className="space-y-3">
      {creating ? <Planner key={creating} decisionId={planFor} initialDesign={creating} onCancel={() => { setCreating(null); onPlanned(); }} onSaved={() => { setCreating(null); onPlanned(); flash('Test planned'); }} />
        : <div className="flex flex-wrap items-center justify-between gap-2"><p className="max-w-2xl text-sm text-subtle-foreground">Every test in this project in one list: experiments on live traffic, sessions with people on paywall prototypes, and live results imported for paywall designs. Write the hypothesis before the test, the same way for each.</p>
          <Menu label="New test" align="right" buttonClass="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-xs hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" items={[
            { label: TEST_KIND_LABEL.ab, hint: TEST_KIND_HINT.ab, onSelect: () => setCreating('ab') },
            { label: TEST_KIND_LABEL['before-after'], hint: TEST_KIND_HINT['before-after'], onSelect: () => setCreating('before-after') },
            { label: `${TEST_KIND_LABEL.people}…`, hint: `${TEST_KIND_HINT.people} Opens Paywall & Checkout → Test.`, onSelect: withPeople },
          ]} /></div>}
      {!tests.length && !creating && <div className="rounded-lg border border-dashed border-border-strong p-6 text-center text-sm text-subtle-foreground">No tests yet. Accept a decision and plan a test from it, start one with New test, or test paywall designs with people.</div>}
      {kinds.length > 1 && <Segmented label="Test type" value={kind} onChange={setKind} options={[{ value: 'all', label: `All (${tests.length})` }, ...kinds.map((k) => ({ value: k, label: `${TEST_KIND_LABEL[k]} (${tests.filter((t) => t.kind === k).length})` }))]} />}
      <ul className="space-y-2" aria-label="Tests">{shown.map((t) => {
        const e = t.home === 'decide' ? experiments.find((x) => `exp:${x.id}` === t.id) : undefined;
        if (e) return <ExperimentCard key={t.id} e={e} decision={decisions.find((d) => d.id === e.decisionId)?.title} decisionStatus={decisions.find((d) => d.id === e.decisionId)?.status} pageHint={(() => { const f = decisions.find((d) => d.id === e.decisionId)?.findings ?? []; const u = f.map((x) => x.source.url ?? x.urls?.[0]).find(Boolean); return u ? normPath(u) : ''; })()} flash={flash} />;
        return (
          <li key={t.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="text-base font-semibold text-foreground">{t.name}</h3><p className="text-xs text-muted-foreground">{TEST_KIND_LABEL[t.kind]} · {t.status} · runs in Paywall & Checkout → Test</p></div>
              <Btn size="xs" onClick={() => navigate('test')}>Open in Paywall & Checkout<span className="sr-only">: {t.name}</span></Btn>
            </div>
            {t.hypothesis && <p className="mt-1.5 text-subtle-foreground">{t.hypothesis}</p>}
            <p className="mt-1 text-xs text-subtle-foreground"><span className="font-medium text-foreground">Result:</span> {t.result}</p>
          </li>
        );
      })}</ul>
    </div>
  );
}

function Planner({ decisionId, initialDesign = 'ab', onCancel, onSaved }: { decisionId: string | null; initialDesign?: ExperimentDesign; onCancel: () => void; onSaved: () => void }) {
  const { decisions, datasets } = useLedger();
  const [dec, setDec] = useState(decisionId ?? '');
  const decision = decisions.find((d) => d.id === dec);
  // Traffic data for the decision's pages, if any was imported.
  const reach = useMemo(() => { if (!decision) return null; let best: ReturnType<typeof reachOf> = null; for (const f of decision.findings) { const r = reachOf(f, datasets); if (r && (!best || r.sessions > best.sessions)) best = r; } return best; }, [decision, datasets]);
  const reachDays = reach ? datasets.find((d) => d.name === reach.dataset)?.days : undefined;
  const [name, setName] = useState(decision ? decision.title.slice(0, 80) : '');
  const [h, setH] = useState({ change: decision?.title ?? '', audience: 'All visitors to the page', metric: '', expected: '' });
  const [draftNotes, setDraftNotes] = useState<string[]>([]), [aiNote, setAiNote] = useState(''), [aiBusy, setAiBusy] = useState(false);
  const draft = () => {
    if (!decision?.findings.length) return;
    const d = draftHypothesis(decision.findings, datasets);
    setH({ change: d.change, audience: d.audience, metric: d.metric, expected: d.expected });
    setPlan((p) => ({ ...p, ...(d.baseline ? { baseline: d.baseline } : {}), ...(d.dailyTraffic ? { dailyTraffic: d.dailyTraffic } : {}), ...(d.mde ? { mde: d.mde } : {}) }));
    setDraftNotes(d.notes); setAiNote('');
  };
  // A decision with findings gets a drafted hypothesis straight away (the person edits and approves it).
  useEffect(() => { if (decision?.findings.length) draft(); }, [dec]); // eslint-disable-line react-hooks/exhaustive-deps
  const reword = async () => {
    if (!decision?.findings.length) return;
    setAiBusy(true); setAiNote('');
    try { setH(await rewordDraft(currentEngine(), decision.findings, h)); setAiNote('Reworded by AI from the findings. Review it before saving.'); }
    catch (e) { setAiNote((e as Error).message); } finally { setAiBusy(false); }
  };
  const [design, setDesign] = useState<ExperimentDesign>(initialDesign);
  const [plan, setPlan] = useState<PlanInput>({ baseline: 0.03, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 1000, allocation: 1 });
  const eff: PlanInput = design === 'ab' ? plan : { ...plan, variants: 2, allocation: 1 };
  const a = advise(eff, design);
  const set = (k: keyof PlanInput) => (v: number) => setPlan({ ...plan, [k]: v });
  const useData = () => { if (!reach) return; setPlan({ ...plan, ...(reach.rate !== undefined ? { baseline: Math.round(reach.rate * 10000) / 10000 } : {}), ...(reachDays ? { dailyTraffic: Math.round(reach.sessions / reachDays) } : {}) }); };
  const save = () => {
    addExperiment({ name: name.trim() || 'Untitled experiment', decisionId: dec || undefined, hypothesis: h, design, plan: eff, arms: design === 'ab' ? [{ name: 'Control', visitors: 0, conversions: 0 }, ...Array.from({ length: plan.variants - 1 }, (_, i) => ({ name: `Variant ${String.fromCharCode(66 + i)}`, visitors: 0, conversions: 0 }))] : [{ name: 'Before', visitors: 0, conversions: 0 }, { name: 'After', visitors: 0, conversions: 0 }] });
    onSaved();
  };
  return (
    <section aria-labelledby="plan-h" className="space-y-3 rounded-lg border border-accent-300 bg-card p-3">
      <h2 id="plan-h" className="text-base font-semibold">Plan a test</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Text label="Name" value={name} onChange={setName} placeholder="e.g. Higher-contrast main button" />
        <Select label="Tests the decision" value={dec} onChange={setDec} options={[{ value: '', label: '(none)' }, ...decisions.filter((d) => d.status !== 'dropped').map((d) => ({ value: d.id, label: `${d.title.slice(0, 60)} (${STATUS[d.status].label})` }))]} />
      </div>
      {decision && decision.findings.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-card-2 p-2 text-xs">
          <Btn size="xs" onClick={draft}>Draft from the decision’s {decision.findings.length} finding{decision.findings.length === 1 ? '' : 's'}</Btn>
          <Btn size="xs" variant="ghost" disabled={aiBusy || !h.change} onClick={() => void reword()}>{aiBusy ? 'Rewording…' : 'Reword with AI'}</Btn>
          {draftNotes.length > 0 && <ul className="w-full list-disc pl-5 text-subtle-foreground">{draftNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {aiNote && <p role="status" className="w-full text-subtle-foreground">{aiNote}</p>}
        </div>
      )}
      <HypothesisFields change={h.change} onChange={(v) => setH({ ...h, change: v })} because={h.expected} onBecause={(v) => setH({ ...h, expected: v })}
        who={<Text label="for…" value={h.audience} onChange={(v) => setH({ ...h, audience: v })} placeholder="who sees it" />}
        then={<Text label="then…" value={h.metric} onChange={(v) => setH({ ...h, metric: v })} placeholder="e.g. trial sign-ups per visitor" hint="The metric, and which way you expect it to move" />}
        preview={{ who: h.audience, then: h.metric ? `${h.metric} will change` : '' }} />
      <Segmented label="Design" value={design} onChange={setDesign} options={[{ value: 'ab', label: 'A/B test', title: 'Visitors split at random between versions at the same time' }, { value: 'before-after', label: 'Before / after', title: 'Compare a period before the change with a period after' }]} />
      {reach && <p className="rounded-md bg-info-50 p-2 text-xs text-info-text border border-info-200">Data for {reach.path} in “{reach.dataset}”: {reach.sessions.toLocaleString()} sessions{reach.rate !== undefined ? `, ${pct(reach.rate, 2)} converted` : ''}{reachDays ? ` over ${reachDays} days` : ' (period unknown; set it in Data to get visitors per day)'}. <button type="button" onClick={useData} className="font-medium underline">Use these numbers</button></p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <Num label="Current conversion rate" suffix="%" value={Math.round(plan.baseline * 10000) / 100} onChange={(v) => set('baseline')(v / 100)} min={0.01} max={99} step={0.1} />
        <Num label="Smallest change worth detecting" suffix="% relative" value={Math.round(plan.mde * 1000) / 10} onChange={(v) => set('mde')(v / 100)} min={1} step={1} hint={`${pct(plan.baseline, 2)} → ${pct(plan.baseline * (1 + plan.mde), 2)}`} />
        <Num label="Visitors per day" value={plan.dailyTraffic} onChange={set('dailyTraffic')} min={1} step={10} />
 {design === 'ab' && <Num label="Share of traffic in the test" suffix="%" value={Math.round(plan.allocation * 100)} onChange={(v) => set('allocation')(Math.min(1, Math.max(0.01, v / 100)))} min={1} max={100} step={5} />}
        {design === 'ab' && <Num label="Versions incl. control" value={plan.variants} onChange={(v) => set('variants')(Math.max(2, Math.min(6, Math.round(v))))} min={2} max={6} step={1} />}
        <Num label="Significance level α" value={plan.alpha} onChange={set('alpha')} min={0.001} max={0.2} step={0.01} />
        <Num label="Power" value={plan.power} onChange={set('power')} min={0.5} max={0.99} step={0.05} />
      </div>
      <div className="rounded-md border border-border bg-card-2 p-3" aria-live="polite">
        {Number.isFinite(a.perVariant) && <p className="text-sm"><strong className="tabular-nums">{a.perVariant.toLocaleString()}</strong> visitors per version · <strong className="tabular-nums">{a.total.toLocaleString()}</strong> in total · about <strong className="tabular-nums">{a.days.toLocaleString()}</strong> day{a.days === 1 ? '' : 's'}</p>}
        <ul className="mt-1.5 space-y-1 text-xs">{a.notes.map((n, i) => <li key={i} className={cx(n.tone === 'bad' ? 'text-destructive-text' : n.tone === 'warn' ? 'text-warning-text' : 'text-success-text')}>{n.text}</li>)}</ul>
        <p className="mt-2 text-2xs text-muted-foreground">Two-sided two-proportion z-test; with more than two versions the significance level is divided between the comparisons (Bonferroni). Cross-check with any standard A/B sample-size calculator.</p>
      </div>
      <div className="flex justify-end gap-2"><Btn onClick={onCancel}>Cancel</Btn><Btn variant="primary" onClick={save} disabled={!Number.isFinite(a.perVariant)}>Save plan</Btn></div>
    </section>
  );
}

function ExperimentCard({ e, decision, decisionStatus, pageHint, flash }: { e: ExperimentRecord; decision?: string; decisionStatus?: string; pageHint?: string; flash: (m: string) => void }) {
  const a = advise(e.plan, e.design);
  const [arms, setArms] = useState<ArmResult[]>(e.arms);
  const dirty = JSON.stringify(arms) !== JSON.stringify(e.arms);
  const v = evaluate(e.design, arms, e.plan.alpha, Number.isFinite(a.perVariant) ? a.perVariant : Infinity);
  const setArm = (i: number, k: 'visitors' | 'conversions', n: number) => setArms(arms.map((x, j) => (j === i ? { ...x, [k]: Math.max(0, Math.round(n) || 0) } : x)));
  const conclusive = v.verdict.status === 'winner' || v.verdict.status === 'loser' || v.verdict.status === 'inconclusive';
  return (
    <li className="rounded-lg border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-base font-semibold text-foreground">{e.name}</h3><p className="text-xs text-muted-foreground">{e.design === 'ab' ? 'A/B test' : 'Before / after'} · {e.status === 'draft' ? 'Planned' : e.status === 'running' ? `Running since ${new Date(e.startedAt!).toLocaleDateString()}` : `Concluded ${e.endedAt ? new Date(e.endedAt).toLocaleDateString() : ''}`}{decision ? ` · tests “${decision}”${decisionStatus ? ` (${decisionStatus})` : ''}` : ''}</p></div>
        <span className="text-xs tabular-nums text-subtle-foreground">{Number.isFinite(a.perVariant) ? `${a.perVariant.toLocaleString()} per version · ~${a.days} days` : 'Plan incomplete'}</span>
      </div>
      {(e.hypothesis.change || e.hypothesis.metric) && <p className="mt-1.5 text-subtle-foreground">If we <strong>{e.hypothesis.change || '…'}</strong> for {e.hypothesis.audience || 'everyone'}, then <strong>{e.hypothesis.metric || 'the metric'}</strong> will change{e.hypothesis.expected ? ` because ${e.hypothesis.expected}` : ''}.</p>}
      {e.status === 'draft' && <div className="mt-2"><Btn size="xs" variant="primary" onClick={() => { updateExperiment(e.id, (x) => ({ ...x, status: 'running', startedAt: new Date().toISOString() })); flash('Marked as running'); }}>Mark as started</Btn></div>}
      {e.status !== 'draft' && (
        <div className="mt-2 space-y-2">
          <table className="w-full text-left text-xs">
            <thead><tr className="text-muted-foreground"><th scope="col" className="py-1 font-medium">Version</th><th scope="col" className="font-medium">Visitors</th><th scope="col" className="font-medium">Conversions</th><th scope="col" className="font-medium">Rate</th></tr></thead>
            <tbody>{arms.map((r, i) => (
              <tr key={i} className="border-t border-border">
                <th scope="row" className="py-1 pr-2 font-medium">{r.name}</th>
                <td className="pr-2"><input aria-label={`${r.name} visitors`} type="number" min={0} className={cx(inputCls, 'w-28')} value={r.visitors} disabled={e.status === 'done'} onChange={(ev) => setArm(i, 'visitors', Number(ev.target.value))} /></td>
                <td className="pr-2"><input aria-label={`${r.name} conversions`} type="number" min={0} className={cx(inputCls, 'w-28')} value={r.conversions} disabled={e.status === 'done'} onChange={(ev) => setArm(i, 'conversions', Number(ev.target.value))} /></td>
                <td className="tabular-nums">{r.visitors ? pct(r.conversions / r.visitors, 2) : '–'}</td>
              </tr>
            ))}</tbody>
          </table>
          {v.comparisons.length > 0 && <ul className="space-y-0.5 text-xs text-subtle-foreground">{v.comparisons.map((c) => <li key={c.name}>{c.name} vs {arms[0].name}: {c.lift >= 0 ? '+' : ''}{pct(c.lift)} relative ({c.diff >= 0 ? '+' : ''}{(c.diff * 100).toFixed(2)} points; 95% interval {(c.ciLow * 100).toFixed(2)} to {(c.ciHigh * 100).toFixed(2)} points), p = {c.p < 0.0001 ? '<0.0001' : c.p.toFixed(4)}</li>)}</ul>}
          <p className={cx('rounded-md p-2 text-xs', v.verdict.status === 'winner' ? 'bg-success-50 text-success-text' : v.verdict.status === 'loser' || v.verdict.status === 'srm' || v.verdict.status === 'invalid' ? 'bg-danger-50 text-destructive-text' : 'bg-card-2 text-foreground')} role="status">{v.verdict.message}</p>
          {e.status === 'running' && e.design === 'before-after' && <FillFromPostHog e={e} pageHint={pageHint ?? ''} onFill={(a, m) => { setArms(a); updateExperiment(e.id, (x) => ({ ...x, arms: a, measured: m })); flash('Both periods filled from PostHog'); }} />}
          {e.measured?.source === 'posthog-sample' && <p role="note" className="rounded-md border border-warning-200 bg-warning-50 p-2 text-xs text-warning-text">Filled from PostHog <strong>sample data</strong>: the numbers are made up, for trying the measurement out. A conclusion from them isn’t counted in Prediction accuracy.</p>}
          {e.measured && <p className="text-2xs text-muted-foreground">From PostHog{e.measured.source === 'posthog-sample' ? ' sample data' : ''}: sessions that viewed {e.measured.path} ({e.measured.device === 'all' ? 'all devices' : e.measured.device}), converting = {e.measured.metric}; before {e.measured.before[0]} to {e.measured.before[1]}, after {e.measured.after[0]} to {e.measured.after[1]} (end dates exclusive).</p>}
          {e.status === 'running' && (
            <div className="flex flex-wrap gap-2">
              {dirty && <Btn size="xs" onClick={() => { updateExperiment(e.id, (x) => ({ ...x, arms })); flash('Results saved'); }}>Save results</Btn>}
              <Btn size="xs" variant="primary" disabled={!conclusive} title={conclusive ? undefined : 'Available when each version has reached the planned sample'} onClick={() => { updateExperiment(e.id, (x) => ({ ...x, arms })); const to = concludeExperiment(e.id, v.verdict); flash(to ? `Experiment concluded; decision marked ${STATUS[to].label.toLowerCase()}` : 'Experiment concluded; the result is noted on the decision'); }}>Conclude</Btn>
            </div>
          )}
        </div>
      )}
      <div className="mt-2 border-t border-border pt-2"><Btn size="xs" variant="ghost" onClick={() => { if (window.confirm('Delete this experiment?')) { removeExperiment(e.id); flash('Experiment deleted'); } }}>Delete</Btn></div>
    </li>
  );
}

/** Fills both periods of a before/after measurement from PostHog: sessions that viewed the page, and how many converted (an event) or clicked an element. The ship day itself is left out. */
function FillFromPostHog({ e, pageHint, onFill }: { e: ExperimentRecord; pageHint: string; onFill: (arms: ArmResult[], m: NonNullable<ExperimentRecord['measured']>) => void }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { if (!phSupported()) { setOk(false); return; } let stop = false; phStatus().then((s) => { if (!stop) setOk(s.connected); }, () => { if (!stop) setOk(false); }); return () => { stop = true; }; }, []);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState(pageHint || '/');
  const [kind, setKind] = useState<'event' | 'click'>('event');
  const [value, setValue] = useState('');
  const [ship, setShip] = useState((e.startedAt ?? new Date().toISOString()).slice(0, 10));
  const [days, setDays] = useState(14);
  const [device, setDevice] = useState<ClickDevice>('all');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  if (ok === false) return <p className="text-2xs text-muted-foreground">Connect PostHog (Data → Connect) to fill both periods automatically.</p>;
  if (!ok) return null;
  const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return dayString(x); };
  const today = dayString(new Date());
  const after: [string, string] = [shift(ship, 1), shift(ship, 1 + days)];
  const short = after[1] > shift(today, 1);
  const run = async () => {
    setBusy(true); setErr('');
    try {
      const m: PeriodMetric = kind === 'event' ? { kind, event: value } : { kind, text: value };
      const before: [string, string] = [shift(ship, -days), ship];
      const aft: [string, string] = [after[0], short ? shift(today, 1) : after[1]];
      if (aft[0] >= aft[1]) throw new Error('The after period hasn’t started yet: it begins the day after the ship date.');
      const [b, a] = await Promise.all([phPeriod(path, before[0], before[1], device, m), phPeriod(path, aft[0], aft[1], device, m)]);
      onFill([{ name: e.arms[0]?.name ?? 'Before', ...b }, { name: e.arms[1]?.name ?? 'After', ...a }], { source: isSample() ? 'posthog-sample' : 'posthog', path: normPath(path), metric: kind === 'event' ? `event “${value}”` : `a click on “${value}”`, device, before, after: aft, at: new Date().toISOString() });
      setOpen(false);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  if (!open) return <Btn size="xs" variant="outline" onClick={() => setOpen(true)}>Fill from PostHog</Btn>;
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-2 text-xs">
      <legend className="px-1 font-medium">Fill both periods from PostHog</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <Text label="Page path" value={path} onChange={setPath} placeholder="/pricing" />
        <Select label="Devices" value={device} onChange={(v) => setDevice(v as ClickDevice)} options={[{ value: 'all', label: 'All devices' }, { value: 'desktop', label: 'Desktop' }, { value: 'mobile', label: 'Phones and tablets' }]} />
        <Select label="A session converts when" value={kind} onChange={(v) => setKind(v as 'event' | 'click')} options={[{ value: 'event', label: 'An event happens (e.g. signed_up)' }, { value: 'click', label: 'An element on the page is clicked' }]} />
        <Text label={kind === 'event' ? 'Event name' : 'Element text'} value={value} onChange={setValue} placeholder={kind === 'event' ? 'signed_up' : 'Start free'} />
        <Field label="Shipped on">{(id) => <input id={id} type="date" className={inputCls} value={ship} max={today} onChange={(x) => setShip(x.target.value)} />}</Field>
        <Num label="Days in each period" value={days} onChange={(v) => setDays(Math.max(7, Math.min(56, Math.round(v) || 14)))} min={7} max={56} step={1} />
      </div>
      {isSample() && ship !== sampleShipDate() && <p className="text-warning-text">Sample data: the made-up change shipped on {sampleShipDate()}. <button type="button" className="font-medium underline" onClick={() => setShip(sampleShipDate())}>Use that date</button> to see it; around other dates there is no change to find.</p>}
      <p className="text-muted-foreground">Before: {shift(ship, -days)} to {shift(ship, -1)}. After: {after[0]} to {short ? `${today} (so far; ${days} days end ${shift(after[1], -1)})` : shift(after[1], -1)}. The ship day is left out. Visitors are sessions that viewed the page.</p>
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
      <div className="flex gap-2"><Btn size="xs" variant="primary" disabled={busy || !value.trim() || !path.trim()} onClick={() => void run()}>{busy ? 'Asking PostHog…' : 'Fill'}</Btn><Btn size="xs" variant="ghost" onClick={() => setOpen(false)}>Cancel</Btn></div>
    </fieldset>
  );
}
