// One list of every test in a project, whatever ran it: A/B and before/after experiments (Decide),
// sessions with people (Paywall & Checkout → Test) and live results imported for paywall designs.
// The records stay where they are made; this only gathers them, so nothing is copied or converted.
import type { ExperimentRecord } from './store';
import { advise, evaluate } from './experiments';
import { checkHypothesis, studyDesigns, HYP_METRIC_LABEL, type Study } from '../paywall/testing';
import type { Paywall } from '../paywall/types';
import { inProject } from '../project/store';

export type TestKind = 'ab' | 'before-after' | 'people' | 'live';
export const TEST_KIND_LABEL: Record<TestKind, string> = { ab: 'A/B test', 'before-after': 'Before / after', people: 'With people', live: 'Live results' };
export const TEST_KIND_HINT: Record<TestKind, string> = {
  ab: 'Visitors split at random between versions at the same time; you enter visitors and conversions.',
  'before-after': 'A period before a change against a period after; weaker evidence than an A/B test.',
  people: 'Participants use a working prototype of each version with a task; time, completion, errors and ratings are recorded.',
  live: 'Real traffic numbers imported for paywall designs, compared with the tool’s estimates.',
};

export interface TestEntry {
  id: string;
  kind: TestKind;
  name: string;
  /** Planned, Running, Concluded, Collecting… */
  status: string;
  /** The hypothesis as one sentence, when there is one. */
  hypothesis?: string;
  /** Where it stands, in a line: the verdict or what is missing. */
  result: string;
  /** Made by the sample project. */
  sample?: boolean;
  /** Where its full record lives. */
  home: 'decide' | 'paywall-test';
  at: number;
}

/** The one hypothesis sentence used everywhere: If we … for … then … because … */
export function hypothesisSentence(h: { change: string; who?: string; then: string; because?: string }): string {
  return `If we ${h.change || '…'}${h.who ? ` for ${h.who}` : ''}, then ${h.then || 'the metric will change'}${h.because ? ` because ${h.because}` : ''}.`;
}

const VERDICT: Record<string, string> = { winner: 'A version won', loser: 'The change did worse', inconclusive: 'Inconclusive', underpowered: 'Not enough data yet', 'no-data': 'No results entered yet', invalid: 'Results can’t be read' };

function fromExperiment(e: ExperimentRecord): TestEntry {
  const a = advise(e.plan, e.design);
  const v = e.status === 'draft' ? null : evaluate(e.design, e.arms, e.plan.alpha, Number.isFinite(a.perVariant) ? a.perVariant : Infinity);
  return {
    id: `exp:${e.id}`, kind: e.design === 'ab' ? 'ab' : 'before-after', name: e.name,
    status: e.status === 'draft' ? 'Planned' : e.status === 'running' ? 'Running' : 'Concluded',
    hypothesis: e.hypothesis.change || e.hypothesis.metric ? hypothesisSentence({ change: e.hypothesis.change, who: e.hypothesis.audience, then: e.hypothesis.metric ? `${e.hypothesis.metric} will change` : '', because: e.hypothesis.expected }) : undefined,
    result: !v ? (Number.isFinite(a.perVariant) ? `Needs ${a.perVariant.toLocaleString()} visitors per version, about ${a.days} days` : 'Plan incomplete') : (VERDICT[e.outcome ?? v.verdict.status] ?? v.verdict.status) + (e.measured ? (e.measured.source === 'posthog-sample' ? ' (sample PostHog data)' : ' (from PostHog)') : ''),
    sample: e.seed, home: 'decide', at: Date.parse(e.createdAt) || 0,
  };
}

function fromStudy(s: Study, names: Map<string, string>): TestEntry {
  const r = checkHypothesis(s), n = s.sessions.length, designs = studyDesigns(s);
  const h = s.hypothesis;
  return {
    id: `study:${s.id}`, kind: 'people', name: s.name,
    status: n ? `${n} session${n === 1 ? '' : 's'}` : 'No sessions yet',
    hypothesis: h?.change.trim() ? hypothesisSentence({ change: h.change, who: `version ${h.arm}`, then: `${HYP_METRIC_LABEL[h.metric]} will be ${h.direction} than A`, because: h.reason }) : undefined,
    result: r ? r.text : `${designs.length} versions: ${designs.map((id) => names.get(id) ?? 'deleted design').join(' · ')}`,
    home: 'paywall-test', at: s.createdAt,
  };
}

/** Every test in the project, newest first. */
export function allTests(projectId: string, experiments: ExperimentRecord[], studies: Study[], paywalls: Paywall[]): TestEntry[] {
  const names = new Map(paywalls.map((p) => [p.id, p.name]));
  const mine = paywalls.filter((p) => inProject(p as { projectId?: string }, projectId));
  const live = mine.filter((p) => p.measured && p.measured.visitors > 0);
  const out: TestEntry[] = [
    ...experiments.filter((e) => inProject(e, projectId)).map(fromExperiment),
    ...studies.filter((s) => inProject(s, projectId)).map((s) => fromStudy(s, names)),
  ];
  if (live.length) out.push({
    id: 'live', kind: 'live', name: 'Live results for paywall designs', status: `${live.length} design${live.length === 1 ? '' : 's'} with data`,
    result: live.map((p) => `${p.name}: ${(p.measured!.conversions / p.measured!.visitors * 100).toFixed(1)}% ${p.measured!.metric.toLowerCase()} (${p.measured!.source})`).join(' · '),
    home: 'paywall-test', at: Math.max(...live.map((p) => p.measured!.updatedAt)),
  });
  return out.sort((a, b) => b.at - a.at);
}

const readJson = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
export const STUDIES_KEY = 'conversion-studio/studies/v1';
export const readStudies = (): Study[] => { const v = readJson<Study[]>(STUDIES_KEY, []); return Array.isArray(v) ? v : []; };
export const readPaywallList = (): Paywall[] => { const v = readJson<{ items?: Paywall[] }>('conversion-studio/paywalls/v1', {}); return Array.isArray(v.items) ? v.items : []; };
/** Asks Paywall & Checkout → Test to open its new-study form (read once when it opens). */
export const NEW_STUDY_FLAG = 'cs:new-study';
