import type { Opportunity } from './data';

/**
 * One backlog row per problem: the same rule found on several pages (or flows, or designs) is one row
 * with its pages listed, so the list doesn't overstate the work. Each page keeps its own finding,
 * key, decision and score; the row only gathers them.
 */
export interface OpportunityGroup {
  /** source kind + rule */
  key: string;
  /** The highest-ranked occurrence; its title and advice stand for the row. */
  lead: Opportunity;
  items: Opportunity[];
  /** Highest priority among the occurrences. */
  points: number;
  /** Sum of the occurrences' opportunity scores (fixing it everywhere), or null when none has traffic data. */
  score: number | null;
  /** How the row's number was worked out, in words. */
  formula: string;
}

export const groupKey = (o: Opportunity) => `${o.finding.source.kind}:${o.finding.rule}`;

export function groupOpportunities(ops: Opportunity[], order: 'opportunity' | 'priority' = 'opportunity'): OpportunityGroup[] {
  const by = new Map<string, Opportunity[]>();
  for (const o of ops) { const k = groupKey(o); const l = by.get(k); if (l) l.push(o); else by.set(k, [o]); }
  const groups: OpportunityGroup[] = [...by].map(([key, items]) => {
    const sorted = [...items].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.priority.points - a.priority.points);
    const scored = sorted.filter((o) => o.score !== null);
    const score = scored.length ? Math.round(scored.reduce((s, o) => s + o.score!, 0) * 10) / 10 : null;
    const points = Math.max(...sorted.map((o) => o.priority.points));
    const formula = sorted.length === 1 ? (score !== null ? sorted[0].formula : sorted[0].priority.formula)
      : score !== null ? `Sum of the opportunity on each page with traffic data: ${scored.map((o) => o.score).join(' + ')} = ${score}${scored.length < sorted.length ? ` (${sorted.length - scored.length} without data)` : ''}`
      : `Highest priority among the ${sorted.length} occurrences: ${points}`;
    return { key, lead: sorted[0], items: sorted, points, score, formula };
  });
  return groups.sort((a, b) => (order === 'opportunity' ? (b.score ?? -1) - (a.score ?? -1) : 0) || b.points - a.points || b.items.length - a.items.length || a.lead.finding.title.localeCompare(b.lead.finding.title));
}
