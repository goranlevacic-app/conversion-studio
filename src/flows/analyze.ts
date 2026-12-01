// Flow analysis: the route from start to goal, what each step asks of people, problems in the flow
// as a whole, and an optimised route.
// Effort is a Keystroke-Level Model estimate (Card, Moran & Newell 1980; operator times from their
// published averages). Decision complexity uses Hick–Hyman (time grows with log2 of the choices).
// Both are labelled estimates: they model a practised user, not measured times.
import type { PageFacts, FactInput } from '../live/facts';
import { ROLE_LABEL } from '../live/flow';
import type { Flow, FlowNode } from './model';

export const KLM = { K: 0.28, P: 1.1, B: 0.2, H: 0.4, M: 1.35, S: 1.0 } as const;
export const HICK_B = 0.2; // seconds per bit, a commonly used illustrative value
const CHARS: [RegExp, number][] = [[/card|cc-?num/i, 16], [/cvc|cvv|security code/i, 3], [/expir|mm ?\/ ?yy/i, 4], [/email/i, 22], [/password/i, 12], [/phone|tel/i, 11], [/zip|postal|postcode/i, 5], [/address|street/i, 24], [/city|town/i, 10], [/name/i, 14], [/coupon|promo|code/i, 8]];
const charsFor = (i: FactInput) => CHARS.find(([re]) => re.test(`${i.type} ${i.label}`))?.[1] ?? 12;

export interface StepMetric {
  node: string; title: string; role: FlowNode['role'];
  choices: number; hick: number; fields: number; requiredFields: number; chars: number;
  scroll: boolean; seconds: number; ops: string; onward: string | null;
}
export type FlowSeverity = 'critical' | 'major' | 'minor' | 'info';
export interface FlowIssue { id: string; severity: FlowSeverity; title: string; problem: string; recommendation: string; nodes: string[]; basis: 'research' | 'convention' | 'heuristic'; source?: string; measured: boolean }
export interface OptimisedStep extends StepMetric { change?: string }
export interface FlowAnalysis {
  path: string[] | null; reachable: string[]; unreachable: string[]; deadEnds: string[]; passThrough: string[];
  steps: StepMetric[]; totals: { steps: number; seconds: number; fields: number; chars: number; decisions: number };
  issues: FlowIssue[];
  optimised: { steps: OptimisedStep[]; totals: FlowAnalysis['totals']; changes: string[] };
  paywall: { index: number; of: number; valueBefore: boolean; accountFirst: boolean; afterPlan: number } | null;
}

