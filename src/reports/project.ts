// The project report's front: one summary across pages, then what was decided (with the measured
// before/after where there is one), then every test. Page sections follow as appendices.
// Pure: it takes records and returns HTML, so it can be tested without a browser.
import type { DecisionRecord, ExperimentRecord } from '../decisions/store';
import { STATUS } from '../decisions/store';
import type { RecheckResult } from '../audit/recheck';
import type { Finding } from '../evidence/finding';
import { countFindings } from '../evidence/counts';
import { groupOpportunities } from '../decisions/group';
import { opportunities } from '../decisions/data';
import type { TestEntry } from '../decisions/tests';
import { TEST_KIND_LABEL } from '../decisions/tests';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const tone = (v: number) => (v >= 85 ? '#15803d' : v >= 65 ? '#b45309' : '#b91c1c');

export interface ProjectInput {
  name: string; goal?: string; sample?: boolean;
  pages: { id: string; title: string; overall: number | null; anchor: string }[];
  flows: { name: string; anchor: string }[];
  findings: Finding[];
  decisions: DecisionRecord[];
  experiments: ExperimentRecord[];
  rechecks: Record<string, RecheckResult>;
  tests: TestEntry[];
}

/** Before/after for one decision: re-checks of its findings and the result of its experiment. */
export function beforeAfter(d: DecisionRecord, rechecks: Record<string, RecheckResult>, experiments: ExperimentRecord[]): string[] {
  const out: string[] = [];
  for (const f of d.findings) {
    const r = rechecks[f.key]; if (!r) continue;
    const [a, b] = r.overall;
    out.push(`${r.status === 'fixed' ? 'Fixed: no longer found' : 'Still found'} on ${f.source.label} (re-checked ${new Date(r.at).toLocaleDateString()})${a !== null && b !== null ? `; page score ${a} → ${b}` : ''}. Measured.`);
  }
  const e = experiments.find((x) => x.id === d.experimentId || x.decisionId === d.id);
  if (e) {
    const rate = (i: number) => (e.arms[i]?.visitors ? `${(e.arms[i].conversions / e.arms[i].visitors * 100).toFixed(2)}%` : null);
    const r0 = rate(0), r1 = rate(1);
    out.push(`${e.design === 'ab' ? 'A/B test' : 'Before / after'} “${e.name}”: ${e.status === 'draft' ? 'planned, not started' : r0 && r1 ? `${e.arms[0].name} ${r0} → ${e.arms[1].name} ${r1}${e.outcome ? ` (${e.outcome})` : e.status === 'running' ? ' (running)' : ''}` : 'no results entered yet'}${e.measured ? (e.measured.source === 'posthog-sample' ? '. Sample PostHog data, not real.' : '. From PostHog.') : ''}`);
  }
  return out;
}

export function projectSummarySection(p: ProjectInput): string {
  const decided = new Set(p.decisions.flatMap((d) => d.findings.map((f) => f.key)));
  const c = countFindings(p.findings, decided);
  const scored = p.pages.filter((x) => x.overall !== null);
  const avg = scored.length ? Math.round(scored.reduce((s, x) => s + x.overall!, 0) / scored.length) : null;
  const open = p.findings.filter((f) => !decided.has(f.key) && f.severity !== 'info');
  const top = groupOpportunities(opportunities(open, []), 'priority').slice(0, 5);
  const real = p.decisions.filter((d) => !d.seed), seeded = p.decisions.length - real.length;
  const dec = p.decisions.map((d) => {
    const ba = beforeAfter(d, p.rechecks, p.experiments);
    return `<li><strong>${esc(d.title)}</strong> <span class="pill">${esc(STATUS[d.status].label)}</span>${d.seed ? ' <span class="pill">sample</span>' : ''}<br/><small>${d.findings.length} finding${d.findings.length === 1 ? '' : 's'}${d.rationale ? ` · Why: ${esc(d.rationale)}` : ''}</small>${ba.length ? `<ul>${ba.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<br/><small>No measured before/after yet: re-check its findings or run a test.</small>'}</li>`;
  }).join('');
  const tests = p.tests.map((t) => `<li><strong>${esc(t.name)}</strong> <span class="pill">${esc(TEST_KIND_LABEL[t.kind])}</span> <small>${esc(t.status)}</small>${t.hypothesis ? `<br/><small>${esc(t.hypothesis)}</small>` : ''}<br/><small>Result: ${esc(t.result)}</small></li>`).join('');
  return `<section class="page project" id="summary">
<h2>Summary</h2>
<p class="meta">${esc(p.name)}${p.goal ? ` · Goal: ${esc(p.goal)}` : ''}</p>
${p.sample ? '<p><small>This is the sample project: Northwind Notes is fictional. Sample decisions and data are marked and are not evidence.</small></p>' : ''}
<div class="kpis"><div><b>${p.pages.length}</b><small>pages audited</small></div><div><b${avg !== null ? ` style="color:${tone(avg)}"` : ''}>${avg ?? '–'}</b><small>average design score</small></div><div><b>${c.open}</b><small>open findings (${c.critical} critical, ${c.major} major)</small></div><div><b>${real.length}</b><small>decisions${seeded ? ` (+${seeded} sample)` : ''}</small></div><div><b>${p.tests.length}</b><small>tests</small></div></div>
<p><small>Open = not yet decided and not a note; ${c.decided} decided and ${c.notes} notes are not counted. Scores are design-quality heuristics, not conversion predictions.</small></p>
${p.pages.length ? `<h3>Pages</h3><table class="cats">${p.pages.map((x) => `<tr><th><a href="#${esc(x.anchor)}">${esc(x.title)}</a></th><td class="n" style="color:${x.overall !== null ? tone(x.overall) : '#59636e'}">${x.overall ?? '–'}</td></tr>`).join('')}</table>` : ''}
${top.length ? `<h3>Fix first</h3><ol>${top.map((g) => `<li>${esc(g.lead.finding.title)}${g.items.length > 1 ? ` <small>(${g.items.length} pages)</small>` : ''}<br/><small>${esc(g.lead.finding.recommendation)}</small></li>`).join('')}</ol><p><small>Open findings by priority (severity × confidence), one line per problem.</small></p>` : ''}
<h3>Decisions</h3>${dec ? `<ul class="dec">${dec}</ul>` : '<p><small>No decisions recorded yet.</small></p>'}
<h3>Tests</h3>${tests ? `<ul class="dec">${tests}</ul>` : '<p><small>No tests yet.</small></p>'}
${p.pages.length || p.flows.length ? `<h3>Appendices</h3><ol>${[...p.pages.map((x) => `<li><a href="#${esc(x.anchor)}">Page: ${esc(x.title)}</a></li>`), ...p.flows.map((x) => `<li><a href="#${esc(x.anchor)}">Flow: ${esc(x.name)}</a></li>`)].join('')}</ol>` : ''}
</section>`;
}

export const PROJECT_CSS = `.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:12px 0}.kpis div{border:1px solid #e3e5e8;border-radius:10px;padding:10px}.kpis b{display:block;font-size:26px;line-height:1.1}.pill{font-size:11px;border-radius:4px;padding:1px 6px;background:#f0f1f3;font-weight:600}ul.dec>li{margin-bottom:10px}`;
