// Evidence for and against a decision, from what the project knows now. Nothing here is generated:
// each line points at a finding, a dataset, an experiment, a monitor run or another decision.
import { CONFIDENCE, SEVERITY_LABEL, priorityOf, type Finding } from '../evidence/finding';
import { reachOfUrls, normPath } from './data';
import { evaluate, advise } from './experiments';
import { compareRuns, regressions, type Monitor } from '../monitor/model';
import type { DecisionRecord, ExperimentRecord, Dataset } from './store';

export interface Point { side: 'for' | 'against' | 'open'; text: string; weight: number }
export interface Context { current: Finding[]; sources: Set<string>; experiments: ExperimentRecord[]; datasets: Dataset[]; monitors: Monitor[]; decisions: DecisionRecord[]; now?: number }

const DAY = 86400_000;
const shippedAt = (d: DecisionRecord) => [...d.history].reverse().find((h) => h.status === 'shipped')?.at ?? null;

export function weigh(d: DecisionRecord, c: Context): Point[] {
  const out: Point[] = [];
  const now = c.now ?? Date.now();
  const byKey = new Map(c.current.map((f) => [f.key, f]));
  if (!d.findings.length) out.push({ side: 'open', weight: 5, text: 'Not linked to any finding: the reason for it is only what’s written in “Why”.' });
  for (const f of d.findings) {
    const now = byKey.get(f.key);
    if (now) out.push({ side: 'for', weight: priorityOf(now).points, text: `Still detected: ${now.title} (${SEVERITY_LABEL[now.severity].toLowerCase()}, ${CONFIDENCE[now.evidence].label.toLowerCase()}), priority ${priorityOf(now).points}.` });
    else if (c.sources.has(f.source.refId)) out.push({ side: 'against', weight: 8, text: `No longer detected on ${f.source.label}: “${f.title}”. The problem may already be fixed; capture the page again to be sure.` });
    else out.push({ side: 'open', weight: 3, text: `“${f.title}” came from ${f.source.label}, which is no longer in the project, so it can’t be re-checked.` });
  }
  if (d.findings.length && d.findings.every((f) => CONFIDENCE[f.evidence].factor < 0.7)) out.push({ side: 'against', weight: 6, text: `Based only on ${[...new Set(d.findings.map((f) => CONFIDENCE[f.evidence].label.toLowerCase()))].join(' and ')} findings, not on measurement or a standard.` });

  const urls = [...new Set(d.findings.flatMap((f) => f.urls ?? []))];
  if (urls.length) {
    const reach = reachOfUrls(urls, c.datasets);
    if (!c.datasets.length) out.push({ side: 'open', weight: 2, text: 'No traffic data in the project, so how many people it affects is unknown.' });
    else if (!reach) out.push({ side: 'open', weight: 3, text: `No traffic data for ${urls.map((u) => normPath(u)).slice(0, 2).join(', ')}.` });
    else if (reach.share < 0.02) out.push({ side: 'against', weight: 5, text: `Few people see it: ${reach.path} had ${reach.sessions.toLocaleString('en')} sessions, ${(reach.share * 100).toFixed(1)}% of “${reach.dataset}”.` });
    else out.push({ side: 'for', weight: 4 + reach.share * 20, text: `${reach.path} had ${reach.sessions.toLocaleString('en')} sessions, ${(reach.share * 100).toFixed(1)}% of “${reach.dataset}”${reach.rate !== undefined ? `, ${(reach.rate * 100).toFixed(2)}% converted` : ''}.` });
  }

  const ex = c.experiments.find((e) => e.id === d.experimentId) ?? c.experiments.find((e) => e.decisionId === d.id);
  if (ex) {
    const plan = advise(ex.plan, ex.design);
    const r = evaluate(ex.design, ex.arms, ex.plan.alpha, Number.isFinite(plan.perVariant) ? plan.perVariant : Infinity);
    const s = r.verdict.status;
    const side: Point['side'] = ex.design === 'ab' && s === 'winner' ? 'for' : s === 'loser' || s === 'srm' ? 'against' : 'open';
    out.push({ side, weight: side === 'open' ? 4 : 12, text: `Experiment “${ex.name}”: ${r.verdict.message}` });
  } else if (d.status === 'shipped') {
    const at = shippedAt(d);
    const days = at ? Math.floor((now - Date.parse(at)) / DAY) : null;
    out.push({ side: 'open', weight: 4, text: `Shipped${days !== null ? ` ${days} day${days === 1 ? '' : 's'} ago` : ''} with no experiment, so its effect hasn’t been measured.` });
  }

  const at = shippedAt(d);
  if (at && urls.length) {
    const paths = new Set(urls.map(normPath));
    for (const m of c.monitors.filter((x) => paths.has(normPath(x.url)))) {
      const ok = m.runs.filter((r) => !r.error);
      for (let i = 1; i < ok.length; i++) {
        if (ok[i].at < at) continue;
        const bad = regressions(compareRuns(ok[i - 1], ok[i]));
        if (bad.length) { out.push({ side: 'against', weight: 9, text: `After it shipped, the monitor of ${m.title} saw: ${bad.slice(0, 2).map((b) => b.text).join('; ')} (${ok[i].at.slice(0, 10)}).` }); break; }
      }
    }
  }

  const keys = new Set(d.findings.map((f) => f.key));
  for (const o of c.decisions) {
    if (o.id === d.id || o.status === 'dropped' || !o.findings.some((f) => keys.has(f.key))) continue;
    out.push({ side: 'open', weight: 5, text: `Another decision addresses the same finding: “${o.title}” (${o.status}). Check they don’t conflict.` });
  }
  return out.sort((a, b) => b.weight - a.weight);
}
