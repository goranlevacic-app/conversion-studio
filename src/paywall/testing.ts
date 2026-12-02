// Paywall testing: moderated / unmoderated behaviour sessions on 2–4 design versions, and
// real-traffic results imported from analytics or payment exports. Everything here works on
// data the user actually collected; nothing is simulated.
import { wilson, medianCI, mannWhitney, fisherExact, median, type CI } from '../behavior/bstats';

/** Version letter: 'A' is the control; up to 'D' for multivariate studies. */
export type Arm = string;
export const ARM_LETTERS = ['A', 'B', 'C', 'D'] as const;
export type Outcome = 'completed' | 'declined' | 'gave-up';

export interface StudySession {
  id: string;
  arm: Arm;
  designId: string;
  designName: string;
  startedAt: number;
  durationMs: number; // task start → end, hidden-tab time excluded
  outcome: Outcome;
  plan?: string; // plan chosen at completion
  errors: number; // validation errors shown
  steps: number; // checkout steps passed
  events: { t: number; e: string }[];
  /** Clicks / taps inside the prototype, in unscaled prototype pixels. */
  taps?: Tap[];
  ease?: number; // Single Ease Question, 1–7
  confidence?: number; // "confident I chose the right plan", 1–7
  device: 'desktop' | 'mobile';
}

export interface Tap { x: number; y: number; stage: 'paywall' | 'checkout' | 'success' | 'declined'; step: number; target: string; t: number }

export type HypMetric = 'completion' | 'time' | 'ease' | 'confidence' | 'errors';
export const HYP_METRIC_LABEL: Record<HypMetric, string> = { completion: 'completion rate', time: 'time to complete', ease: 'ease rating', confidence: 'confidence rating', errors: 'errors per session' };
/** "If we <change> in version <arm>, then <metric> will be <direction> than A, because <reason>." */
export interface Hypothesis { change: string; arm: Arm; metric: HypMetric; direction: 'higher' | 'lower'; reason: string }

export interface Study {
  projectId?: string;
  id: string;
  name: string;
  /** Legacy two-version fields; `designIds` wins when present. */
  aId: string;
  bId: string;
  designIds?: string[];
  task: string;
  hypothesis?: Hypothesis;
  createdAt: number;
  sessions: StudySession[];
}

/** Design ids in version order (A, B, C, D). */
export const studyDesigns = (s: Study): string[] => (s.designIds?.length ? s.designIds : [s.aId, s.bId]);
export const studyArms = (s: Study): Arm[] => studyDesigns(s).map((_, i) => ARM_LETTERS[i]);

/** Balanced assignment: an arm with the fewest sessions, ties broken at random. */
export function nextArm(s: Study, rnd = Math.random): Arm {
  const arms = studyArms(s);
  const n = arms.map((a) => s.sessions.filter((x) => x.arm === a).length);
  const min = Math.min(...n);
  const tied = arms.filter((_, i) => n[i] === min);
  return tied[Math.min(tied.length - 1, Math.floor(rnd() * tied.length))];
}

export interface ArmSummary {
  arm: Arm; n: number; completed: number; completion: CI; declined: number; gaveUp: number;
  time: CI; errorsMean: number; ease: number; confidence: number; plans: Record<string, number>;
}

export function summarizeArm(s: Study, arm: Arm): ArmSummary {
  const list = s.sessions.filter((x) => x.arm === arm);
  const done = list.filter((x) => x.outcome === 'completed');
  const plans: Record<string, number> = {};
  for (const d of done) if (d.plan) plans[d.plan] = (plans[d.plan] ?? 0) + 1;
  const eases = list.map((x) => x.ease).filter((x): x is number => typeof x === 'number');
  const confs = list.map((x) => x.confidence).filter((x): x is number => typeof x === 'number');
  return {
    arm, n: list.length, completed: done.length, completion: wilson(done.length, list.length),
    declined: list.filter((x) => x.outcome === 'declined').length, gaveUp: list.filter((x) => x.outcome === 'gave-up').length,
    time: medianCI(done.map((x) => x.durationMs)),
    errorsMean: list.length ? list.reduce((t, x) => t + x.errors, 0) / list.length : NaN,
    ease: eases.length ? median(eases) : NaN, confidence: confs.length ? median(confs) : NaN, plans,
  };
}

