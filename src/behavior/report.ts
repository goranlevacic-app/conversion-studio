import type { CTAConfig } from '../engine/types';
import type { Session, Study } from './types';
import { sessionMetrics, aggregate, type Aggregate } from './metrics';
import { fmtMs, fmtPct, mannWhitney, fisherExact } from './bstats';
import { DIMS, friction, resolveFactors, frictionBand, FACTORS, type Factors, type DimWeights } from './factors';
import { principles, type Calibration } from './principles';
import { behaviorRecommendations } from './recommend';
import { sourceById } from '../data/sources';

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null || (typeof v === 'number' && !isFinite(v)) ? '' : String(v);
  // Neutralise spreadsheet formula injection and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

export function sessionsCSV(sessions: Session[]): string {
  const head = ['session_id', 'participant', 'variant', 'order', 'outcome', 'device_input', 'coarse_pointer', 'viewport', 'duration_ms', 'hidden_ms', 'time_to_visible_ms', 'time_to_first_interaction_ms', 'time_to_hover_ms', 'time_to_activate_ms', 'interaction_duration_ms', 'hesitation_ms', 'hesitation_episodes', 'time_to_complete_ms', 'abandon_time_ms', 'errors_total', 'near_miss', 'repeat_clicks', 'other_action', 'validation_errors', 'dead_clicks', 'reversals', 'clarity', 'confidence', 'understood_next', 'trust', 'ease', 'hesitation_comment', 'flags', 'started_at'];
  const rows = sessions.map((s) => {
    const m = sessionMetrics(s);
    const r = (x: number) => (isFinite(x) ? Math.round(x) : '');
    return [s.id, s.participant, s.variantName, s.order, s.outcome, s.device.input, s.device.coarse, `${s.device.viewportW}x${s.device.viewportH}`, r(s.durationMs), r(s.hiddenMs), r(m.timeToVisible), r(m.timeToFirstInteraction), r(m.timeToHover), r(m.timeToActivate), r(m.interactionDuration), r(m.hesitationMs), m.hesitationEpisodes, r(m.timeToComplete), r(m.abandonTime), m.errors.total, m.errors.nearMiss, m.errors.repeat, m.errors.other, m.errors.validation, m.deadClicks, m.reversals, s.survey?.clarity, s.survey?.confidence, s.survey?.understoodNext, s.survey?.trust, s.survey?.ease, s.survey?.hesitation, s.flags.join('|'), new Date(s.startedAt).toISOString()];
  });
  return csv([head, ...rows]);
}

export function eventsCSV(sessions: Session[]): string {
  const rows: unknown[][] = [['session_id', 'participant', 'variant', 't_ms', 'event', 'x', 'y', 'value', 'note']];
  for (const s of sessions) for (const e of s.events) rows.push([s.id, s.participant, s.variantName, e.t, e.type, e.x, e.y, e.d, e.note]);
  return csv(rows);
}

export function studyJSON(study: Study | null, sessions: Session[], variants: CTAConfig[]) {
  return JSON.stringify({ $schema: 'cta-intelligence-lab/behavior@1', exportedAt: new Date().toISOString(), study, variants: variants.map((v) => ({ id: v.id, name: v.name, label: v.copy.label })), sessions }, null, 2);
}

export interface VariantComparison {
  variant: CTAConfig;
  agg: Aggregate;
  vsControl?: { activateP: number; completeP: number; completeTest: string; activateEffect: number };
}

export function compareVariants(variants: CTAConfig[], sessions: Session[]): VariantComparison[] {
  const rows = variants.map((v) => ({ variant: v, agg: aggregate(sessions.filter((s) => s.variantId === v.id)) }));
  const ctrl = rows[0];
  if (!ctrl) return rows;
  return rows.map((r, i) => {
    if (i === 0) return r;
    const a = ctrl.agg.raw.timeToActivate, b = r.agg.raw.timeToActivate;
    const mw = mannWhitney(a, b);
    const c1 = ctrl.agg.funnel.completed, n1 = ctrl.agg.n, c2 = r.agg.funnel.completed, n2 = r.agg.n;
    const p = n1 && n2 ? fisherExact(c1, n1 - c1, c2, n2 - c2) : NaN;
    return { ...r, vsControl: { activateP: mw.p, activateEffect: mw.effect, completeP: p, completeTest: 'Fisher exact' } };
  });
}

