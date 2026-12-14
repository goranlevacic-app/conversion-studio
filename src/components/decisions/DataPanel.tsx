// Analytics data for the project: a CSV with one row per page. Used to weigh findings by how many
// people see the page (opportunity) and to fill in experiment plans.
import { useState } from 'react';
import { Btn, Field, Text } from '../ui';
import { readPagesCsv, type ParsedData } from '../../decisions/data';
import { addDataset, removeDataset, useLedger } from '../../decisions/store';
import { Connectors } from './Connectors';

const POSTHOG_SQL = "SELECT properties.$pathname AS path, count() AS views\nFROM events\nWHERE event = '$pageview' AND timestamp > now() - INTERVAL 30 DAY\nGROUP BY path ORDER BY views DESC";

export function DataPanel({ flash }: { flash: (m: string) => void }) {
  const { datasets } = useLedger();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [days, setDays] = useState('30');
  const [parsed, setParsed] = useState<ParsedData | null>(null);
  const [err, setErr] = useState('');
  const read = (t: string, fileName?: string) => {
    setText(t); setErr(''); setParsed(null);
    if (fileName && !name) setName(fileName.replace(/\.(csv|tsv|txt)$/i, ''));
    if (!t.trim()) return;
    try { setParsed(readPagesCsv(t)); } catch (e) { setErr((e as Error).message); }
  };
  const onFile = async (f: File | undefined) => { if (!f) return; if (f.size > 5_000_000) { setErr('That file is over 5 MB. Export fewer rows (top pages) and try again.'); return; } read(await f.text(), f.name); };
  const save = () => {
    if (!parsed) return;
    const d = Number(days);
    addDataset({ name: name.trim() || `Pages ${new Date().toLocaleDateString()}`, source: 'csv', mapping: parsed.mapping, rows: parsed.rows, skipped: parsed.skipped, days: Number.isFinite(d) && d > 0 ? Math.round(d) : undefined });
    setText(''); setParsed(null); setName(''); flash('Data imported. The backlog now weighs findings by traffic.');
  };
  const total = (rows: ParsedData['rows']) => rows.reduce((n, r) => n + r.sessions, 0);
  return (
    <div className="space-y-4">
      <Connectors flash={flash} />
      <section aria-labelledby="import-h" className="space-y-3 rounded-lg border border-border bg-card p-3">
        <h2 id="import-h" className="text-base font-semibold">Import page traffic (CSV)</h2>
        <p className="text-sm text-subtle-foreground">One row per page with a page column (page, path or URL) and a traffic column (sessions, visitors, users or views). A conversions column (conversions, key events, orders, sign-ups) is optional. The file is read in this browser and stays here.</p>
        <details className="text-xs text-subtle-foreground">
          <summary className="cursor-pointer font-medium">Where to get it</summary>
          <div className="mt-1.5 space-y-1.5">
            <p><strong>PostHog:</strong> a SQL insight like the one below, then export the table as CSV. Add a conversion count with your own event if you track one.</p>
            <pre className="overflow-x-auto rounded-md bg-card-2 p-2 text-xs">{POSTHOG_SQL}</pre>
            <p><strong>Google Analytics 4:</strong> Reports → Engagement → Pages and screens, then download the report as CSV. The comment lines at the top are skipped.</p>
            <p><strong>Anything else</strong> (Plausible, Matomo, a spreadsheet): any CSV with those columns.</p>
          </div>
        </details>
        <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <Field label="CSV file">{(id) => <input id={id} type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} className="block w-full text-xs" />}</Field>
          <Text label="Days the data covers" value={days} onChange={setDays} hint="For visitors per day" />
        </div>
        <Text label="…or paste CSV" value={text} onChange={(t) => read(t)} multiline placeholder={'path,sessions,conversions\n/pricing,12000,420\n/checkout,3100,610'} />
        {err && <p role="alert" className="rounded-md bg-danger-50 p-2 text-xs text-destructive-text border border-danger-200">{err}</p>}
        {parsed && (
          <div className="space-y-2 rounded-md bg-card-2 p-2 text-xs">
            <p>Read {parsed.rows.length.toLocaleString()} page{parsed.rows.length === 1 ? '' : 's'} with {total(parsed.rows).toLocaleString()} sessions in all ({parsed.mapping}){parsed.skipped ? `; ${parsed.skipped} row${parsed.skipped === 1 ? '' : 's'} skipped (totals, blanks or non-numbers)` : ''}.</p>
            <Top rows={parsed.rows} />
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"><Text label="Name" value={name} onChange={setName} placeholder="e.g. GA4 pages, November" /><Btn variant="primary" onClick={save}>Import</Btn></div>
          </div>
        )}
      </section>
      <section aria-labelledby="sets-h" className="space-y-2">
        <h2 id="sets-h" className="text-base font-semibold">Data in this project</h2>
        {!datasets.length ? <p className="text-sm text-subtle-foreground">None yet. Without data the backlog is ordered by priority alone.</p> : (
          <ul className="space-y-2">{datasets.map((d) => (
            <li key={d.id} className="rounded-lg border border-border bg-card p-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold">{d.name}</h3><p className="text-muted-foreground">{d.rows.length.toLocaleString()} pages · {total(d.rows).toLocaleString()} sessions{d.days ? ` over ${d.days} days` : ''} · imported {new Date(d.importedAt).toLocaleDateString()} · {d.mapping}</p></div><Btn size="xs" variant="ghost" onClick={() => { if (window.confirm(`Remove “${d.name}”?`)) removeDataset(d.id); }}>Remove</Btn></div>
              <Top rows={d.rows} />
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

function Top({ rows }: { rows: ParsedData['rows'] }) {
  const all = rows.reduce((n, r) => n + r.sessions, 0) || 1;
  return (
    <table className="mt-1 w-full text-left text-xs">
      <caption className="sr-only">Busiest pages</caption>
      <thead><tr className="text-muted-foreground"><th scope="col" className="font-medium">Page</th><th scope="col" className="text-right font-medium">Sessions</th><th scope="col" className="text-right font-medium">Share</th><th scope="col" className="text-right font-medium">Converted</th></tr></thead>
      <tbody>{rows.slice(0, 5).map((r) => <tr key={r.path} className="border-t border-border"><td className="max-w-[260px] truncate py-0.5">{r.path}</td><td className="text-right tabular-nums">{r.sessions.toLocaleString()}</td><td className="text-right tabular-nums">{((r.sessions / all) * 100).toFixed(1)}%</td><td className="text-right tabular-nums">{r.conversions != null && r.sessions ? `${((r.conversions / r.sessions) * 100).toFixed(2)}%` : '–'}</td></tr>)}</tbody>
    </table>
  );
}
