// The design part of the full report (brief 3, phase 9): the Design Intelligence analyses of each page
// (hierarchy, composition, typography, colour, components, element decisions, design quality), the
// proposals with what applying them changes, original vs proposed pictures, a roadmap by effort and
// impact across audit issues and design findings, and a testing plan.
//
// What is measured, judged and predicted stays labelled as such:
// - the analyses run on the page's own copy (the same one Design analysis and the canvas use);
// - “predicted change” applies the first alternative of each proposal to that copy and analyses it again:
//   it is measured on the copy, a prediction for the live page;
// - the proposed picture is a fresh capture of the live page with those edits applied in the browser
//   (only when it was taken), never a drawing;
// - effort and impact of design findings are estimated from their severity and whether a style-only
//   proposal exists; sample sizes are arithmetic for example baselines, not forecasts.
import type { Capture } from '../live/capture';
import type { PageEdit } from '../live/capture';
import type { PageAudit, Issue } from '../audit/engine';
import { CATEGORIES } from '../audit/engine';
import { issueCard } from '../scoring/issueCard';
import { devicesOf, renderableOf } from '../intel/source';
import { analyseAll, diffSnapshots, type Metric } from '../intel/reanalyse';
import { buildProposals } from '../intel/proposals';
import { GOALS, PAGE_TYPES, AUDIENCES, ROLE_LABEL, type ContextInput, type Goal } from '../intel/decisions';
import { sampleSize } from '../engine/stats';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const pct = (n: number) => `${Math.round(n * 100)}%`;
const tone = (v: number) => (v >= 85 ? '#15803d' : v >= 65 ? '#b45309' : '#b91c1c');

export type Level = 'high' | 'medium' | 'low';
export interface DFlag { id: string; area: string; severity: 'major' | 'minor'; title: string; evidence: string; why: string; fix: string; measured: boolean; validate: string | null }
export interface DesignSummary {
  device: string; width: number; label: string;
  quality: { overall: number | null; scores: { id: string; label: string; score: number | null; confidence: string | null }[] };
  hierarchy: { order: { label: string; kind: string; tier: number; prominence: number; aboveFold: boolean }[]; tiers: Record<1 | 2 | 3, number>; passed: string[] };
  composition: { sections: number; grid: { columns: number; gutter: number } | null; rhythm: { base: number; onScale: number; distinct: number }; balance: { leftShare: number; aboveFoldShare: number }; density: number } | null;
  typography: { body: { px: number; family: string; lineHeight: number | null }; families: { name: string; share: number }[]; scale: { ratio: number; ratioName: string; fit: number; proposed: { px: number; name: string }[] }; sizes: { px: number; proposed: number; share: number; onScale: boolean }[]; measure: number | null; lowContrast: number; notEvaluated: string[] } | null;
  colour: { groups: { hex: string; role: string; judged: boolean; area: number; text: number; ctaFills: number }[]; harmony: string | null; notEvaluated: string[] } | null;
  components: { counts: Record<string, number>; buttons: { sample: string; count: number; merge: boolean; hover: boolean | null; focus: boolean | null }[]; radii: number[]; notEvaluated: string[] } | null;
  decisions: { context: { label: string; value: string; source: string; confidence: string }[]; elements: { role: string; label: string; status: string; intent: string; recs: { problem: string; proposal: string; basis: string; confidence: string; complexity: string; tradeoffs: string; validate: string }[] }[]; notEvaluated: string[] } | null;
  flags: DFlag[];
  proposals: { id: string; title: string; category: string; why: string; alternatives: { label: string; description: string; tradeoff: string }[] }[];
  /** First alternative of each proposal applied to the copy and analysed again (measured on the copy; a prediction for the live page). */
  predicted: { overall: { before: number | null; after: number | null }; scores: { label: string; before: number | null; after: number | null }[]; metrics: Metric[]; resolved: string[]; added: string[] } | null;
  /** The same edits, addressed to the live page, for the proposed capture. */
  edits: PageEdit[];
  /** The area the edits touch (page coordinates at this width), for a close-up. */
  focus: { x: number; y: number; w: number; h: number } | null;
}

const CTX_KEY = (cap: string) => `conversion-studio/intel/context/v1/${cap}`;
export const readContext = (capId: string): ContextInput => { try { return JSON.parse(localStorage.getItem(CTX_KEY(capId)) ?? 'null') ?? {}; } catch { return {}; } };

