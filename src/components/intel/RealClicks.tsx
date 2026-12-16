// Design analysis → Visual hierarchy → Real clicks: the predicted prominence of buttons and links
// against real clicks from PostHog or a CSV export, with the elements the model over- or
// underestimates. Checks with enough data feed the calibration in Learn → Prediction accuracy.
import { useEffect, useMemo, useState } from 'react';
import type { Capture } from '../../live/capture';
import type { Hierarchy } from '../../intel/hierarchy';
import { MODEL } from '../../intel/hierarchy';
import { normPath } from '../../decisions/data';
import { clicksFor, saveClicks, removeClicks, parseClicksCsv, deviceOfWidth, dayString, CLICKS_EVENT, type ClickData, type ClickDevice } from '../../reality/clicks';
import { compareClicks, MIN_CLICKS, MIN_GROUPS, type AttentionCheck, type Target } from '../../reality/compare';
import { recordAttention } from '../../reality/calibration';
import { phSupported, phStatus, phClicks } from '../../analytics/posthog';
import { isSample, registerSampleTargets } from '../../analytics/posthogSample';
import { Badge, Btn, Select, cx } from '../ui';

const DEVICE_LABEL: Record<ClickDevice, string> = { desktop: 'desktop', mobile: 'phones and tablets', all: 'all devices' };
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function useClickCheck(cap: Capture, width: number, h: Hierarchy | null, doc: () => Document | null | undefined) {
  const path = normPath(cap.url), device = deviceOfWidth(width);
  const [data, setData] = useState<ClickData | null>(() => clicksFor(path, device));
  useEffect(() => { const f = () => setData(clicksFor(path, device)); f(); window.addEventListener(CLICKS_EVENT, f); return () => window.removeEventListener(CLICKS_EVENT, f); }, [path, device]);
  const targets = useMemo((): Target[] => {
    if (!h) return [];
    const d = doc();
    return h.elements.filter((e) => e.kind === 'cta' || e.kind === 'link').map((e) => ({ el: e.el, label: e.label, prominence: e.prominence, kind: e.kind, aboveFold: e.aboveFold, href: d?.querySelector(`[data-cs-id="${e.el}"]`)?.closest('a[href]')?.getAttribute('href') ?? null }));
  }, [h]); // eslint-disable-line react-hooks/exhaustive-deps
  const check = useMemo(() => (h && data ? compareClicks(targets, data.rows, cap.url) : null), [targets, data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (check && data && !data.sample) recordAttention(check, { path, device: data.device === 'all' ? device : data.device, captureId: cap.id, title: cap.title, model: MODEL.version }); }, [check]); // eslint-disable-line react-hooks/exhaustive-deps
  return { path, device, data, check, targets };
}

export function RealClicks({ cap, path, device, data, check, targets, onShow, flash }: { cap: Capture; path: string; device: ClickDevice; data: ClickData | null; check: AttentionCheck | null; targets: Target[]; onShow: (el: string) => void; flash?: (m: string) => void }) {
  const [ph, setPh] = useState<'unknown' | 'no' | 'yes'>('unknown');
  const [days, setDays] = useState('30');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { if (!phSupported()) { setPh('no'); return; } let stop = false; phStatus().then((s) => { if (!stop) setPh(s.connected ? 'yes' : 'no'); }, () => { if (!stop) setPh('no'); }); return () => { stop = true; }; }, []);
  const load = async () => {
    setBusy(true); setErr('');
    try {
      const to = new Date(); to.setUTCDate(to.getUTCDate() + 1); const from = new Date(); from.setUTCDate(from.getUTCDate() - Number(days));
      const sample = isSample();
      if (sample) registerSampleTargets(path, targets);
      const r = await phClicks(path, dayString(from), dayString(to), device);
      if (!r.rows.length) throw new Error(`PostHog has no clicks on ${path} from ${DEVICE_LABEL[device]} in the last ${days} days. Autocapture has to be on in posthog-js.`);
      saveClicks({ path, device, source: 'posthog', sourceLabel: `${sample ? 'PostHog sample data (made up)' : 'PostHog'}, last ${days} days`, ...(sample ? { sample: true } : {}), from: dayString(from), to: dayString(to), pageviews: r.pageviews, rows: r.rows });
      flash?.(sample ? 'Sample clicks loaded' : 'Clicks loaded from PostHog');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const importCsv = async (f: File) => {
    setErr('');
    try { const rows = parseClicksCsv(await f.text()); saveClicks({ path, device, source: 'csv', sourceLabel: f.name, from: '', to: '', pageviews: null, rows }); flash?.(`${rows.length} rows imported`); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <section aria-label="Real clicks">
      <h3 className="mb-1 font-semibold">Predicted vs real clicks</h3>
      <p className="mb-1.5 text-subtle-foreground">Real clicks on buttons and links of {path}, from {DEVICE_LABEL[device]}, against the predicted prominence. Clicks show what people act on, not everything they look at.</p>
      <div className="flex flex-wrap items-end gap-1.5">
        {ph === 'yes' && <><Select label="Period" value={days} onChange={setDays} options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }]} /><Btn size="sm" variant="outline" disabled={busy} onClick={() => void load()}>{busy ? 'Loading…' : isSample() ? 'Load sample clicks' : 'Load from PostHog'}</Btn></>}
        <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-border px-2.5 text-xs font-medium hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-ring">Import CSV<input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importCsv(f); }} /></label>
      </div>
      {ph === 'no' && !data && <p className="mt-1 text-xs text-muted-foreground">With PostHog connected (Decisions → Data → Connect), clicks load here directly. Any tool’s export works as a CSV with an element text or link column and a click count.</p>}
      {err && <p role="alert" className="mt-1 text-xs text-destructive-text">{err}</p>}
      {data?.sample && <p role="note" className="mt-2 rounded-md border border-warning-200 bg-warning-50 p-2 text-xs text-warning-text">Sample data: these clicks are made up, so the comparison below shows how the check works, not how good the prediction is. It isn’t counted in Prediction accuracy.</p>}
      {data && check && <Result data={data} check={check} onShow={onShow} />}
      {data && <p className="mt-1 text-2xs text-muted-foreground">{data.sourceLabel}{data.pageviews ? ` · ${data.pageviews.toLocaleString('en')} page views` : ''} · {check?.totalClicks.toLocaleString('en')} clicks · loaded {new Date(data.at).toLocaleDateString()} · <button type="button" className="underline" onClick={() => removeClicks(data.id)}>Remove</button>{cap.capturedAt && data.from && new Date(cap.capturedAt) < new Date(data.from) ? ' · the capture is older than this period: if the page changed, capture it again' : ''}</p>}
    </section>
  );
}

