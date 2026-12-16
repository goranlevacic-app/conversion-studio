// The flow's main path with real traffic: sessions per step (from imported page data) or an ordered
// funnel (PostHog), and the evidence-weighted friction on each step (its findings' priority).
import { normPath, reachOfUrls } from '../decisions/data';
import { priorityOf, fromFlowIssue, type Finding } from '../evidence/finding';
import type { Dataset } from '../decisions/store';
import type { Flow } from './model';
import type { FlowAnalysis } from './analyze';

export interface TrafficStep {
  nodeId: string; title: string; path: string | null;
  /** People at this step: funnel count (strict) or sessions on the page (not strict). */
  count: number | null;
  /** Share of the previous step's people who are here. */
  carried: number | null;
  friction: number;
  findings: Finding[];
}
export interface FlowTraffic { steps: TrafficStep[]; strict: boolean; source: string | null; biggestDrop: number | null; note: string }

export function flowTraffic(flow: Flow, a: FlowAnalysis, sets: Dataset[], pageFindings: (captureId: string) => Finding[] = () => []): FlowTraffic {
  const ids = a.path ?? (flow.start ? [flow.start] : []);
  const funnel = flow.funnel && flow.funnel.steps.length === ids.length && flow.funnel.steps.every((s, i) => s.nodeId === ids[i]) ? flow.funnel : null;
  const flowFindings = a.issues.map((i) => ({ nodes: i.nodes, f: fromFlowIssue(i, flow) }));
  const steps: TrafficStep[] = ids.map((id, i) => {
    const n = flow.nodes.find((x) => x.id === id)!;
    const path = n.url && /^https?:/.test(n.url) ? normPath(n.url) : null;
    const findings = [...flowFindings.filter((x) => x.nodes.includes(id)).map((x) => x.f), ...(n.captureId ? pageFindings(n.captureId) : [])];
    const count = funnel ? funnel.steps[i].count : path ? reachOfUrls([n.url!], sets)?.sessions ?? null : null;
    return { nodeId: id, title: n.title, path, count, carried: null, friction: Math.round(findings.reduce((s, f) => s + priorityOf(f).points, 0) * 10) / 10, findings };
  });
  for (let i = 1; i < steps.length; i++) { const p = steps[i - 1].count, c = steps[i].count; steps[i].carried = p && c !== null ? c / p : null; }
  let biggestDrop: number | null = null;
  if (funnel) { let worst = 1; steps.forEach((s, i) => { if (i && s.carried !== null && s.carried < worst) { worst = s.carried; biggestDrop = i; } }); }
  const note = funnel
    ? `Ordered funnel from PostHog, last ${funnel.days} days: each step counts people who viewed every step before it, in order, within a day.`
    : sets.length ? 'Sessions per page from your imported data. This is not a funnel: people can reach a step without the one before, so the ratios show reach, not drop-off.'
    : 'No traffic data yet. Import page traffic in Decisions → Data, or get an ordered funnel from PostHog.';
  return { steps, strict: !!funnel, source: funnel ? (funnel.sample ? 'PostHog sample data (made up)' : 'PostHog') : sets.length ? sets.map((s) => s.name).join(', ') : null, biggestDrop, note };
}
