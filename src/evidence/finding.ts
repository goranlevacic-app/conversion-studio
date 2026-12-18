// One shape for every finding in the app, whatever produced it (page audit, flow analysis, paywall
// scoring), and one rule for how much a finding weighs. Each workspace keeps its own detailed view;
// the backlog, the decision ledger and reports read findings through these adapters.
//
// Weighting is deliberately simple and shown in full wherever it is used:
//   priority = severity points × confidence
// Severity points are the audit's own deductions (critical 30, major 15, minor 6, note 0), so a
// finding weighs the same in the backlog as it does in a page's category score. Confidence is a fixed
// factor for the kind of evidence behind the finding. These are our weights, not measured
// probabilities: they order the backlog, they don't predict conversion.
import type { Issue, Severity, Basis } from '../audit/engine';
import type { FlowIssue } from '../flows/analyze';
import type { Flow } from '../flows/model';
import type { Decision as PaywallDecision } from '../paywall/scoring';

export type FindingSource = 'audit' | 'flow' | 'paywall';
export type EvidenceKind = 'measured' | Basis | 'hypothesis';

export interface Finding {
  /** Stable across re-runs: source kind, the object it came from, and the rule. */
  key: string;
  projectId?: string;
  source: { kind: FindingSource; refId: string; label: string; url?: string };
  rule: string;
  title: string;
  category: string;
  severity: Severity;
  evidence: EvidenceKind;
  reference?: string;
  problem: string;
  recommendation: string;
  where?: string;
  /** Page addresses the finding is about (used to match analytics data). */
  urls?: string[];
  /** Screen sizes it was found at, when not the whole page (device ids such as m390, d1440). */
  devices?: string[];
  /** How much work the fix is, when the check knows (page audits). */
  effort?: 'low' | 'medium' | 'high';
}

export const SEVERITY_POINTS: Record<Severity, number> = { critical: 30, major: 15, minor: 6, info: 0 };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Critical', major: 'Major', minor: 'Minor', info: 'Note' };

/** How much to trust a finding, by the kind of evidence behind it. */
export const CONFIDENCE: Record<EvidenceKind, { factor: number; label: string; meaning: string }> = {
  measured: { factor: 1, label: 'Measured', meaning: 'An objective measurement of the rendered page or flow against a fixed threshold.' },
  standard: { factor: 0.9, label: 'Standard', meaning: 'A published standard such as WCAG.' },
  research: { factor: 0.8, label: 'Research', meaning: 'Supported by published studies; the effect on your audience may differ.' },
  convention: { factor: 0.65, label: 'Convention', meaning: 'Common practice that people expect; not proven to change behaviour on its own.' },
  heuristic: { factor: 0.5, label: 'Judgement', meaning: 'A design judgement made by a rule of thumb.' },
  hypothesis: { factor: 0.35, label: 'Hypothesis', meaning: 'Plausible but unproven; worth testing before acting on.' },
};

export interface Priority { points: number; severity: number; confidence: number; formula: string }
export function priorityOf(f: Pick<Finding, 'severity' | 'evidence'>): Priority {
  const severity = SEVERITY_POINTS[f.severity], confidence = CONFIDENCE[f.evidence].factor;
  const points = Math.round(severity * confidence * 10) / 10;
  return { points, severity, confidence, formula: `${severity} severity points × ${confidence} confidence (${CONFIDENCE[f.evidence].label.toLowerCase()}) = ${points}` };
}

// ---------------------------------------------------------------- adapters

export function fromAuditIssue(i: Issue, page: { captureId: string; title: string; url: string; projectId?: string }): Finding {
  return {
    key: `audit:${page.captureId}:${i.id}`, projectId: page.projectId,
    source: { kind: 'audit', refId: page.captureId, label: page.title, url: page.url },
    rule: i.id, title: i.title, category: i.category, severity: i.severity,
    evidence: i.measured ? 'measured' : i.basis, reference: i.source,
    problem: i.problem, recommendation: i.recommendation, where: i.where, urls: page.url && /^https?:/.test(page.url) ? [page.url] : undefined,
    devices: i.scope === 'viewport' ? i.devices : undefined,
    effort: i.effort,
  };
}

export function fromFlowIssue(i: FlowIssue, flow: Pick<Flow, 'id' | 'name' | 'projectId' | 'nodes' | 'start'>): Finding {
  const startUrl = flow.nodes.find((n) => n.id === flow.start)?.url;
  const where = [...new Set(i.nodes)].map((id) => flow.nodes.find((n) => n.id === id)?.title ?? id).slice(0, 4).join(', ');
  return {
    key: `flow:${flow.id}:${i.id}`, projectId: flow.projectId,
    source: { kind: 'flow', refId: flow.id, label: flow.name, url: startUrl },
    rule: i.id, title: i.title, category: 'flow', severity: i.severity,
    evidence: i.measured ? 'measured' : i.basis, reference: i.source,
    problem: i.problem, recommendation: i.recommendation, where: where || undefined,
    urls: [...new Set(i.nodes)].map((id) => flow.nodes.find((n) => n.id === id)?.url).filter((u): u is string => !!u && /^https?:/.test(u)),
  };
}

/** Paywall scoring decisions: only the negative ones (and ethics problems) are findings. */
export function fromPaywallDecision(d: PaywallDecision, design: { id: string; name: string; projectId?: string }): Finding | null {
  if (d.polarity !== 'negative' && !d.ethics) return null;
  const hit = Math.max(0, ...Object.values(d.impacts).map((v) => -(v ?? 0)));
  const severity: Severity = d.ethics ? 'critical' : hit >= 15 ? 'major' : hit >= 6 ? 'minor' : 'info';
  return {
    key: `paywall:${design.id}:${d.id}`, projectId: design.projectId,
    source: { kind: 'paywall', refId: design.id, label: design.name },
    rule: d.id, title: d.title, category: d.area.toLowerCase(), severity,
    evidence: d.evidence, reference: d.sources.join(', ') || undefined,
    problem: d.why, recommendation: d.improvement, where: d.area,
  };
}

/** Most important first: priority, then severity, then title (stable). */
export const byPriority = (a: Finding, b: Finding) => priorityOf(b).points - priorityOf(a).points || SEVERITY_POINTS[b.severity] - SEVERITY_POINTS[a.severity] || a.title.localeCompare(b.title);
