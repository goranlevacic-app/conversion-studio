// Learn → Rule accuracy: how often each audit rule is right, measured three ways.
//   Labelled precision: people marking findings correct or wrong (needs 20 per rule for a verdict).
//   Seeded recall: the benchmark injects known problems into clean pages and checks they're found.
//   axe-core agreement: the same pages checked by axe-core for the rules both tools cover.
import { useState } from 'react';
import { Btn, Text, cx } from '../ui';
import bench from '../../../bench/results.json';
import { ruleStats, kappa, reviewers, reviewer, setReviewer, readMissed, removeMissed, exportLabels, importLabels, useAccuracy, MIN_LABELS, BAR } from '../../accuracy/labels';
import { CATEGORIES } from '../../audit/engine';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function RuleAccuracy() {
  useAccuracy();
  const stats = ruleStats();
  const people = reviewers();
  const [name, setName] = useState(reviewer()), [msg, setMsg] = useState('');
  const missed = readMissed();
  const seeded = new Map((bench.rules as { rule: string; found: number; seeded: number; cleanFires: number; misses: string[] }[]).map((r) => [r.rule, r]));
  const axe = new Map((bench.axe as { rule: string; agreement: number; n: number; axeRules: string[] }[]).map((a) => [a.rule, a]));
  const all = [...new Set([...stats.map((s) => s.rule), ...seeded.keys()])];
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportLabels()], { type: 'application/json' })); a.download = `labels-${reviewer().replace(/\W+/g, '-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  return (
    <div className="mt-5 space-y-5 text-sm">
      <p className="max-w-3xl text-subtle-foreground">A rule counts as <strong>verified</strong> when people have labelled at least {MIN_LABELS} of its findings and at least {pct(BAR)} were correct. Below that bar its findings are marked experimental and left out of scores. Rules without enough labels show “not measured yet”: they still count, and their accuracy is simply unknown. Label findings in the Audit: open a finding and choose Correct, Wrong or Unsure.</p>
      <section aria-labelledby="ra-h" className="overflow-x-auto rounded-xl border border-border bg-card">
        <h3 id="ra-h" className="sr-only">Rules</h3>
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-card-2 text-xs text-subtle-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Rule</th><th scope="col" className="px-3 font-medium">Labelled precision</th><th scope="col" className="px-3 font-medium">Status</th><th scope="col" className="px-3 font-medium">Seeded problems found</th><th scope="col" className="px-3 font-medium">Agrees with axe-core</th></tr></thead>
          <tbody>{all.map((rule) => {
            const s = stats.find((x) => x.rule === rule), b = seeded.get(rule), a = axe.get(rule);
            return (
              <tr key={rule} className="border-t border-border">
                <th scope="row" className="px-3 py-1.5 font-medium"><code>{rule}</code>{s?.example && <span className="block max-w-[260px] truncate text-2xs font-normal text-muted-foreground">{s.example}</span>}</th>
                <td className="px-3 tabular-nums">{s?.n ? <>{s.correct}/{s.n} = {pct(s.precision!)} <span className="text-muted-foreground">(95%: {pct(s.interval![0])}–{pct(s.interval![1])})</span>{s.disputed ? <span className="text-muted-foreground"> · {s.disputed} disputed</span> : null}</> : <span className="text-muted-foreground">no labels</span>}</td>
                <td className="px-3"><span className={cx('rounded px-1.5 py-px text-2xs font-medium', s?.status === 'verified' ? 'bg-success-100 text-success-text' : s?.status === 'below' ? 'bg-warning-100 text-warning-text' : 'bg-muted text-subtle-foreground')}>{s?.status === 'verified' ? 'Verified' : s?.status === 'below' ? 'Below bar · not scored' : `Not measured yet${s?.n ? ` (${s.n}/${MIN_LABELS})` : ''}`}</span></td>
                <td className="px-3 tabular-nums">{b ? <span className={b.found < b.seeded ? 'text-warning-text' : ''} title={b.misses.length ? `Missed: ${b.misses.join(', ')}` : undefined}>{b.found}/{b.seeded}{b.cleanFires ? ` · fires on ${b.cleanFires} clean page${b.cleanFires === 1 ? '' : 's'}` : ''}</span> : <span className="text-muted-foreground">not seeded</span>}</td>
                <td className="px-3 tabular-nums">{a ? `${pct(a.agreement)} of ${a.n} pages` : <span className="text-muted-foreground">–</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </section>
      <p className="text-xs text-muted-foreground">Benchmark of {new Date(bench.generatedAt).toLocaleDateString()}: {bench.pages.length} clean pages and seeded copies, captured through the Reader extension at phone, tablet and desktop sizes (<code>npm run bench</code>; CI fails if a rule finds fewer seeded problems than <code>bench/baseline.json</code>). It shows that rules fire when they should; only people’s labels on real pages measure how often a finding is right.</p>
      <section aria-labelledby="rev-h" className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-border bg-card p-3">
          <h3 id="rev-h" className="text-base font-semibold">Reviewers</h3>
          <div className="flex items-end gap-2"><div className="flex-1"><Text label="Your name as a reviewer" value={name} onChange={setName} /></div><Btn onClick={() => { setReviewer(name); setMsg('Saved'); }}>Save</Btn></div>
          <p className="text-subtle-foreground">{people.length ? `Labels from ${people.join(', ')}.` : 'No labels yet.'} Two reviewers label the same pages independently; their agreement is measured before disagreements are settled together.</p>
          {people.length >= 2 && <ul className="space-y-0.5 text-sm">{people.flatMap((a, i) => people.slice(i + 1).map((b) => { const k = kappa(a, b); return <li key={a + b}>{a} and {b}: {k.n ? `${k.n} shared findings, ${pct(k.agree)} agree, Cohen’s κ ${k.kappa!.toFixed(2)}` : 'no findings labelled by both yet'}</li>; }))}</ul>}
          <div className="flex flex-wrap gap-2">
            <Btn size="xs" onClick={download}>Export my labels</Btn>
            <label className="inline-flex cursor-pointer items-center rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-hover">Import a reviewer’s labels<input type="file" accept="application/json,.json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setMsg(`Imported ${importLabels(await f.text())} labels`); } catch (err) { setMsg((err as Error).message); } e.target.value = ''; }} /></label>
          </div>
          {msg && <p role="status" className="text-subtle-foreground">{msg}</p>}
        </div>
        <div className="space-y-2 rounded-xl border border-border bg-card p-3">
          <h3 className="text-base font-semibold">Problems the audit missed ({missed.length})</h3>
          <p className="text-subtle-foreground">Recorded from the Audit (“Something the audit missed?”). They show where rules are missing; the seeded benchmark measures recall for the rules that exist.</p>
          {missed.length ? <ul className="space-y-1 text-sm">{missed.map((m) => <li key={m.id} className="flex items-start gap-2"><span className="min-w-0 flex-1"><strong>{CATEGORIES.find((c) => c.id === m.category)?.label ?? m.category}</strong>: {m.note} <span className="text-muted-foreground">· {m.url} · {m.reviewer}</span></span><button type="button" className="text-xs text-muted-foreground underline" onClick={() => removeMissed(m.id)}>Remove</button></li>)}</ul> : <p className="text-muted-foreground">None recorded.</p>}
        </div>
      </section>
    </div>
  );
}
