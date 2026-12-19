// Two audits side by side: the same page before and after a change, or yours against a reference page.
// Both ran the same checks, so a difference is a difference in what was measured or judged, not in method.
import { ruleId, type Issue, type PageAudit } from './engine';
import { weightedOverall, type Weights } from '../scoring/weights';

export interface DimRow { id: string; label: string; a: number | null; b: number | null; diff: number | null }
export interface AuditComparison {
  overall: { a: number | null; b: number | null; diff: number | null };
  dims: DimRow[];
  /** Problems found on A and not on B: where A is behind. */
  onlyA: Issue[];
  /** Problems found on B and not on A: where A is ahead (or, before/after, what the change fixed). */
  onlyB: Issue[];
  both: { a: Issue; b: Issue }[];
}

const keyOf = (i: Issue) => ruleId(i.id);
const sev = { critical: 0, major: 1, minor: 2, info: 3 } as const;
const bySev = (x: Issue, y: Issue) => sev[x.severity] - sev[y.severity] || x.title.localeCompare(y.title);
const diffOf = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

export function compareAudits(a: PageAudit, b: PageAudit, w?: Weights): AuditComparison {
  const oa = w ? weightedOverall(a.dimensions, w) : a.overall, ob = w ? weightedOverall(b.dimensions, w) : b.overall;
  const dims = a.dimensions.map((d) => { const o = b.dimensions.find((x) => x.id === d.id); return { id: d.id, label: d.label, a: d.score, b: o?.score ?? null, diff: diffOf(d.score, o?.score ?? null) }; });
  const real = (i: Issue) => i.severity !== 'info' && !i.experimental;
  const ia = a.issues.filter(real), ib = b.issues.filter(real);
  const ka = new Map(ia.map((i) => [keyOf(i), i])), kb = new Map(ib.map((i) => [keyOf(i), i]));
  return {
    overall: { a: oa, b: ob, diff: diffOf(oa, ob) },
    dims,
    onlyA: [...ka.entries()].filter(([k]) => !kb.has(k)).map(([, i]) => i).sort(bySev),
    onlyB: [...kb.entries()].filter(([k]) => !ka.has(k)).map(([, i]) => i).sort(bySev),
    both: [...ka.entries()].filter(([k]) => kb.has(k)).map(([k, i]) => ({ a: i, b: kb.get(k)! })).sort((x, y) => bySev(x.a, y.a)),
  };
}

/** "+6 since 2 Dec", "−3 since 2 Dec" or "no change since 2 Dec"; null without two scores. */
export function changeSince(now: number | null, before: number | null, at: string): string | null {
  if (now === null || before === null) return null;
  const d = now - before, when = new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return d === 0 ? `no change since ${when}` : `${d > 0 ? '+' : '−'}${Math.abs(d)} since ${when}`;
}