function Result({ data, check: c, onShow }: { data: ClickData; check: AttentionCheck; onShow: (el: string) => void }) {
  const tone = c.verdict === 'agrees' ? 'border-success-200 bg-success-50 text-success-text' : c.verdict === 'partly' ? 'border-warning-200 bg-warning-50 text-warning-text' : c.verdict === 'differs' ? 'border-danger-200 bg-danger-50 text-destructive-text' : 'border-border bg-card-2 text-foreground';
  const name = (g: { label: string; els: string[] }) => <button type="button" className="inline-flex min-h-6 max-w-full items-center text-left hover:underline" onClick={() => onShow(g.els[0])}>{g.label}</button>;
  return (
    <div className="mt-2 space-y-2">
      <p role="status" className={cx('rounded-md border p-2 text-xs', tone)}>
        {c.status === 'too-little'
          ? `Too little to judge: ${c.groups.length} matched buttons and links and ${c.matchedClicks} matched clicks (at least ${MIN_GROUPS} and ${MIN_CLICKS} are needed).`
          : <><strong>{c.verdict === 'agrees' ? 'The prediction agrees with real clicks' : c.verdict === 'partly' ? 'The prediction partly agrees with real clicks' : 'The prediction differs from real clicks'}</strong> (Spearman’s ρ {c.rho} over {c.groups.filter((g) => g.compared).length} elements: those clicked and as many of the top predicted). {c.topAgrees ? `The predicted main action, “${c.topPredicted?.label}”, is also the most clicked.` : `Predicted first: “${c.topPredicted?.label}”; most clicked: “${c.topReal?.label}”.`}</>}
      </p>
      {c.coverage < 0.5 && c.totalClicks > 0 && <p className="text-xs text-warning-text">Only {pct(c.coverage)} of the clicks matched elements in this capture: many go to things it doesn’t show (menus, pop-ups, cookie banners) or the page has changed.</p>}
      <table className="w-full text-xs">
        <thead><tr className="text-left text-muted-foreground"><th className="font-medium">Element</th><th className="font-medium">Predicted</th><th className="font-medium">Clicks</th><th className="font-medium" title="Rank by clicks; – when nobody clicked it">Real</th></tr></thead>
        <tbody>{c.groups.slice(0, 15).map((g) => (
          <tr key={g.key} className="border-t border-border">
            <td className={cx('max-w-[130px] truncate py-0.5', !g.compared && 'text-muted-foreground')}>{name(g)}{g.els.length > 1 && <span className="text-muted-foreground"> ×{g.els.length}</span>}</td>
            <td className="tabular-nums">{g.predictedRank}</td>
            <td className="tabular-nums">{pct(g.share)}</td>
            <td className={cx('tabular-nums', (c.over.includes(g) || c.under.includes(g)) && 'font-semibold text-destructive-text')}>{g.realRank || '–'}</td>
          </tr>))}</tbody>
      </table>
      {c.status === 'ok' && (c.over.length > 0 || c.under.length > 0) && (
        <ul className="space-y-1 text-xs">
          {c.over.map((g) => <li key={g.key}><Badge tone="warn">Overestimated</Badge> {name(g)}: predicted {g.predictedRank}, {pct(g.share)} of clicks. Prominent but passed over: check that its label and place match what people want here.</li>)}
          {c.under.map((g) => <li key={g.key}><Badge tone="info">Underestimated</Badge> {name(g)}: predicted {g.predictedRank}, yet {pct(g.share)} of clicks ({g.realRank === 1 ? 'the most' : `${g.realRank}${['st', 'nd', 'rd'][g.realRank - 1] ?? 'th'} most`} clicked). People look for it: it may deserve more prominence.</li>)}
        </ul>
      )}
      {c.unmatched.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-subtle-foreground">Clicks on things not in this capture ({c.unmatched.length})</summary><ul className="mt-1 space-y-0.5">{c.unmatched.slice(0, 8).map((u, i) => <li key={i} className="truncate">{u.text || u.href} <span className="text-muted-foreground">{u.clicks.toLocaleString('en')}</span></li>)}</ul></details>}
      {data.source === 'csv' && <p className="text-2xs text-muted-foreground">Device and period are as exported; the app can’t check them for a CSV.</p>}
    </div>
  );
}