/** Shortest route (fewest steps) from start to goal, following forward connections only. */
export function shortestPath(flow: Flow, from: string, to: string): string[] | null {
  const prev = new Map<string, string | null>([[from, null]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    if (cur === to) { const p: string[] = []; for (let x: string | null = to; x !== null; x = prev.get(x) ?? null) p.unshift(x); return p; }
    for (const e of flow.edges) if (e.from === cur && !prev.has(e.to)) { prev.set(e.to, cur); q.push(e.to); }
  }
  return null;
}
const reach = (flow: Flow, from: string) => { const s = new Set([from]); const q = [from]; while (q.length) { const c = q.shift()!; for (const e of flow.edges) if (e.from === c && !s.has(e.to)) { s.add(e.to); q.push(e.to); } } return s; };

/** What one step asks of a person: choices to scan, fields to fill, whether the way on is below the first screen. */
export function stepMetric(n: FlowNode, f: PageFacts | undefined, fold: number, onward: { label: string } | null): StepMetric {
  const first = (y?: number) => y === undefined || y < fold;
  const choices = f ? Math.max(1, f.structure?.interactive ?? f.buttons.filter((b) => first(b.y)).length + f.inputs.filter((i) => first(i.box?.y)).length + f.checkboxes.filter((c) => first(c.box?.y)).length) : 1;
  const fields = f?.inputs.length ?? 0, required = f?.inputs.filter((i) => i.required).length ?? 0;
  const chars = (f?.inputs ?? []).filter((i) => i.required || fields <= 3).reduce((s, i) => s + charsFor(i), 0);
  // The way on: the button whose label matches the connection, else the main filled button.
  const btn = f && onward ? f.buttons.find((b) => b.label && onward.label && b.label.toLowerCase() === onward.label.toLowerCase()) ?? f.buttons.find((b) => b.filled) : undefined;
  const scroll = !!btn && btn.y !== undefined && btn.y + (btn.h ?? 0) > fold;
  const filled = (f?.inputs ?? []).filter((i) => i.required || fields <= 3).length;
  // Per step: think (M), point and click the way on (P B); per field: point, click, home on keys (P B H), type (K × chars), think once per field (M).
  const seconds = KLM.M + KLM.P + KLM.B + filled * (KLM.P + KLM.B + KLM.H + KLM.M) + chars * KLM.K + (scroll ? KLM.S : 0);
  const ops = [`M P B`, filled ? `${filled}× field (P B H M + typing ${chars} chars)` : '', scroll ? 'scroll' : ''].filter(Boolean).join(' + ');
  return { node: n.id, title: n.title, role: n.role, choices, hick: Math.round(HICK_B * Math.log2(choices + 1) * 100) / 100, fields, requiredFields: required, chars, scroll, seconds: Math.round(seconds * 10) / 10, ops, onward: onward?.label ?? null };
}

const total = (s: StepMetric[]) => ({ steps: s.length, seconds: Math.round(s.reduce((a, x) => a + x.seconds, 0) * 10) / 10, fields: s.reduce((a, x) => a + x.fields, 0), chars: s.reduce((a, x) => a + x.chars, 0), decisions: Math.round(s.reduce((a, x) => a + x.hick, 0) * 100) / 100 });

export function analyzeFlow(flow: Flow, facts: Map<string, { facts: PageFacts; fold: number }>): FlowAnalysis {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const name = (id: string) => byId.get(id)?.title ?? id;
  const r = reach(flow, flow.start);
  const reachable = flow.nodes.filter((n) => r.has(n.id)).map((n) => n.id);
  const unreachable = flow.nodes.filter((n) => !r.has(n.id)).map((n) => n.id);
  const path = flow.goal && flow.goal !== flow.start ? shortestPath(flow, flow.start, flow.goal) : flow.goal ? [flow.start] : null;
  const out = (id: string) => flow.edges.filter((e) => e.from === id);
  const isEnd = (n: FlowNode) => n.role === 'confirmation' || n.id === flow.goal;
  const deadEnds = reachable.filter((id) => !out(id).length && !isEnd(byId.get(id)!));
  const metric = (id: string, i: number, p: string[]) => { const nx = p[i + 1]; const e = nx ? flow.edges.find((x) => x.from === id && x.to === nx) : null; const f = facts.get(id); return stepMetric(byId.get(id)!, f?.facts, f?.fold ?? 900, e ? { label: e.label } : null); };
  const steps = (path ?? []).map((id, i) => metric(id, i, path!));
  const issues: FlowIssue[] = [];
  const add = (x: FlowIssue) => issues.push(x);

  if (flow.goal && !path) add({ id: 'fl-nopath', severity: 'critical', title: `No way from “${name(flow.start)}” to “${name(flow.goal)}”`, problem: 'Following the connections from the start never reaches the goal.', recommendation: 'Link the steps in between, or check that the right start and goal are chosen.', nodes: [flow.start, flow.goal], basis: 'heuristic', measured: true });
  for (const id of deadEnds) add({ id: `fl-dead-${id}`, severity: 'major', title: `Dead end: “${name(id)}”`, problem: flow.source === 'figma' ? 'This screen has no prototype connection onwards (and is not a confirmation).' : 'No link from this page leads to another page in the flow.', recommendation: flow.source === 'figma' ? 'Connect its main button to the next screen, or add a way back.' : 'Give the page a clear next step (or a way back to the plans).', nodes: [id], basis: 'convention', measured: true });
  if (unreachable.length && flow.source === 'figma') add({ id: 'fl-orphans', severity: 'minor', title: `${unreachable.length} screen${unreachable.length === 1 ? '' : 's'} can’t be reached from the start`, problem: `${unreachable.map(name).slice(0, 4).join(', ')} ${unreachable.length === 1 ? 'has' : 'have'} no connection leading to ${unreachable.length === 1 ? 'it' : 'them'} from the starting screen.`, recommendation: 'Connect them, or remove them from the flow if they are alternatives.', nodes: unreachable, basis: 'heuristic', measured: true });
  // Pass-through: an inner step with one way on, nothing to fill and little to read.
  const passThrough = (path ?? []).slice(1, -1).filter((id) => {
    const f = facts.get(id)?.facts; if (!f) return false;
    const words = f.texts.reduce((s, t) => s + t.t.split(/\s+/).length, 0);
    return out(id).length <= 1 && !f.inputs.length && !f.cards.length && words < 40;
  });
  for (const id of passThrough) add({ id: `fl-pass-${id}`, severity: 'minor', title: `“${name(id)}” is a pass-through step`, problem: 'One way on, nothing to choose or fill in, and little to read: it adds a click and a page load without helping the decision.', recommendation: 'Merge it into the step before or after, or skip it.', nodes: [id], basis: 'heuristic', measured: false });
  if (path && path.length > 6) add({ id: 'fl-long', severity: 'minor', title: `${path.length - 1} steps to the goal`, problem: 'Every extra step is a point where people drop off.', recommendation: 'Look for steps to merge or defer (see the optimised flow).', nodes: path, basis: 'convention', measured: true });
  const fields = steps.reduce((s, x) => s + x.fields, 0);
  if (fields > 12) add({ id: 'fl-fields', severity: 'minor', title: `${fields} form fields on the way`, problem: 'Long forms are a leading reason for abandoning checkouts; most checkouts can manage with far fewer fields.', recommendation: 'Remove or defer optional fields, combine name fields, use autofill and address lookup.', nodes: steps.filter((s) => s.fields).map((s) => s.node), basis: 'research', source: 'Baymard Institute, checkout usability: form field count', measured: true });
  const heavy = steps.filter((s) => s.choices > 25 && s.role !== 'other');
  for (const s of heavy) add({ id: `fl-choices-${s.node}`, severity: 'info', title: `${s.choices} things to click in the first screen of “${s.title}”`, problem: 'More options take longer to scan before deciding (Hick–Hyman law).', recommendation: 'On decision steps, cut secondary links and keep one clear next action.', nodes: [s.node], basis: 'research', source: 'Hick–Hyman law', measured: true });
  // Missing states (designs show only what is drawn).
  if (flow.source === 'figma') {
    const all = flow.nodes.map((n) => `${n.title} ${(facts.get(n.id)?.facts.texts ?? []).map((t) => t.t).join(' ')}`.toLowerCase()).join(' | ');
    const hasForm = flow.nodes.some((n) => (facts.get(n.id)?.facts.inputs.length ?? 0) > 0);
    if (hasForm && !/error|invalid|try again|declined|went wrong|required field/.test(all)) add({ id: 'fl-state-error', severity: 'minor', title: 'No error state designed', problem: 'The flow has form fields but no screen shows what happens when something is wrong (invalid entry, declined payment).', recommendation: 'Design error and recovery states for each form step.', nodes: [], basis: 'convention', measured: false });
    if (flow.nodes.some((n) => n.role === 'payment') && !flow.nodes.some((n) => n.role === 'confirmation')) add({ id: 'fl-state-success', severity: 'minor', title: 'No confirmation screen', problem: 'After paying, people need to see that it worked and what happens next.', recommendation: 'Add a confirmation screen (what they bought, when they are charged, where to manage it).', nodes: [], basis: 'convention', measured: false });
    if (flow.nodes.some((n) => n.role === 'payment') && !/loading|processing|please wait|spinner/.test(all)) add({ id: 'fl-state-loading', severity: 'info', title: 'No processing state for payment', problem: 'Payments take seconds; without feedback people click again or leave.', recommendation: 'Show a processing state on the pay button or screen.', nodes: [], basis: 'convention', measured: false });
  }
  // Paywall in context.
  let paywall: FlowAnalysis['paywall'] = null;
  if (path) {
    const pi = path.findIndex((id) => byId.get(id)!.role === 'plans');
    const ai = path.findIndex((id) => (facts.get(id)?.facts.inputs ?? []).some((i) => i.type === 'password' || /password/i.test(i.label)));
    if (pi >= 0) {
      const before = path.slice(0, pi);
      const valueBefore = before.some((id) => (facts.get(id)?.facts.texts ?? []).filter((t) => t.t.length > 40).length >= 2) || (facts.get(path[pi])?.facts.texts ?? []).filter((t) => t.t.length > 40 && (t.y ?? 0) < (facts.get(path[pi])?.fold ?? 900)).length > 0;
      paywall = { index: pi + 1, of: path.length, valueBefore, accountFirst: ai >= 0 && ai < pi, afterPlan: path.length - 1 - pi };
      if (ai >= 0 && ai < pi) add({ id: 'fl-account-first', severity: 'major', title: 'Account required before prices are shown', problem: `People must create an account (“${name(path[ai])}”) before they can see what it costs.`, recommendation: 'Show plans and prices first; ask for an account at checkout or after purchase.', nodes: [path[ai], path[pi]], basis: 'research', source: 'Baymard Institute: forced account creation', measured: true });
      if (!valueBefore) add({ id: 'fl-value', severity: 'minor', title: 'The paywall comes before any explanation of value', problem: 'Neither the plans screen’s first view nor the steps before it explain what people get.', recommendation: 'Lead with the outcome and 2–3 benefits before or above the plans.', nodes: [path[pi]], basis: 'research', source: 'Value framing before price', measured: false });
      if (path.length - 1 - pi > 3) add({ id: 'fl-after-plan', severity: 'minor', title: `${path.length - 1 - pi} steps between choosing a plan and the goal`, problem: 'After the decision is made, each extra step risks losing a committed buyer.', recommendation: 'Combine details and payment; offer wallet payments that skip forms.', nodes: path.slice(pi), basis: 'convention', measured: true });
    }
  }

  // Optimised route: skip pass-through steps, defer optional fields.
  const changes: string[] = [];
  const optSteps: OptimisedStep[] = [];
  for (const s of steps) {
    if (passThrough.includes(s.node)) { changes.push(`Skip “${s.title}” (pass-through)`); continue; }
    const f = facts.get(s.node)?.facts;
    const optional = (f?.inputs ?? []).filter((i) => !i.required).length;
    if (optional && s.fields > 3) {
      const keep = (f?.inputs ?? []).filter((i) => i.required);
      const chars = keep.reduce((a, i) => a + charsFor(i), 0);
      const sec = KLM.M + KLM.P + KLM.B + keep.length * (KLM.P + KLM.B + KLM.H + KLM.M) + chars * KLM.K + (s.scroll ? KLM.S : 0);
      changes.push(`“${s.title}”: defer ${optional} optional field${optional === 1 ? '' : 's'}`);
      optSteps.push({ ...s, fields: keep.length, chars, seconds: Math.round(sec * 10) / 10, change: `${optional} optional field${optional === 1 ? '' : 's'} deferred` });
    } else optSteps.push(s);
  }
  if (paywall?.accountFirst) changes.push('Move account creation after the plans (order change, same steps)');
  return { path, reachable, unreachable, deadEnds, passThrough, steps, totals: total(steps), issues, optimised: { steps: optSteps, totals: total(optSteps), changes }, paywall };
}

export const roleLabel = (r: FlowNode['role']) => ROLE_LABEL[r];