export interface StudyVerdict { lines: string[]; pCompletion: number; pTime: number; pEase: number; enough: boolean }

const pick = (s: Study, arm: Arm, f: (x: StudySession) => number | undefined, onlyDone = false) =>
  s.sessions.filter((x) => x.arm === arm && (!onlyDone || x.outcome === 'completed')).map(f).filter((v): v is number => typeof v === 'number' && isFinite(v));

/** Plain-language reading of the study. Never declares a winner on speed alone.
 *  With more than two versions each one is compared with A, Bonferroni-corrected. */
export function readStudy(s: Study): StudyVerdict {
  const arms = studyArms(s);
  const S = arms.map((a) => summarizeArm(s, a));
  const lines: string[] = [];
  const enough = S.every((x) => x.n >= 5);
  const k = arms.length - 1; // comparisons against A
  const adj = (p: number) => (isFinite(p) ? Math.min(1, p * k) : p);
  const sig = (p: number) => isFinite(p) && p < 0.05;
  if (!enough) {
    lines.push(`Too few sessions to compare yet (${S.map((x) => `${x.arm}: ${x.n}`).join(', ')}). Aim for at least 5 per version to spot big usability problems, and many more before reading differences in rates.`);
    return { lines, pCompletion: NaN, pTime: NaN, pEase: NaN, enough };
  }
  const A = S[0];
  let pCompletion = NaN, pTime = NaN, pEase = NaN;
  const note = k > 1 ? ' (corrected for comparing several versions)' : '';
  for (const B of S.slice(1)) {
    const pc = adj(fisherExact(A.completed, A.n - A.completed, B.completed, B.n - B.completed));
    const tA = pick(s, 'A', (x) => x.durationMs, true), tB = pick(s, B.arm, (x) => x.durationMs, true);
    const pt = tA.length >= 3 && tB.length >= 3 ? adj(mannWhitney(tA, tB).p) : NaN;
    const eA = pick(s, 'A', (x) => x.ease), eB = pick(s, B.arm, (x) => x.ease);
    const pe = eA.length >= 3 && eB.length >= 3 ? adj(mannWhitney(eA, eB).p) : NaN;
    if (B === S[1]) { pCompletion = pc; pTime = pt; pEase = pe; }
    const pre = k > 1 ? `${B.arm} vs A: ` : '';
    const diff = (A.completion.est - B.completion.est) * 100;
    lines.push(sig(pc)
      ? `${pre}Completion differs: ${Math.abs(diff).toFixed(0)} points higher for ${diff > 0 ? 'A' : B.arm} (Fisher exact p = ${pc.toFixed(3)}${note}).`
      : `${pre}No clear difference in completion (A ${Math.round(A.completion.est * 100)}%, ${B.arm} ${Math.round(B.completion.est * 100)}%, p = ${isFinite(pc) ? pc.toFixed(2) : 'n/a'}).`);
    if (isFinite(pe)) lines.push(sig(pe) ? `${pre}People rated ${A.ease > B.ease ? 'A' : B.arm} easier (median ${Math.max(A.ease, B.ease)} vs ${Math.min(A.ease, B.ease)} of 7, p = ${pe.toFixed(3)}).` : `${pre}Ease ratings are similar (median A ${A.ease}, ${B.arm} ${B.ease} of 7).`);
    if (isFinite(pt)) lines.push(sig(pt) ? `${pre}Completed sessions were faster on ${A.time.est < B.time.est ? 'A' : B.arm} (Mann–Whitney p = ${pt.toFixed(3)}). Faster isn’t better on its own: check completion, plan choice and confidence too.` : `${pre}Time to complete is similar.`);
    const top = (x: ArmSummary) => Object.entries(x.plans).sort((p, q) => q[1] - p[1])[0];
    const tA2 = top(A), tB2 = top(B);
    if (tA2 && tB2 && tA2[0] !== tB2[0]) lines.push(`${pre}Most chosen plan differs: “${tA2[0]}” on A, “${tB2[0]}” on ${B.arm}. Check that each version leads people to the plan that actually fits them.`);
  }
  lines.push('This is a small usability study. It shows how people handle each version, not how many real visitors would buy. Confirm important changes with a live A/B test.');
  return { lines, pCompletion, pTime, pEase, enough };
}