export type BVerdict = { status: 'no-data' | 'insufficient' | 'no-difference' | 'better' | 'worse' | 'faster-only'; text: string };

/**
 * Behavioural A/B verdict. Speed alone never wins: a variant is only "better" if it
 * completes the intended action significantly more often (or equally often with
 * significantly fewer errors), with enough sessions per arm.
 */
export function behaviorVerdict(rows: VariantComparison[], minPerArm = 20, alpha = 0.05): BVerdict {
  if (rows.length < 2 || rows.some((r) => r.agg.n === 0)) return { status: 'no-data', text: 'Each variant needs participant sessions before they can be compared.' };
  if (rows.some((r) => r.agg.n < minPerArm)) return { status: 'insufficient', text: `Too few sessions for a reliable comparison (minimum ${minPerArm} per variant; smallest arm has ${Math.min(...rows.map((r) => r.agg.n))}). Descriptive results only.` };
  const adj = alpha / (rows.length - 1);
  const better = rows.slice(1).filter((r) => r.vsControl && r.vsControl.completeP < adj && r.agg.completion.est > rows[0].agg.completion.est);
  const worse = rows.slice(1).filter((r) => r.vsControl && r.vsControl.completeP < adj && r.agg.completion.est < rows[0].agg.completion.est);
  if (better.length) {
    const b = better[0];
    const moreErrors = b.agg.errorsPerSession > rows[0].agg.errorsPerSession * 1.25 || b.agg.abandonment.est > rows[0].agg.abandonment.est;
    return { status: 'better', text: `${b.variant.name} completed the intended action significantly more often (${fmtPct(b.agg.completion.est)} vs ${fmtPct(rows[0].agg.completion.est)}, p=${b.vsControl!.completeP.toFixed(4)}).${moreErrors ? ' But it also shows more errors or abandonment, so review before shipping.' : ''} Check participant confidence and clarity too.` };
  }
  if (worse.length) return { status: 'worse', text: `${worse[0].variant.name} completed significantly less often than ${rows[0].variant.name}.` };
  const faster = rows.slice(1).filter((r) => r.vsControl && r.vsControl.activateP < adj);
  if (faster.length) return { status: 'faster-only', text: `${faster[0].variant.name} differs in time to activation (p=${faster[0].vsControl!.activateP.toFixed(4)}) but not in completion. Faster clicks alone don’t make a better CTA: check that activations were intentional and successful.` };
  return { status: 'no-difference', text: 'No statistically significant difference in completion or activation time. Treat the variants as equivalent on behaviour.' };
}

const cite = (ids: string[]) => ids.map((id) => sourceById(id)).filter(Boolean).map((s) => `${s!.org}, “${s!.title}”, ${s!.url}`);