/** Runs every design analysis on the page's copy at its widest width with a copy. Null when there is no copy. */
export async function analyseDesign(cap: Capture, audit: PageAudit): Promise<DesignSummary | null> {
  const dev = devicesOf(cap).filter((d) => d.own).sort((a, b) => b.width - a.width)[0];
  if (!dev) return null;
  const src = renderableOf(cap, dev.id); if (!src) return null;
  const { inFrame } = await import('../figma/validate');
  const ctx = readContext(cap.id);
  const map = cap.mode === 'figma' ? null : (cap.snapshots?.[dev.id] ?? cap.snapshot)?.map ?? null;
  return inFrame(src.html, src.width, src.height, async (doc, win) => {
    const s = analyseAll(doc, win, audit, cap.url, ctx, { focus: false });
    const proposals = buildProposals(doc, win, s);
    // Apply the first alternative of each proposal to the copy and analyse it again.
    const edits: PageEdit[] = [];
    let applied = 0;
    const boxes: DOMRect[] = [];
    for (const p of proposals) {
      const alt = p.alternatives[0]; if (!alt) continue;
      for (const e of alt.edits) {
        const n = doc.querySelector<HTMLElement>(`[data-cs-id="${e.el}"]`); if (!n) continue;
        boxes.push(n.getBoundingClientRect());
        for (const [k, v] of Object.entries(e.styles)) n.style.setProperty(k, v, 'important');
        applied++;
        const sel = map?.[Number(e.el)]; if (sel) edits.push({ sel, styles: e.styles });
      }
    }
    let predicted: DesignSummary['predicted'] = null;
    if (applied) {
      await new Promise((r) => setTimeout(r, 30));
      const after = analyseAll(doc, win, audit, cap.url, ctx, { focus: false });
      const d = diffSnapshots(s, after);
      predicted = { overall: d.overall, scores: d.scores.filter((x) => x.before !== x.after).map((x) => ({ label: x.label, before: x.before, after: x.after })), metrics: d.metrics, resolved: d.resolved.map((f) => f.title), added: d.added.map((f) => f.title) };
    }
    const flags: DFlag[] = [
      ...s.h.flags.map((f) => ({ id: f.id, area: 'Hierarchy', severity: f.severity, title: f.title, evidence: f.evidence, why: f.why, fix: f.fix, measured: false, validate: null })),
      ...(s.c?.flags ?? []).map((f) => ({ id: f.id, area: 'Composition', severity: f.severity, title: f.title, evidence: f.evidence, why: f.why, fix: f.fix, measured: f.measured, validate: f.validate })),
      ...(s.t?.flags ?? []).map((f) => ({ id: f.id, area: 'Typography', severity: f.severity, title: f.title, evidence: f.evidence, why: f.why, fix: f.fix, measured: f.measured, validate: f.validate })),
      ...(s.k?.flags ?? []).map((f) => ({ id: f.id, area: 'Colour', severity: f.severity, title: f.title, evidence: f.evidence, why: f.why, fix: f.fix, measured: f.measured, validate: f.validate })),
      ...(s.p?.flags ?? []).map((f) => ({ id: f.id, area: 'Components', severity: f.severity, title: f.title, evidence: f.evidence, why: f.why, fix: f.fix, measured: f.measured, validate: f.validate })),
    ];
    const tiers = { 1: 0, 2: 0, 3: 0 } as Record<1 | 2 | 3, number>; for (const e of s.h.elements) tiers[e.tier]++;
    const byEl = new Map(s.h.elements.map((e) => [e.el, e]));
    const c = s.d?.context;
    return {
      device: dev.id, width: dev.width, label: dev.label,
      quality: { overall: s.q.overall, scores: s.q.scores.map((x) => ({ id: x.id, label: x.label, score: x.score, confidence: x.confidence })) },
      hierarchy: { order: s.h.order.slice(0, 8).map((id) => byEl.get(id)).filter(Boolean).map((e) => ({ label: e!.label, kind: e!.kind, tier: e!.tier, prominence: Math.round(e!.prominence), aboveFold: e!.aboveFold })), tiers, passed: s.h.passed },
      composition: s.c ? { sections: s.c.sections.length, grid: s.c.grid ? { columns: s.c.grid.columns, gutter: s.c.grid.gutter } : null, rhythm: { base: s.c.rhythm.base, onScale: s.c.rhythm.onScale, distinct: s.c.rhythm.distinct }, balance: { leftShare: s.c.balance.leftShare, aboveFoldShare: s.c.balance.aboveFoldShare }, density: s.c.density.firstScreen } : null,
      typography: s.t ? { body: { px: s.t.body.px, family: s.t.body.family, lineHeight: s.t.body.lineHeight }, families: s.t.families.map((f) => ({ name: f.name, share: f.share })), scale: { ratio: s.t.scale.ratio, ratioName: s.t.scale.ratioName, fit: s.t.scale.fit, proposed: s.t.scale.proposed.map((x) => ({ px: x.px, name: x.name })) }, sizes: s.t.sizes.map((x) => ({ px: x.px, proposed: x.proposed, share: x.share, onScale: x.onScale })), measure: s.t.measure.median, lowContrast: s.t.lowContrast.share, notEvaluated: s.t.notEvaluated } : null,
      colour: s.k ? { groups: s.k.groups.slice(0, 12).map((g) => ({ hex: g.hex, role: g.role, judged: g.judged, area: g.area, text: g.text, ctaFills: g.ctaFills })), harmony: s.k.harmony?.kind ?? null, notEvaluated: s.k.notEvaluated } : null,
      components: s.p ? { counts: s.p.counts as Record<string, number>, buttons: s.p.variants.filter((v) => v.type === 'button').map((v) => ({ sample: v.sample, count: v.count, merge: !!v.mergeInto, hover: v.hover, focus: v.focus })), radii: s.p.radii.map((r) => r.px), notEvaluated: s.p.notEvaluated } : null,
      decisions: s.d && c ? {
        context: [
          { label: 'Page type', value: PAGE_TYPES[c.pageType.value], source: c.pageType.source, confidence: c.pageType.confidence },
          { label: 'Audience', value: AUDIENCES[c.audience.value], source: c.audience.source, confidence: c.audience.confidence },
          { label: 'Visitor goal', value: GOALS[c.goal.value], source: c.goal.source, confidence: c.goal.confidence },
          { label: 'Business objective', value: c.objective.value, source: c.objective.source, confidence: c.objective.confidence },
        ],
        elements: s.d.decisions.map((d) => ({ role: ROLE_LABEL[d.role], label: d.label, status: d.status, intent: d.intent, recs: d.recommendations.map((r) => ({ problem: r.problem, proposal: r.proposal, basis: r.basis, confidence: r.confidence.level, complexity: r.complexity.level, tradeoffs: r.tradeoffs, validate: r.validate })) })),
        notEvaluated: s.d.notEvaluated,
      } : null,
      flags,
      proposals: proposals.map((p) => ({ id: p.id, title: p.title, category: p.category, why: p.why, alternatives: p.alternatives.map((a) => ({ label: a.label, description: a.description, tradeoff: a.tradeoff })) })),
      predicted, edits,
      focus: (() => { const all = boxes.filter((r) => r.width > 0 && r.height > 0); if (!all.length) return null; const top = Math.min(...all.map((r) => r.top)); const b = all.filter((r) => r.top < top + 360); const sy = win.scrollY, sx = win.scrollX; const x = Math.max(0, Math.min(...b.map((r) => r.left + sx)) - 40), y = Math.max(0, Math.min(...b.map((r) => r.top + sy)) - 40); const r = Math.max(...b.map((q) => q.right + sx)) + 40, bt = Math.max(...b.map((q) => q.bottom + sy)) + 40; return { x: Math.round(x), y: Math.round(y), w: Math.round(Math.min(r, dev.width) - x), h: Math.round(Math.min(bt - y, 900)) }; })(),
    };
  });
}