// ---------------------------------------------------------------- hypotheses

export type HypResult = { status: 'supported' | 'contradicted' | 'inconclusive' | 'not-enough'; text: string };

/** Checks a pre-registered hypothesis against the sessions, using the same tests as readStudy. */
export function checkHypothesis(s: Study): HypResult | null {
  const h = s.hypothesis; if (!h || !h.change.trim()) return null;
  const arms = studyArms(s); if (!arms.includes(h.arm) || h.arm === 'A') return null;
  const k = arms.length - 1;
  const A = summarizeArm(s, 'A'), B = summarizeArm(s, h.arm);
  if (A.n < 5 || B.n < 5) return { status: 'not-enough', text: `Needs at least 5 sessions on A and ${h.arm} (now ${A.n} and ${B.n}).` };
  let p = NaN, a = NaN, b = NaN;
  if (h.metric === 'completion') { p = fisherExact(A.completed, A.n - A.completed, B.completed, B.n - B.completed); a = A.completion.est; b = B.completion.est; }
  else {
    const f = (x: StudySession) => (h.metric === 'time' ? (x.outcome === 'completed' ? x.durationMs : undefined) : h.metric === 'ease' ? x.ease : h.metric === 'confidence' ? x.confidence : x.errors);
    const xa = pick(s, 'A', f), xb = pick(s, h.arm, f);
    if (xa.length < 3 || xb.length < 3) return { status: 'not-enough', text: `Needs at least 3 measured sessions per version for ${HYP_METRIC_LABEL[h.metric]}.` };
    p = mannWhitney(xa, xb).p; a = median(xa); b = median(xb);
  }
  p = Math.min(1, p * k);
  const fmt = (v: number) => (h.metric === 'completion' ? `${Math.round(v * 100)}%` : h.metric === 'time' ? `${(v / 1000).toFixed(1)} s` : String(+v.toFixed(2)));
  const went = b > a ? 'higher' : b < a ? 'lower' : 'equal';
  const obs = `${HYP_METRIC_LABEL[h.metric]}: A ${fmt(a)}, ${h.arm} ${fmt(b)} (p = ${p.toFixed(3)}${k > 1 ? ', corrected' : ''})`;
  if (!(p < 0.05)) return { status: 'inconclusive', text: `No clear difference yet in ${obs}. Not supported so far; that is not proof the change does nothing.` };
  return went === h.direction
    ? { status: 'supported', text: `Supported in this study: ${obs}. Confirm with live traffic before rolling out.` }
    : { status: 'contradicted', text: `Contradicted: it went the other way. ${obs}.` };
}

// ---------------------------------------------------------------- journeys & abandonment

const STEP_NAME: Record<string, string> = { account: 'Account', contact: 'Contact', shipping: 'Shipping', billing: 'Billing', payment: 'Payment', review: 'Review' };