export function behaviorReport(opts: { study: Study | null; variants: CTAConfig[]; sessions: Session[]; overrides: Record<string, Factors>; weights: DimWeights; calibration?: Calibration | null }): string {
  const { study, variants, sessions, overrides, weights, calibration } = opts;
  const rows = compareVariants(variants, sessions);
  const verdict = behaviorVerdict(rows);
  const allSources = new Set<string>();
  const L: string[] = [];
  L.push(`# Behavioural testing report`, '', `Generated ${new Date().toISOString().slice(0, 10)} · CTA Intelligence Lab`, '');
  L.push('## Data types in this report', '- **Measured**: events recorded from real participant sessions in this browser (timings use performance.now(); hidden-tab time is excluded).', '- **Reported**: optional participant answers (1–7 scales).', '- **Calculated**: published formulas applied to known inputs (Fitts ID, Hick–Hyman bits).', '- **Heuristic**: rule-based design assessments, including the Decision Friction Index (not a validated psychological measure).', '- Pointer movement and hover are behavioural proxies, not evidence of attention or conscious decision-making.', '');
  if (study) {
    L.push('## Study', `- Task given to participants: “${study.task}”`, `- Design: ${study.design === 'within' ? 'within-subject, counterbalanced order (balanced Latin square)' : 'between-subject, randomised balanced assignment'}`, `- Scenario: ${study.scenario} · completion flow: ${study.flow.steps} step(s) × ${study.flow.fieldsPerStep} field(s)${study.flow.requireAccount ? ' + account step' : ''}`, `- Sessions: ${sessions.length} from ${new Set(sessions.map((s) => s.participant)).size} anonymous participant(s) · retention ${study.retentionDays} days`, '');
  }
  L.push('## Behavioural results (measured)', '');
  if (!sessions.length) L.push('_No participant sessions recorded yet. Run participant tests to populate this section._', '');
  else {
    L.push('| Variant | n | Time to activation | Time to completion | Completion | Abandonment | Errors / session | Clarity (1–7) | Confidence (1–7) |', '|---|---:|---|---|---|---|---:|---|---|');
    for (const r of rows) {
      const a = r.agg;
      const ci = (x: typeof a.timeToActivate) => (isFinite(x.est) ? `${fmtMs(x.est)}${isFinite(x.lo) ? ` (${fmtMs(x.lo)}–${fmtMs(x.hi)})` : ''}` : '—');
      const pc = (x: typeof a.completion) => (isFinite(x.est) ? `${fmtPct(x.est)} (${fmtPct(x.lo)}–${fmtPct(x.hi)})` : '—');
      const sv = (x: { mean: number; n: number }) => (x.n ? `${x.mean.toFixed(1)} (n=${x.n})` : '—');
      L.push(`| ${r.variant.name} | ${a.n} | ${ci(a.timeToActivate)} | ${ci(a.timeToComplete)} | ${pc(a.completion)} | ${pc(a.abandonment)} | ${isFinite(a.errorsPerSession) ? a.errorsPerSession.toFixed(2) : '—'} | ${sv(a.survey.clarity)} | ${sv(a.survey.confidence)} |`);
    }
    L.push('', 'Times: geometric mean with 95% CI when n < 25, otherwise median with bootstrap 95% CI. Rates: Wilson 95% CI.', '', `**Comparison:** ${verdict.text}`, '');
    const comments = sessions.filter((s) => s.survey?.hesitation).map((s) => `- ${s.variantName}: “${s.survey!.hesitation}”`);
    if (comments.length) L.push('### Participant feedback: “Did anything make you hesitate?”', ...comments, '');
  }
  for (const v of variants) {
    const f = resolveFactors(v, overrides[v.id]);
    const r = friction(f, weights);
    const agg = aggregate(sessions.filter((s) => s.variantId === v.id));
    L.push(`## ${v.name}: “${v.copy.label}”`, '', `**Decision Friction Index: ${r.dfi}/100** (${frictionBand(r.dfi)}) · heuristic, not a validated measure`, '');
    L.push('| Dimension | Weight | Friction | Top contributors |', '|---|---:|---:|---|');
    for (const d of DIMS) L.push(`| ${d.label} | ${weights[d.id]} | ${r.dims[d.id].score} | ${r.dims[d.id].contributions.slice(0, 3).map((c) => `${c.label} (${c.friction})`).join('; ')} |`);
    L.push('', '### Decision factor assessment', '| Factor | Value | Source |', '|---|---|---|');
    for (const def of FACTORS) L.push(`| ${def.label} | ${String(f[def.id])} | ${overrides[v.id]?.[def.id] !== undefined ? 'designer override' : def.derivedFrom ? `derived: ${def.derivedFrom}` : 'default estimate'} |`);
    L.push('', '### Principles applied');
    for (const p of principles(v, f, r, calibration)) { p.sources.forEach((s) => allSources.add(s)); L.push(`- **${p.name}** (${p.kind})${p.value ? `: ${p.value}` : ''}. ${p.applies} _Limitations:_ ${p.limitations}`); }
    L.push('', '### Optimisation recommendations');
    const recs = behaviorRecommendations(v, f, r, agg.n ? agg : null);
    if (!recs.length) L.push('- No major issues identified by the current rules.');
    for (const rec of recs) {
      rec.sources.forEach((s) => allSources.add(s));
      L.push(`- **${rec.problem}** (confidence: ${rec.confidence})`, `  - Evidence: ${rec.evidence.map((e) => `[${e.kind}] ${e.text}`).join(' ')}`, `  - Affected factors: ${rec.factors.join(', ')}`, `  - Suggested improvement: ${rec.improvement}`, `  - Expected qualitative benefit: ${rec.benefit}`, `  - Trade-offs: ${rec.tradeoffs}`);
    }
    L.push('');
  }
  L.push('## Methodology & limitations', '- Sessions are recorded locally in the browser that ran the test. Results from other devices are merged by importing their JSON exports.', '- Time-based metrics exclude time when the browser tab was hidden; sessions interrupted this way are flagged.', '- Hesitation = pauses ≥ 2 s and approach/leave cycles before activation. These are proxies; pauses may also mean reading or distraction.', '- Faster is not automatically better: for high-stakes actions, longer deliberation can be appropriate.', '- The Decision Friction Index and all factor values are heuristic. Several factors are designer estimates.', '- Small samples produce wide intervals. Treat directional differences with n < 20 per variant as exploratory.', '- Self-testing by designers is not representative user research.', '');
  L.push('## References', ...[...allSources].flatMap((id) => cite([id])).map((x) => `- ${x}`));
  return L.join('\n');
}