/** The visitor goal for metrics: entered or inferred in Decisions. */
export const goalOf = (d: DesignSummary | null): Goal | null => {
  const v = d?.decisions?.context.find((x) => x.label === 'Visitor goal')?.value;
  return (Object.entries(GOALS).find(([, l]) => l === v)?.[0] as Goal | undefined) ?? null;
};
const METRIC: Record<Goal, string> = { signup: 'sign-up or trial-start rate', purchase: 'purchase conversion rate', contact: 'demo or contact request rate', subscribe: 'subscription rate', read: 'scroll depth and return visits', task: 'task success rate and time on task' };

// ---------------------------------------------------------------- roadmap and testing plan

export interface RoadItem { title: string; source: 'audit' | 'design'; area: string; impact: Level; effort: Level; estimated: boolean; measured: boolean; fix: string; validate: string; why: string; standard: boolean }
export type Quadrant = 'quick' | 'major' | 'fill' | 'later';
export const QUADRANTS: Record<Quadrant, { label: string; hint: string }> = {
  quick: { label: 'Quick wins', hint: 'Higher impact, low effort: do these first.' },
  major: { label: 'Major projects', hint: 'High impact, more effort: plan them.' },
  fill: { label: 'Fill-ins', hint: 'Low impact, low effort: when there is time.' },
  later: { label: 'Reconsider', hint: 'Lower impact, more effort: question whether they are worth it.' },
};
const I = { high: 3, medium: 2, low: 1 } as const, E = { low: 1, medium: 2, high: 3 } as const;
export const quadrantOf = (r: Pick<RoadItem, 'impact' | 'effort'>): Quadrant => (I[r.impact] >= 2 && E[r.effort] === 1 ? 'quick' : I[r.impact] === 3 ? 'major' : E[r.effort] === 1 ? 'fill' : 'later');

