// Gathers every finding in a project: audited pages, user flows and paywall designs.
import { auditPage } from '../audit/engine';
import { readIndex, loadCaptures, isActive } from '../audit/pages';
import { readFlows, flowFacts } from '../flows/store';
import { analyzeFlow } from '../flows/analyze';
import { evaluatePaywall } from '../paywall/scoring';
import type { Paywall } from '../paywall/types';
import type { Capture } from '../live/capture';
import { inProject } from '../project/store';
import { snapshotOf } from '../cloud/kinds';
import { fromAuditIssue, fromFlowIssue, fromPaywallDecision, type Finding } from './finding';

export interface Collected { findings: Finding[]; sources: { pages: number; flows: number; paywalls: number; missing: number } }

const readPaywalls = (): Paywall[] => { try { const v = JSON.parse(localStorage.getItem('conversion-studio/paywalls/v1') ?? 'null'); return Array.isArray(v?.items) ? v.items : []; } catch { return []; } };

export async function collectFindings(projectId: string): Promise<Collected> {
  const out = new Map<string, Finding>();
  const add = (f: Finding | null) => { if (f && !out.has(f.key)) out.set(f.key, f); };
  const pages = readIndex().filter((p) => inProject(p, projectId) && isActive(p));
  const flows = readFlows().filter((f) => inProject(f, projectId));
  const paywalls = readPaywalls().filter((p) => inProject(p, projectId));
  const ids = [...new Set([...pages.map((p) => p.captureId), ...flows.flatMap((f) => f.nodes.map((n) => n.captureId).filter((x): x is string => !!x))])];
  const caps = new Map((await loadCaptures(ids)).map((c) => [c.id, c] as [string, Capture]));
  let missing = 0;
  for (const p of pages) {
    const c = caps.get(p.captureId);
    if (!c) {
      // A page shared by a teammate: its summary carries the findings.
      const snap = snapshotOf(p.captureId);
      if (snap) { for (const f of snap.findings) add({ ...f, projectId }); continue; }
      missing++; continue;
    }
    try { for (const i of auditPage(c).issues) add(fromAuditIssue(i, { ...p, projectId })); } catch { missing++; }
  }
  for (const f of flows) {
    try { for (const i of analyzeFlow(f, flowFacts(f, caps)).issues) add(fromFlowIssue(i, { ...f, projectId })); } catch { /* a damaged flow adds nothing */ }
  }
  for (const p of paywalls) {
    try { for (const d of evaluatePaywall(p).decisions) add(fromPaywallDecision(d, { ...p, projectId })); } catch { /* ignore */ }
  }
  return { findings: [...out.values()], sources: { pages: pages.length, flows: flows.length, paywalls: paywalls.length, missing } };
}