/** Render markdown-ish text to a PDF using jsPDF (loaded on demand). */
export async function markdownToPdf(md: string, title: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
  let y = M;
  const line = (txt: string, size: number, bold = false, gap = 4) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(txt, W - M * 2) as string[];
    for (const w of wrapped) {
      if (y > H - M) { doc.addPage(); y = M; }
      doc.text(w, M, y);
      y += size * 1.3;
    }
    y += gap;
  };
  // jsPDF's built-in fonts are Latin-1: map common typographic characters.
  const clean = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/×/g, 'x').replace(/→/g, '->').replace(/₂/g, '2').replace(/′/g, "'").replace(/[^\x00-\xFF]/g, '').replace(/\*\*/g, '').replace(/`/g, '').replace(/_([^_]+)_/g, '$1');
  doc.setProperties({ title });
  for (const raw of md.split('\n')) {
    const t = clean(raw);
    if (t.startsWith('# ')) line(t.slice(2), 18, true, 8);
    else if (t.startsWith('## ')) { y += 6; line(t.slice(3), 13, true, 4); }
    else if (t.startsWith('### ')) line(t.slice(4), 11, true, 2);
    else if (/^\|[-:| ]+\|$/.test(t)) continue;
    else if (t.startsWith('|')) line(t.split('|').slice(1, -1).map((c) => c.trim()).join('  ·  '), 8.5, false, 1);
    else if (!t.trim()) y += 4;
    else line(t, 9.5, false, 1);
  }
  return doc.output('blob');
}

/** Short design-rationale section appended to developer / design-system documentation. */
export function behaviorRationale(c: CTAConfig, sessions: Session[], overrides: Factors | undefined, weights: DimWeights): string {
  const f = resolveFactors(c, overrides);
  const r = friction(f, weights);
  const mine = sessions.filter((s) => s.variantId === c.id);
  const a = aggregate(mine);
  const recs = behaviorRecommendations(c, f, r, a.n ? a : null).slice(0, 4);
  const top = DIMS.map((d) => ({ d, s: r.dims[d.id].score })).sort((x, y) => y.s - x.s).slice(0, 3);
  return [
    '## Design rationale & behavioural findings',
    '',
    `- Decision Friction Index (heuristic): **${r.dfi}/100** (${frictionBand(r.dfi)}). Highest: ${top.map((t) => `${t.d.label} ${t.s}`).join(', ')}.`,
    a.n
      ? `- Measured with ${a.n} participant session(s): time to activation ${fmtMs(a.timeToActivate.est)}, completion ${fmtPct(a.completion.est)}, abandonment ${fmtPct(a.abandonment.est)}, ${a.errorsPerSession.toFixed(2)} errors/session${a.survey.clarity.n ? `, clarity ${a.survey.clarity.mean.toFixed(1)}/7` : ''}.`
      : '- No participant sessions recorded for this variant yet. Findings below are heuristic.',
    ...recs.map((x) => `- ${x.problem} → ${x.improvement} _(confidence: ${x.confidence}; trade-off: ${x.tradeoffs})_`),
  ].join('\n');
}