/** Funnel per version built from recorded events: saw → chose → each checkout step → completed. */
export function studyFunnel(s: Study, arm: Arm): { label: string; n: number }[] {
  const list = s.sessions.filter((x) => x.arm === arm);
  const order: string[] = [];
  for (const x of list) for (const e of x.events) if (e.e.startsWith('step:')) { const k = e.e.slice(5); if (!order.includes(k)) order.push(k); }
  const has = (x: StudySession, pred: (e: string) => boolean) => x.events.some((e) => pred(e.e));
  const rows = [
    { label: 'Saw the paywall', n: list.length },
    { label: 'Pressed a plan’s button', n: list.filter((x) => has(x, (e) => e.startsWith('cta:') || e.startsWith('complete:'))).length },
    ...order.map((k) => ({ label: `Finished ${STEP_NAME[k] ?? k}`, n: list.filter((x) => has(x, (e) => e === `step:${k}`)).length })),
    { label: 'Completed', n: list.filter((x) => x.outcome === 'completed').length },
  ];
  return rows;
}

/** Where sessions that didn't complete ended, from the last recorded event. */
export function whereStopped(s: Study, arm: Arm): { label: string; n: number }[] {
  const out = new Map<string, number>();
  for (const x of s.sessions.filter((y) => y.arm === arm && y.outcome !== 'completed')) {
    const last = [...x.events].reverse().find((e) => !e.e.startsWith('period:') && !e.e.startsWith('pay:'))?.e ?? '';
    const label = x.outcome === 'declined' ? 'Dismissed the paywall'
      : !last ? 'On the paywall, without choosing'
      : last.startsWith('select:') ? 'After picking a plan, before pressing its button'
      : last.startsWith('cta:') ? 'At the first checkout step'
      : last.startsWith('error:') ? `After an error at ${STEP_NAME[last.slice(6)] ?? last.slice(6)}`
      : last.startsWith('step:') ? `After finishing ${STEP_NAME[last.slice(5)] ?? last.slice(5)}`
      : 'Elsewhere';
    out.set(label, (out.get(label) ?? 0) + 1);
  }
  return [...out.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}

/** Most common paths, with repeats collapsed ("Picked plan ×3"). */
export function topPaths(s: Study, arm: Arm, max = 5): { path: string; n: number }[] {
  const name = (e: string) => e.startsWith('select:') ? `Picked ${e.slice(7)}` : e.startsWith('cta:') ? `Pressed ${e.slice(4)}` : e.startsWith('period:') ? `Switched to ${e.slice(7)}` : e.startsWith('step:') ? `${STEP_NAME[e.slice(5)] ?? e.slice(5)} ✓` : e.startsWith('error:') ? `Error at ${STEP_NAME[e.slice(6)] ?? e.slice(6)}` : e.startsWith('pay:') ? `Chose ${e.slice(4)}` : e.startsWith('complete:') ? 'Completed' : e === 'decline' ? 'Dismissed' : e;
  const out = new Map<string, number>();
  for (const x of s.sessions.filter((y) => y.arm === arm)) {
    const seq: string[] = [];
    for (const e of x.events) { const n = name(e.e); const last = seq[seq.length - 1]; const m = last?.match(/^(.*?)(?: ×(\d+))?$/); if (m && m[1] === n) seq[seq.length - 1] = `${n} ×${Number(m[2] ?? 1) + 1}`; else seq.push(n); }
    if (x.outcome === 'gave-up') seq.push('Stopped');
    const key = seq.join(' → ') || 'No interaction';
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return [...out.entries()].map(([path, n]) => ({ path, n })).sort((a, b) => b.n - a.n).slice(0, max);
}

/** Most-clicked targets per stage, for the heatmap legend. */
export function tapTargets(s: Study, arm: Arm, stage: Tap['stage'], step = 0): { target: string; n: number }[] {
  const out = new Map<string, number>();
  for (const x of s.sessions.filter((y) => y.arm === arm)) for (const t of x.taps ?? []) if (t.stage === stage && (stage !== 'checkout' || t.step === step)) out.set(t.target || 'Text or empty area', (out.get(t.target || 'Text or empty area') ?? 0) + 1);
  return [...out.entries()].map(([target, n]) => ({ target, n })).sort((a, b) => b.n - a.n);
}

/** Markdown report of a study for sharing. */
export function studyReport(s: Study, names: (id: string) => string): string {
  const arms = studyArms(s), ids = studyDesigns(s);
  const L: string[] = [`# ${s.name}: usability study results`, '', `Task: “${s.task}”`, `Sessions: ${s.sessions.length} · Exported ${new Date().toISOString().slice(0, 10)}`, ''];
  L.push('## Versions', '', '| Version | Design | n | Completed | Median time | Errors/session | Ease | Confidence |', '|---|---|---|---|---|---|---|---|');
  arms.forEach((a, i) => { const x = summarizeArm(s, a); L.push(`| ${a} | ${names(ids[i])} | ${x.n} | ${x.completed} (${isFinite(x.completion.est) ? Math.round(x.completion.est * 100) : '—'}%, 95% ${isFinite(x.completion.lo) ? Math.round(x.completion.lo * 100) : '—'}–${isFinite(x.completion.hi) ? Math.round(x.completion.hi * 100) : '—'}%) | ${isFinite(x.time.est) ? (x.time.est / 1000).toFixed(1) + ' s' : '—'} | ${isFinite(x.errorsMean) ? x.errorsMean.toFixed(1) : '—'} | ${isFinite(x.ease) ? x.ease : '—'} | ${isFinite(x.confidence) ? x.confidence : '—'} |`); });
  const h = checkHypothesis(s);
  if (s.hypothesis?.change) { L.push('', '## Hypothesis', '', `If we ${s.hypothesis.change} (version ${s.hypothesis.arm}), then ${HYP_METRIC_LABEL[s.hypothesis.metric]} will be ${s.hypothesis.direction} than A${s.hypothesis.reason ? `, because ${s.hypothesis.reason}` : ''}.`, '', `**Result:** ${h ? `${h.status}. ${h.text}` : 'n/a'}`); }
  L.push('', '## Findings', '', ...readStudy(s).lines.map((l) => `- ${l}`));
  L.push('', '## Where people dropped off');
  for (const a of arms) { L.push('', `**Version ${a}**`, ''); for (const r of studyFunnel(s, a)) L.push(`- ${r.label}: ${r.n}`); const w = whereStopped(s, a); if (w.length) L.push('', 'Stopped: ' + w.map((r) => `${r.label} (${r.n})`).join('; ')); }
  L.push('', '## Recommendations', '', ...studyRecommendations(s).map((l) => `- ${l}`));
  L.push('', '---', 'Measured with real participants in Conversion Studio. Ranges are 95% intervals (Wilson for rates, bootstrap for medians); tests: Fisher exact, Mann–Whitney' + (arms.length > 2 ? ', Bonferroni-corrected against A' : '') + '. A small study shows usability, not real-traffic conversion.');
  return L.join('\n');
}

/** Actionable next steps derived only from what the sessions show. */
export function studyRecommendations(s: Study): string[] {
  const out: string[] = [];
  for (const a of studyArms(s)) {
    const sum = summarizeArm(s, a); if (!sum.n) continue;
    const f = studyFunnel(s, a);
    let worst = { label: '', drop: 0 };
    for (let i = 1; i < f.length; i++) { const d = f[i - 1].n ? (f[i - 1].n - f[i].n) / f[i - 1].n : 0; if (d > worst.drop) worst = { label: `${f[i - 1].label} → ${f[i].label}`, drop: d }; }
    if (worst.drop >= 0.3) out.push(`Version ${a}: the biggest loss is “${worst.label}” (${Math.round(worst.drop * 100)}% of people). Watch recordings or ask participants about this step first.`);
    const errStep = new Map<string, number>();
    for (const x of s.sessions.filter((y) => y.arm === a)) for (const e of x.events) if (e.e.startsWith('error:')) errStep.set(e.e.slice(6), (errStep.get(e.e.slice(6)) ?? 0) + 1);
    const topErr = [...errStep.entries()].sort((p, q) => q[1] - p[1])[0];
    if (topErr && topErr[1] >= Math.max(2, sum.n * 0.3)) out.push(`Version ${a}: validation errors cluster at ${STEP_NAME[topErr[0]] ?? topErr[0]} (${topErr[1]}×). Check labels, formats and inline hints there.`);
    if (isFinite(sum.confidence) && sum.confidence <= 4) out.push(`Version ${a}: median confidence is ${sum.confidence}/7. People aren’t sure they picked the right plan; clarify who each plan is for.`);
  }
  if (!out.length) out.push(s.sessions.length < 10 ? 'Run more sessions before drawing conclusions.' : 'No clear problem stands out. Move the strongest version to a live A/B test.');
  return out;
}

export function sessionsCSV(s: Study): string {
  const esc = (v: unknown) => { const t = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['session', 'version', 'design', 'started', 'duration_ms', 'outcome', 'plan', 'errors', 'steps', 'ease_1to7', 'confidence_1to7', 'device', 'taps', 'path'];
  const rows = s.sessions.map((x) => [x.id, x.arm, x.designName, new Date(x.startedAt).toISOString(), Math.round(x.durationMs), x.outcome, x.plan, x.errors, x.steps, x.ease, x.confidence, x.device, x.taps?.length ?? 0, x.events.map((e) => e.e).join(' > ')].map(esc).join(','));
  return [head.join(','), ...rows].join('\n');
}

// ---------------------------------------------------------------- real-traffic results

/** Minimal CSV parser: commas, semicolons or tabs; quoted fields with "" escapes. */
export function parseCSV(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some((x) => x !== '')) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

export interface Mapping { group: number | null; visitors: number | 'manual'; conversions: number | 'count' }

/** Aggregate CSV rows into visitors/conversions per group value (or one total when group is null). */
export function aggregate(rows: string[][], m: Mapping): { key: string; visitors: number | null; conversions: number }[] {
  const body = rows.slice(1);
  const num = (v: string) => { const n = Number(String(v).replace(/[^\d.-]/g, '')); return isFinite(n) ? n : 0; };
  const out = new Map<string, { visitors: number; conversions: number }>();
  for (const r of body) {
    const key = m.group === null ? 'All rows' : (r[m.group] ?? '').trim() || '(blank)';
    const cur = out.get(key) ?? { visitors: 0, conversions: 0 };
    if (m.visitors !== 'manual') cur.visitors += num(r[m.visitors] ?? '0');
    cur.conversions += m.conversions === 'count' ? 1 : num(r[m.conversions] ?? '0');
    out.set(key, cur);
  }
  return [...out.entries()].map(([key, v]) => ({ key, visitors: m.visitors === 'manual' ? null : v.visitors, conversions: v.conversions }));
}

/** Guess sensible columns from common export headers (GA4, Stripe, RevenueCat, generic). */
export function guessMapping(header: string[]): Mapping {
  const find = (re: RegExp) => { const i = header.findIndex((h) => re.test(h)); return i < 0 ? null : i; };
  const group = find(/variant|version|experiment|paywall|offering|design|page|landing/i);
  const visitors = find(/visitors|users|sessions|views|impressions/i);
  const conversions = find(/conversions?|purchases?|transactions?|trials?|subscri|orders?|key events/i);
  return { group, visitors: visitors ?? 'manual', conversions: conversions ?? 'count' };
}

/** Spearman rank correlation (average ranks for ties). */
export function spearman(x: number[], y: number[]): number {
  const rank = (a: number[]) => {
    const idx = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array(a.length).fill(0);
    for (let i = 0; i < idx.length;) {
      let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const n = x.length; if (n < 2) return NaN;
  const rx = rank(x), ry = rank(y);
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : NaN;
}