export function roadmapOf(a: PageAudit, d: DesignSummary | null): RoadItem[] {
  const cat = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
  const items: RoadItem[] = a.issues.filter((i) => i.severity !== 'info').map((i: Issue) => {
    const card = issueCard(i);
    return { title: i.title, source: 'audit', area: cat(i.category), impact: i.impact, effort: i.effort, estimated: false, measured: i.measured, fix: i.recommendation, validate: card.validation, why: i.problem, standard: i.basis === 'standard' };
  });
  const seen = new Set(items.map((x) => x.title.toLowerCase()));
  const answered = new Set(d?.proposals.map((p) => p.id) ?? []);
  for (const f of d?.flags ?? []) {
    if (seen.has(f.title.toLowerCase())) continue;
    // Effort and impact estimated: major → high impact, minor → medium; a style-only proposal → low effort.
    const styleOnly = [...answered].some((p) => f.id.includes(p) || p.includes(f.id.replace(/^[a-z]{2}-/, '')));
    items.push({ title: f.title, source: 'design', area: f.area, impact: f.severity === 'major' ? 'high' : 'medium', effort: styleOnly ? 'low' : 'medium', estimated: true, measured: f.measured, fix: f.fix, validate: f.validate ?? '', why: f.why, standard: false });
  }
  return items.sort((x, y) => I[y.impact] * (4 - E[y.effort]) - I[x.impact] * (4 - E[x.effort]));
}

export interface Test { title: string; kind: 'verify' | 'experiment'; hypothesis: string; method: string; metric: string; success: string }
const EXPERIENCE = /hierarch|composition|typograph|colour|visual|layout|component/i;
export function testingPlan(items: RoadItem[], goal: Goal | null): Test[] {
  const metric = goal ? METRIC[goal] : 'the page’s main conversion rate (set the visitor goal in Design analysis → Decisions)';
  const lower = (t: string) => t.replace(/\.$/, '').replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());
  return items.filter((r) => quadrantOf(r) === 'quick' || quadrantOf(r) === 'major').slice(0, 10).map((r): Test => {
    if (r.standard && r.measured) return { title: r.title, kind: 'verify', hypothesis: r.why, method: 'Fix, capture again and re-audit.', metric: 'The check passes', success: 'No finding of this kind at any size.' };
    const ux = EXPERIENCE.test(r.area);
    return {
      title: r.title, kind: 'experiment',
      hypothesis: `If we ${lower(r.fix)}, then ${metric} improves, because ${lower(r.why)}.`,
      method: [ux ? 'First a five-second or first-click test with 5–8 people from the audience, original against proposed: is the intended element noticed and clicked first? Then an A/B test' : 'An A/B test', ` of original against proposed on live traffic.`, r.source === 'design' && r.validate ? ` ${r.validate}` : ''].join(''),
      metric: `Primary: ${metric}. Guardrails: bounce rate, and errors or support contacts where relevant.`,
      success: 'A significant lift on the primary metric at the planned sample size (see below), with guardrails unchanged.',
    };
  });
}
/** Visitors per variant for a two-sided test at 95% confidence and 80% power, for example baselines. */
export function sampleTable() {
  return [0.02, 0.05, 0.1].map((baseline) => ({ baseline, lifts: [0.1, 0.2].map((mde) => ({ mde, perVariant: sampleSize({ baseline, mde, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: 0, allocation: 1 }).perVariant })) }));
}

// ---------------------------------------------------------------- HTML

const badge = (on: boolean, a: string, b: string) => `<span class="lbl ${on ? 'm' : 'j'}">${on ? a : b}</span>`;
const flagList = (flags: DFlag[], area: string) => { const f = flags.filter((x) => x.area === area); return f.length ? `<ul class="flags">${f.map((x) => `<li><b>${esc(x.title)}</b> ${badge(x.measured, 'Measured', 'Judged')} <small>${x.severity}</small><br/><span class="ev">${esc(x.evidence)}</span><br/>${esc(x.fix)}</li>`).join('')}</ul>` : '<p class="ok">No findings in this area.</p>'; };

export interface Pictures { original: string | null; proposed: string | null; caption: string; note?: string }

