// "Fix these first": the few open findings most worth doing now. Severity × evidence (the backlog's
// priority) × how well the check has proven itself × the project's goal × how quick the fix is.
// A ranking heuristic, stated as one; it never hides a finding, only picks where to start.
import { priorityOf, SEVERITY_LABEL, type Finding } from '../evidence/finding';
import { relevance, type ProjectContext } from '../project/goal';
import { trustOf, type Trust } from '../accuracy/trust';

export interface FixPick { finding: Finding; score: number; reasons: string[]; trust: Trust; pages: string[] }
const EASE = { low: 1.25, medium: 1, high: 0.75 } as const;

export function fixFirst(open: Finding[], ctx: ProjectContext = {}, n = 3, trust: (rule: string) => Trust = trustOf): FixPick[] {
  const best = new Map<string, FixPick>();
  for (const f of open) {
    if (f.severity === 'info') continue;
    const t = trust(f.rule);
    if (t.status === 'below') continue; // lower confidence: not a place to start
    const p = priorityOf(f), rel = relevance(ctx, f), ease = f.effort ? EASE[f.effort] : 1, tr = t.status === 'verified' ? 1.1 : 1;
    const score = Math.round(p.points * rel.factor * ease * tr * 10) / 10;
    const reasons = [
      `${SEVERITY_LABEL[f.severity]}${f.evidence === 'measured' ? ', measured' : ''}`,
      ...(f.effort === 'low' ? ['quick to fix'] : []),
      ...rel.reasons,
      ...(t.status === 'verified' ? [`this check is right ${Math.round(t.precision! * 100)}% of the time`] : []),
    ];
    // One line per problem: the same check on several pages is one pick naming them.
    const key = `${f.source.kind}:${f.rule.replace(/[:#].*$/, '')}:${f.title}`;
    const cur = best.get(key);
    if (!cur) best.set(key, { finding: f, score, reasons, trust: t, pages: [f.source.label] });
    else { cur.pages.push(f.source.label); if (score > cur.score) { cur.finding = f; cur.score = score; cur.reasons = reasons; } }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || b.pages.length - a.pages.length || a.finding.title.localeCompare(b.finding.title)).slice(0, n);
}