export function designSection(d: DesignSummary | null, road: RoadItem[], tests: Test[], pics: Pictures[] = []): string {
  if (!d) return `<h3>Design analysis</h3><p class="note">No copy of this page to analyse. Captures made with Reader extension 2.8 or later keep one; capture the page again to include hierarchy, composition, typography, colour and components.</p>${roadmapHtml(road)}${testsHtml(tests)}`;
  const q = d.quality;
  const scored = q.scores.filter((s) => s.score !== null);
  const t = d.typography, k = d.colour, p = d.components, c = d.composition;
  return `<h3>Design quality</h3>
<p>Measured on the page copy at ${d.width}px. <b style="color:${q.overall === null ? '#555' : tone(q.overall)}">${q.overall ?? '–'}</b> overall from ${scored.length} of ${q.scores.length} categories.</p>
<table class="cats"><tbody>${q.scores.map((s) => `<tr><th>${esc(s.label)}</th><td>${s.score === null ? '<small>Not evaluated</small>' : `<span class="bar"><span style="width:${s.score}%;background:${tone(s.score)}"></span></span>`}</td><td class="n">${s.score ?? ''}</td><td><small>${s.confidence ? `${esc(s.confidence)} confidence` : ''}</small></td></tr>`).join('')}</tbody></table>

<h3>Visual hierarchy <span class="lbl p">Predicted</span></h3>
<p><small>Predicted order of attention from measured size, weight, contrast, colour, isolation and position. A prediction, not eye tracking.</small></p>
<ol class="order">${d.hierarchy.order.map((e) => `<li><b>${esc(e.label || e.kind)}</b> <small>${e.label && e.label.toLowerCase() !== e.kind ? `${esc(e.kind)} · ` : ''}tier ${e.tier} · prominence ${e.prominence}${e.aboveFold ? '' : ' · below the first screen'}</small></li>`).join('')}</ol>
<p><small>${d.hierarchy.tiers[1]} primary, ${d.hierarchy.tiers[2]} secondary and ${d.hierarchy.tiers[3]} tertiary elements.</small></p>
${flagList(d.flags, 'Hierarchy')}

<h3>Composition and layout</h3>
${c ? `<ul class="facts"><li>${c.sections} sections${c.grid ? ` · ${c.grid.columns}-column grid, ${c.grid.gutter}px gutter` : ' · no consistent column grid found'}</li><li>Vertical gaps: ${pct(c.rhythm.onScale)} on a ${c.rhythm.base}px scale (${c.rhythm.distinct} distinct values)</li><li>Visual weight: ${pct(c.balance.leftShare)} on the left half · ${pct(c.balance.aboveFoldShare)} in the first screen</li><li>First screen covered by content: ${pct(c.density)}</li></ul>${flagList(d.flags, 'Composition')}` : '<p><small>Not available for this page.</small></p>'}

<h3>Typography</h3>
${t ? `<ul class="facts"><li>Body ${t.body.px}px ${esc(t.body.family)}${t.body.lineHeight ? `, line height ${t.body.lineHeight}` : ''}${t.measure ? ` · median line ${t.measure} characters` : ''}</li><li>Families: ${t.families.map((f) => `${esc(f.name)} (${pct(f.share)})`).join(', ')}</li><li>Scale: ${t.scale.ratioName} (×${t.scale.ratio}), ${pct(t.scale.fit)} of sizes on it · text below the contrast minimum: ${pct(t.lowContrast)}</li></ul>
<table class="scale"><thead><tr><th>Size now</th><th>Share of text</th><th>Proposed</th></tr></thead><tbody>${t.sizes.slice(0, 12).map((s) => `<tr><td>${s.px}px</td><td>${pct(s.share)}</td><td>${s.proposed === s.px ? '<small>keep</small>' : `${s.proposed}px`}</td></tr>`).join('')}</tbody></table>
<p><small>Proposed scale: ${t.scale.proposed.map((x) => `${esc(x.name)} ${x.px}px`).join(' · ')}</small></p>${flagList(d.flags, 'Typography')}` : '<p><small>Not available for this page.</small></p>'}

<h3>Colour</h3>
${k ? `<div class="swatches">${k.groups.map((g) => `<figure><span style="background:${esc(g.hex)}"></span><figcaption><b>${esc(g.role)}</b>${g.judged ? ' <small>(judged)</small>' : ''}<br/><small>${esc(g.hex)} · ${pct(g.area)} of area${g.ctaFills ? ` · ${g.ctaFills} action fill${g.ctaFills === 1 ? '' : 's'}` : ''}</small></figcaption></figure>`).join('')}</div>
<p><small>Roles come from how each colour is used; semantic roles (danger, success, warning) are judged from hue.${k.harmony ? ` Harmony: ${esc(k.harmony)} (described, not scored).` : ''}</small></p>${flagList(d.flags, 'Colour')}` : '<p><small>Not available for this page.</small></p>'}

<h3>Components</h3>
${p ? `<p>${Object.entries(p.counts).filter(([, n]) => n).map(([k2, n]) => `${n} ${esc(k2)}${n === 1 ? '' : 's'}`).join(' · ') || 'No components detected.'}</p>
${p.buttons.length ? `<p><small>Button styles: ${p.buttons.map((b) => `“${esc(b.sample)}” ×${b.count}${b.merge ? ' (near-duplicate)' : ''}`).join(' · ')} · corner radii: ${p.radii.map((r) => `${r}px`).join(', ') || 'none'}</small></p>` : ''}${flagList(d.flags, 'Components')}` : '<p><small>Not available for this page.</small></p>'}

${d.decisions ? `<h3>Element decisions</h3>
<p><small>Context: ${d.decisions.context.map((x) => `${esc(x.label)}: <b>${esc(x.value)}</b> (${x.source === 'entered' ? 'entered' : `inferred, ${x.confidence} confidence`})`).join(' · ')}</small></p>
<table class="dec"><thead><tr><th>Element</th><th>Verdict</th><th>Recommendation</th></tr></thead><tbody>${d.decisions.elements.map((e) => `<tr><td><b>${esc(e.role)}</b><br/><small>${esc(e.label)}</small></td><td>${e.status === 'fits' ? '<span class="lbl m">Fits</span>' : '<span class="lbl w">Concern</span>'}</td><td>${e.recs.length ? e.recs.map((r) => `${esc(r.problem)} <b>→</b> ${esc(r.proposal)}<br/><small>${esc(r.basis)} · ${esc(r.confidence)} confidence · ${esc(r.complexity)} complexity · trade-off: ${esc(r.tradeoffs)}</small>`).join('<br/>') : '<small>No change suggested.</small>'}</td></tr>`).join('')}</tbody></table>` : ''}

${d.proposals.length ? `<h3>Proposals</h3>
${d.proposals.map((pr) => `<article class="prop"><h4>${esc(pr.title)}</h4><p>${esc(pr.why)}</p><ol>${pr.alternatives.map((a, i) => `<li>${i === 0 ? '<b>' : ''}${esc(a.label)}${i === 0 ? '</b> <small>(used for the predicted change)</small>' : ''}: ${esc(a.description)}<br/><small>Trade-off: ${esc(a.tradeoff)}</small></li>`).join('')}</ol></article>`).join('')}
${d.predicted ? `<h4>Predicted change with the first alternatives applied <span class="lbl p">Predicted</span></h4>
<p><small>Applied to the page copy and measured again; how the live page and its visitors respond is not measured.</small></p>
<p>Design quality ${d.predicted.overall.before ?? '–'} → <b>${d.predicted.overall.after ?? '–'}</b>${d.predicted.scores.length ? ` · ${d.predicted.scores.map((s) => `${esc(s.label)} ${s.before ?? '–'} → ${s.after ?? '–'}`).join(' · ')}` : ''}</p>
<table class="dec"><thead><tr><th>Metric</th><th>Before</th><th>After</th><th>Why</th></tr></thead><tbody>${d.predicted.metrics.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.before)}</td><td>${m.better === true ? '<b class="up">' : m.better === false ? '<b class="down">' : '<b>'}${esc(m.after)}</b></td><td><small>${esc(m.why)}</small></td></tr>`).join('')}</tbody></table>
${d.predicted.resolved.length ? `<p><small>Resolved: ${d.predicted.resolved.map(esc).join('; ')}</small></p>` : ''}${d.predicted.added.length ? `<p><small>New: ${d.predicted.added.map(esc).join('; ')}</small></p>` : ''}` : ''}` : ''}
${pics.length ? `<h3>Original and proposed</h3>${pics.map((x) => `<div class="pair"><figure><img src="${x.original ?? ''}" alt="Original"/><figcaption>Original</figcaption></figure><figure>${x.proposed ? `<img src="${x.proposed}" alt="Proposed"/>` : '<div class="none">Not captured</div>'}<figcaption>Proposed</figcaption></figure></div><p><small>${esc(x.caption)}</small></p>${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}`).join('')}` : ''}
${[t?.notEvaluated, k?.notEvaluated, p?.notEvaluated, d.decisions?.notEvaluated].flat().filter(Boolean).length ? `<p><small>Not evaluated: ${[...new Set([t?.notEvaluated, k?.notEvaluated, p?.notEvaluated, d.decisions?.notEvaluated].flat().filter(Boolean) as string[])].map(esc).join(' ')}</small></p>` : ''}
${roadmapHtml(road)}${testsHtml(tests)}`;
}

function roadmapHtml(road: RoadItem[]): string {
  if (!road.length) return '';
  const q = (k: Quadrant) => road.filter((r) => quadrantOf(r) === k);
  const cell = (k: Quadrant) => { const list = q(k); return `<div class="quad q-${k}"><h4>${QUADRANTS[k].label} <small>${list.length}</small></h4><p><small>${QUADRANTS[k].hint}</small></p><ol>${list.slice(0, 8).map((r) => `<li>${esc(r.title)} <small>${esc(r.area)} · impact ${r.impact} · effort ${r.effort}${r.estimated ? ' (estimated)' : ''}</small></li>`).join('')}</ol>${list.length > 8 ? `<p><small>+${list.length - 8} more</small></p>` : ''}</div>`; };
  return `<h3>Roadmap by effort and impact</h3><p><small>Audit issues carry their own effort and impact. For design findings they are estimated: a major finding counts as high impact, a minor one as medium; low effort when a style-only proposal answers it.</small></p><div class="matrix">${cell('quick')}${cell('major')}${cell('fill')}${cell('later')}</div>`;
}

function testsHtml(tests: Test[]): string {
  if (!tests.length) return '';
  const st = sampleTable();
  const verify = tests.filter((x) => x.kind === 'verify'), exp = tests.filter((x) => x.kind === 'experiment');
  return `<h3>Testing plan</h3><p><small>For the quick wins and major projects. Standard requirements are verified by re-auditing; judgements and predictions are tested with people and live traffic before they count as improvements.</small></p>
${verify.length ? `<h4>Verify by re-auditing (standard requirements, no experiment needed)</h4><ul class="flags">${verify.map((x) => `<li><b>${esc(x.title)}</b><br/><small>${esc(x.hypothesis)}</small></li>`).join('')}</ul><p><small>Fix, capture again and re-audit: each check must pass at every size.</small></p>` : ''}
${exp.length ? `<h4>Experiments</h4>${exp.map((x, i) => `<article class="test"><h4>${i + 1}. ${esc(x.title)}</h4><dl class="nine"><dt>Hypothesis</dt><dd>${esc(x.hypothesis)}</dd><dt>Method</dt><dd>${esc(x.method)}</dd><dt>Metrics</dt><dd>${esc(x.metric)}</dd><dt>Success</dt><dd>${esc(x.success)}</dd></dl></article>`).join('')}
<h4>Sample size for an A/B test</h4><table class="dec"><thead><tr><th>Baseline conversion</th><th>To detect +10% (relative)</th><th>To detect +20%</th></tr></thead><tbody>${st.map((r) => `<tr><td>${pct(r.baseline)}</td>${r.lifts.map((l) => `<td>${l.perVariant.toLocaleString('en')} visitors per variant</td>`).join('')}</tr>`).join('')}</tbody></table>
<p><small>Two-sided two-proportion test, 95% confidence, 80% power, two variants. Use your own baseline from analytics; the Test workspace plans the full experiment with your traffic.</small></p>` : ''}`;
}

export const DESIGN_CSS = `.lbl{font-size:11px;border-radius:4px;padding:1px 6px;background:#f0f1f3;font-weight:600}.lbl.m{background:#dcfce7}.lbl.j{background:#ede9fe}.lbl.p{background:#e0f2fe}.lbl.w{background:#fef3c7}ul.flags{padding-left:18px}ul.flags li{margin-bottom:6px}.ok{color:#15803d;font-size:13px}ul.facts{padding-left:18px;margin:4px 0}ol.order{padding-left:22px}table.scale,table.dec{border-collapse:collapse;width:100%;margin:6px 0;font-size:13px}.scale th,.scale td,.dec th,.dec td{border-bottom:1px solid #eceef1;text-align:left;padding:4px 8px;vertical-align:top}.swatches{display:flex;flex-wrap:wrap;gap:10px}.swatches figure{margin:0;width:120px}.swatches span{display:block;height:36px;border-radius:6px;border:1px solid #d8dbe0}.prop{border-top:1px solid #eceef1;padding:8px 0}.prop ol{padding-left:20px}.up{color:#15803d}.down{color:#b91c1c}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.pair figure{margin:0}.pair img{width:100%;border:1px solid #d8dbe0;display:block}.pair .none{display:grid;place-items:center;height:160px;border:1px dashed #c4c8ce;color:#59636e}.matrix{display:grid;grid-template-columns:1fr 1fr;gap:10px}.quad{border:1px solid #e3e5e8;border-radius:8px;padding:10px}.quad h4{margin:0}.quad ol{padding-left:18px;margin:4px 0;font-size:13px}.q-quick{background:#f0fdf4}.q-major{background:#eff6ff}.q-fill{background:#fafafa}.q-later{background:#fff7ed}.test{border-top:1px solid #eceef1;padding:8px 0}@media(max-width:600px){.matrix,.pair{grid-template-columns:1fr}}@media print{.quad,.test,.prop,.pair{break-inside:avoid}}`;

// ---------------------------------------------------------------- pictures and the whole report

/** Original vs proposed pictures: the proposals applied to the live page by the Reader extension, and the latest captured canvas edits. */
export async function picturesOf(cap: Capture, d: DesignSummary | null, opts: { capture: boolean; onProgress?: (t: string) => void }): Promise<Pictures[]> {
  if (cap.mode === 'figma') return [];
  const { shotImage } = await import('./html');
  const { capturePage, presetOf, customSize, loadCapture } = await import('../live/capture');
  const { extensionAtLeast } = await import('../live/extension');
  const { loadDoc } = await import('../canvas/model');
  const shot = (d && cap.shots.find((s) => s.device === d.device)) ?? [...cap.shots].sort((a, b) => b.width - a.width)[0];
  if (!shot) return [];
  const H = (s: { width: number; height: number }) => Math.round((700 * s.height * 1.6) / s.width);
  const original = await shotImage(shot, 700, H(shot));
  const out: Pictures[] = [];
  const f = d?.focus;
  const closeUp = async (s: typeof shot) => (f ? cropShot(s, f, 900) : null);
  if (opts.capture && d?.edits.length && extensionAtLeast(2, 8)) {
    try {
      opts.onProgress?.(`Capturing ${cap.title} with the proposals applied…`);
      const size = presetOf(shot.device)?.width === shot.width ? presetOf(shot.device)! : customSize(shot.width, shot.height);
      const v = await capturePage({ url: cap.url }, [size], (t) => opts.onProgress?.(t), { edits: d.edits });
      const s2 = v.shots[0];
      const miss = v.editResult?.missing ?? 0;
      if (f && s2) out.push({ original: await closeUp(shot), proposed: await closeUp(s2), caption: `Close-up of the first area the proposals change (${f.w}×${f.h}px at ${shot.width}px wide)${d!.edits.length > 1 ? '; other changes are further down the page' : ''}.` });
      out.push({ original, proposed: s2 ? await shotImage(s2, 700, H(s2)) : null, caption: `First screen and a half at ${shot.width}px. Proposed: the live page captured again on ${new Date(v.capturedAt).toLocaleString()} with the first alternative of each proposal applied in the browser (${d.edits.length} style change${d.edits.length === 1 ? '' : 's'}). The original is the audited capture from ${new Date(cap.capturedAt).toLocaleString()}; content that changed on the site in between also shows.`, ...(miss ? { note: `${miss} change${miss === 1 ? '' : 's'} couldn’t be applied: the element wasn’t found on today’s page.` } : {}) });
    } catch (e) { out.push({ original, proposed: null, caption: `The proposed version couldn’t be captured: ${(e as Error).message}` }); }
  }
  const it = loadDoc(cap.id).iterations?.slice(-1)[0];
  if (it) {
    const v = await loadCapture(it.captureId).catch(() => undefined);
    const s2 = v && (v.shots.find((s) => s.width === shot.width) ?? v.shots[0]);
    if (s2) out.push({ original, proposed: await shotImage(s2, 700, H(s2)), caption: `Your design canvas edits (“${it.label}”, ${it.changes} change${it.changes === 1 ? '' : 's'}), captured on the live page on ${new Date(it.at).toLocaleString()}. Score ${it.overall ?? '–'} after the change.` });
  }
  return out;
}

/** A region of a screenshot (page coordinates) as a JPEG data URL; null where the browser can't draw. */
async function cropShot(s: { image: Blob; width: number }, b: { x: number; y: number; w: number; h: number }, maxW: number): Promise<string | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(s.image); const k = bmp.width / s.width;
    const sw = Math.min(b.w * k, bmp.width - b.x * k), sh = Math.min(b.h * k, bmp.height - b.y * k); if (sw <= 2 || sh <= 2) return null;
    const scale = Math.min(1, maxW / sw); const c = document.createElement('canvas'); c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    const g = c.getContext('2d'); if (!g) return null; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, b.x * k, b.y * k, sw, sh, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8);
  } catch { return null; }
}

export interface PageReport { cap: Capture; audit: PageAudit; design: DesignSummary | null; roadmap: RoadItem[]; tests: Test[] }

export async function pageReport(cap: Capture, audit: PageAudit, withDesign: boolean): Promise<PageReport> {
  let design: DesignSummary | null = null;
  if (withDesign) { try { design = await analyseDesign(cap, audit); } catch { design = null; } }
  const roadmap = roadmapOf(audit, design);
  return { cap, audit, design, roadmap, tests: testingPlan(roadmap, goalOf(design)) };
}

/** The whole report as data: per page the audit (as in the audit JSON), the design analysis, roadmap and testing plan. */
export async function designReportJson(title: string, pages: PageReport[]): Promise<string> {
  const { auditJson } = await import('../audit/report');
  return JSON.stringify({
    format: 'conversion-studio-design-report', version: 1, generatedAt: new Date().toISOString(), title,
    labels: { measured: 'From the rendered page or layers against a fixed threshold.', judged: 'A heuristic judgement of this tool.', predicted: 'A model of attention or of the change after edits, measured on the page copy; not observed behaviour.', estimated: 'Effort and impact of design findings, from severity.' },
    sampleSizes: sampleTable(),
    pages: pages.map((p) => ({ audit: JSON.parse(auditJson(p.audit, p.cap)), design: p.design, roadmap: p.roadmap.map((r) => ({ ...r, quadrant: quadrantOf(r) })), testingPlan: p.tests })),
  }, null, 2);
}
